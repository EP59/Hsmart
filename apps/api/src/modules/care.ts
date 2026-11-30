import {
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Appointment, Medication, User } from '@hsmart/contracts';
import { AccessGuard, AuthRequest, Roles } from './auth';
import { AuditInterceptor } from './audit';
import { addCharge, bookAppointment } from './care-rules';
import { ClinicalService } from './clinical';
import { Database } from './database';
import { toFhir } from './fhir';
import {
  activeSchema,
  appointmentSchema,
  appointmentStatusSchema,
  consentSchema,
  healthSchema,
  medicationSchema,
  parse,
  rangeSchema,
  stockSchema,
  uuid,
} from './validation';

const medicationSelect = `SELECT id,name,presentation,stock,min_stock AS "minStock",
  unit_price::float AS "unitPrice",expires_on::text AS "expiresOn" FROM medications`;

@Injectable()
export class CareService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(ClinicalService) private clinical: ClinicalService,
  ) {}
  private async patient(id: string) {
    uuid(id);
    const [row] = await this.db.query('SELECT id FROM patients WHERE id=$1', [id]);
    if (!row) throw new NotFoundException('Paciente no encontrado.');
  }

  async addHealth(user: User, patientId: string, body: unknown) {
    await this.patient(patientId);
    const h = parse(healthSchema, body);
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.query(
        'INSERT INTO health_items(id,patient_id,kind,description,detail,severe,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [id, patientId, h.kind, h.description.trim(), h.detail, h.severe, user.id],
      );
      if (h.kind === 'allergy')
        await tx.query('UPDATE patients SET no_known_allergies=false WHERE id=$1', [patientId]);
    });
    return { id };
  }
  async setHealthActive(id: string, body: unknown) {
    uuid(id);
    const { active } = parse(activeSchema, body);
    return this.db.transaction(async (tx) => {
      const [row] = await tx.query(
        'UPDATE health_items SET active=$2 WHERE id=$1 RETURNING id,kind,patient_id',
        [id, active],
      );
      if (!row) throw new NotFoundException('Antecedente no encontrado.');
      if (active && row.kind === 'allergy')
        await tx.query('UPDATE patients SET no_known_allergies=false WHERE id=$1', [
          row.patient_id,
        ]);
      return { id };
    });
  }
  async noAllergies(patientId: string) {
    await this.patient(patientId);
    const [row] = await this.db.query(
      `UPDATE patients SET no_known_allergies=true WHERE id=$1 AND NOT EXISTS
       (SELECT 1 FROM health_items WHERE patient_id=$1 AND kind='allergy' AND active) RETURNING id`,
      [patientId],
    );
    if (!row) throw new ConflictException('El paciente tiene alergias activas registradas.');
    return row;
  }
  async addConsent(user: User, patientId: string, body: unknown) {
    await this.patient(patientId);
    const c = parse(consentSchema, body);
    if (c.mediaId) {
      const [media] = await this.db.query(
        "SELECT id FROM media_attachments WHERE id=$1 AND entity_type='patient' AND entity_id=$2",
        [c.mediaId, patientId],
      );
      if (!media) throw new NotFoundException('El documento no pertenece al paciente.');
    }
    const id = randomUUID();
    await this.db.query(
      'INSERT INTO consents(id,patient_id,title,signed_by,relationship,media_id,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, patientId, c.title, c.signedBy, c.relationship, c.mediaId, user.id],
    );
    return { id };
  }
  async ackAlert(user: User, id: string) {
    uuid(id);
    return this.db.transaction(async (tx) => {
      const [row] = await tx.query(
        'UPDATE clinical_alerts SET ack_by=$2,ack_at=NOW() WHERE id=$1 AND ack_at IS NULL RETURNING id,patient_id',
        [id, user.id],
      );
      if (!row) throw new ConflictException('Esta alerta ya fue atendida.');
      await tx.query("INSERT INTO outbox(id,type,entity_id) VALUES($1,'clinical.updated',$2)", [
        randomUUID(),
        row.patient_id,
      ]);
      return { id };
    });
  }
  async closeTriage(user: User, id: string) {
    uuid(id);
    const [row] = await this.db.query(
      'UPDATE triage_records SET reassessed_at=NOW(),reassessed_by=$2 WHERE id=$1 AND reassessed_at IS NULL RETURNING id',
      [id, user.id],
    );
    if (!row) throw new ConflictException('Este paciente ya fue atendido.');
    return row;
  }
  async fhir(patientId: string) {
    return toFhir(await this.clinical.patientRecord(patientId));
  }

  doctors() {
    return this.db.query("SELECT id,name FROM users WHERE role='doctor' AND active ORDER BY name");
  }
  /** `from`/`to` are exact instants, so "today" follows the browser's time zone. */
  async appointments(from: string, to: string) {
    const range = [new Date(from), new Date(to)];
    if (range.some((d) => Number.isNaN(d.getTime()))) parse(rangeSchema, { from, to });
    return this.db.query<Appointment>(
      `SELECT a.id,a.patient_id AS "patientId",concat_ws(' ',p.given_name,p.family_name) AS "patientName",
       p.record_number::int AS "recordNumber",a.doctor_id AS "doctorId",u.name AS "doctorName",a.kind,
       a.specialty,a.room,a.starts_at AS "startsAt",a.duration_min AS "durationMin",a.status,a.reason
       FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN users u ON u.id=a.doctor_id
       WHERE a.starts_at >= $1 AND a.starts_at < $2 ORDER BY a.starts_at LIMIT 500`,
      range.map((d) => d.toISOString()),
    );
  }
  async book(user: User, body: unknown) {
    const a = parse(appointmentSchema, body);
    await this.patient(a.patientId);
    return { id: await this.db.transaction((tx) => bookAppointment(tx, user.id, a)) };
  }
  async appointmentStatus(user: User, id: string, body: unknown) {
    uuid(id);
    const { status } = parse(appointmentStatusSchema, body);
    if (status === 'done' && !['admin', 'doctor'].includes(user.role))
      throw new ConflictException('Solo el médico puede marcar la cita como atendida.');
    return this.db.transaction(async (tx) => {
      const [row] = await tx.query(
        `UPDATE appointments SET status=$2 WHERE id=$1 AND status IN ('scheduled','arrived')
         RETURNING id,patient_id,kind,specialty`,
        [id, status],
      );
      if (!row) throw new ConflictException('La cita ya fue cerrada. Actualiza la agenda.');
      if (status === 'done') {
        const surgery = row.kind === 'surgery';
        await addCharge(tx, user.id, row.patient_id, surgery ? 'CIRUGIA' : 'CONSULTA', id, {
          concept: `${surgery ? 'Cirugía' : 'Consulta'} · ${row.specialty}`,
        });
      }
      return { id };
    });
  }

  medications() {
    return this.db.query<Medication>(
      `${medicationSelect} ORDER BY lower(name),lower(presentation)`,
    );
  }
  async saveMedication(body: unknown, id?: string) {
    if (id) uuid(id);
    const m = parse(medicationSchema, body);
    const values = [
      id || randomUUID(),
      m.name.trim(),
      m.presentation.trim(),
      m.minStock,
      m.unitPrice,
      m.expiresOn,
    ];
    try {
      const [row] = await this.db.query(
        id
          ? 'UPDATE medications SET name=$2,presentation=$3,min_stock=$4,unit_price=$5,expires_on=$6 WHERE id=$1 RETURNING id'
          : 'INSERT INTO medications(id,name,presentation,min_stock,unit_price,expires_on) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
        values,
      );
      if (!row) throw new NotFoundException('Medicamento no encontrado.');
      return row;
    } catch (e: any) {
      if (e.code === '23505')
        throw new ConflictException('Ya existe ese medicamento con la misma presentación.');
      throw e;
    }
  }
  async moveStock(user: User, id: string, body: unknown) {
    uuid(id);
    const { quantity, reason } = parse(stockSchema, body);
    return this.db.transaction(async (tx) => {
      const [row] = await tx.query(
        'UPDATE medications SET stock=stock+$2::int WHERE id=$1 AND stock+$2::int >= 0 RETURNING id',
        [id, quantity],
      );
      if (!row) throw new ConflictException('No hay existencia suficiente para esa salida.');
      await tx.query(
        'INSERT INTO stock_moves(id,medication_id,quantity,reason,actor_id) VALUES($1,$2,$3,$4,$5)',
        [randomUUID(), id, quantity, reason, user.id],
      );
      return row;
    });
  }
}

@Controller('api')
@UseGuards(AccessGuard)
@UseInterceptors(AuditInterceptor)
export class CareController {
  constructor(@Inject(CareService) private care: CareService) {}

  @Post('patients/:id/health')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  health(@Req() r: AuthRequest, @Param('id') id: string, @Body() b: unknown) {
    return this.care.addHealth(r.user, id, b);
  }
  @Put('health/:id')
  @Roles('admin', 'doctor', 'nursing')
  healthActive(@Param('id') id: string, @Body() b: unknown) {
    return this.care.setHealthActive(id, b);
  }
  @Post('patients/:id/no-allergies')
  @Roles('admin', 'doctor', 'nursing')
  noAllergies(@Param('id') id: string) {
    return this.care.noAllergies(id);
  }
  @Post('patients/:id/consents')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  consent(@Req() r: AuthRequest, @Param('id') id: string, @Body() b: unknown) {
    return this.care.addConsent(r.user, id, b);
  }
  @Get('patients/:id/fhir')
  @Roles('admin', 'doctor')
  fhir(@Param('id') id: string) {
    return this.care.fhir(id);
  }
  @Post('alerts/:id/ack')
  @Roles('admin', 'doctor', 'nursing')
  ack(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.care.ackAlert(r.user, id);
  }
  @Post('triage/:id/close')
  @Roles('admin', 'doctor', 'nursing')
  closeTriage(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.care.closeTriage(r.user, id);
  }
  @Get('doctors')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  doctors() {
    return this.care.doctors();
  }
  @Get('appointments')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  appointments(@Query('from') from: string, @Query('to') to: string) {
    return this.care.appointments(from, to);
  }
  @Post('appointments')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  book(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.care.book(r.user, b);
  }
  @Put('appointments/:id/status')
  @Roles('admin', 'doctor', 'nursing', 'admission')
  status(@Req() r: AuthRequest, @Param('id') id: string, @Body() b: unknown) {
    return this.care.appointmentStatus(r.user, id, b);
  }
  @Get('pharmacy/medications')
  @Roles('admin', 'pharmacy', 'doctor', 'nursing')
  medications() {
    return this.care.medications();
  }
  @Post('pharmacy/medications')
  @Roles('admin', 'pharmacy')
  addMedication(@Body() b: unknown) {
    return this.care.saveMedication(b);
  }
  @Put('pharmacy/medications/:id')
  @Roles('admin', 'pharmacy')
  editMedication(@Param('id') id: string, @Body() b: unknown) {
    return this.care.saveMedication(b, id);
  }
  @Post('pharmacy/medications/:id/stock')
  @Roles('admin', 'pharmacy')
  stock(@Req() r: AuthRequest, @Param('id') id: string, @Body() b: unknown) {
    return this.care.moveStock(r.user, id, b);
  }
}
