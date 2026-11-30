import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Admission, Bed, ClinicalAlert, Patient, Snapshot, User } from '@hsmart/contracts';
import { Database, Sql } from './database';
import { addCharge, bookAppointment } from './care-rules';
import {
  admissionSchema,
  assignSchema,
  parse,
  patientSchema,
  dischargeSchema,
  reserveSchema,
  updateAdmissionSchema,
  uuid,
  versionSchema,
} from './validation';

/** Demographic columns shared by every patient projection. */
export const patientExtra = `sex,blood_type AS "bloodType",phone,emergency_contact AS "emergencyContact",
  insurer,policy_number AS "policyNumber",no_known_allergies AS "noKnownAllergies"`;
const patientSelect = `SELECT id,record_number::int AS "recordNumber",given_name AS "givenName",
  family_name AS "familyName",birth_date::text AS "birthDate",provisional,created_at AS "createdAt",${patientExtra} FROM patients`;
const bedSelect = `SELECT b.id,b.code,b.area,b.floor,b.status,b.version,b.updated_at AS "updatedAt",
  a.id AS "admissionId",CASE WHEN p.id IS NOT NULL THEN concat_ws(' ',p.given_name,p.family_name) END AS "patientName",
  p.record_number::int AS "recordNumber",COALESCE(a.critical,false) AS critical,c.started_at AS "cleaningStartedAt",
  b.reserved_for AS "reservedFor",CASE WHEN rp.id IS NOT NULL THEN concat_ws(' ',rp.given_name,rp.family_name) END AS "reservedForName"
  FROM beds b LEFT JOIN assignments x ON x.bed_id=b.id AND x.ended_at IS NULL
  LEFT JOIN admissions a ON a.id=x.admission_id LEFT JOIN patients p ON p.id=a.patient_id
  LEFT JOIN cleaning_tasks c ON c.bed_id=b.id AND c.completed_at IS NULL
  LEFT JOIN patients rp ON rp.id=b.reserved_for`;
/** Roles that operate on beds or aggregates and never need patient identities here. */
const restricted = ['cleaning', 'director', 'it', 'billing', 'imaging'];
@Injectable()
export class HospitalService {
  constructor(@Inject(Database) private db: Database) {}
  async snapshot(user: User): Promise<Snapshot> {
    return this.db.transaction(async (tx) => {
      // A single read transaction gives related records a consistent view on PostgreSQL.
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const beds = await tx.query<Bed>(`${bedSelect} ORDER BY b.code`);
      const admissions =
        restricted.includes(user.role) && user.role !== 'imaging'
          ? []
          : await tx.query<Admission>(`
        SELECT a.id,a.patient_id AS "patientId",concat_ws(' ',p.given_name,p.family_name) AS "patientName",
        p.record_number::int AS "recordNumber",a.type,a.service,a.critical,a.admitted_at AS "admittedAt",
        a.discharged_at AS "dischargedAt",b.code AS "bedCode" FROM admissions a
        JOIN patients p ON p.id=a.patient_id LEFT JOIN assignments x ON x.admission_id=a.id AND x.ended_at IS NULL
        LEFT JOIN beds b ON b.id=x.bed_id WHERE a.discharged_at IS NULL ORDER BY a.critical DESC,a.admitted_at DESC`);
      const alerts = ['admin', 'doctor', 'nursing'].includes(user.role)
        ? await tx.query<ClinicalAlert>(`
        SELECT c.id,c.patient_id AS "patientId",concat_ws(' ',p.given_name,p.family_name) AS "patientName",
        c.critical,c.message,c.created_at AS "createdAt" FROM clinical_alerts c
        JOIN patients p ON p.id=c.patient_id WHERE c.ack_at IS NULL
        ORDER BY c.critical DESC,c.created_at LIMIT 100`)
        : [];
      return {
        beds: restricted.includes(user.role)
          ? beds.map((b) => ({
              ...b,
              patientName: null,
              recordNumber: null,
              admissionId: null,
              critical: false,
              reservedFor: null,
              reservedForName: null,
            }))
          : beds,
        admissions,
        alerts,
        updatedAt: new Date().toISOString(),
      };
    });
  }
  async patients(search = '', admission = 'all') {
    const value = search.trim().slice(0, 100);
    // Literal substring search, including names containing SQL wildcard characters.
    const pattern = `%${value.replace(/[\\%_]/g, '\\$&')}%`;
    const active =
      'EXISTS (SELECT 1 FROM admissions a WHERE a.patient_id=patients.id AND a.discharged_at IS NULL)';
    const filter =
      admission === 'active'
        ? `AND ${active}`
        : admission === 'inactive'
          ? `AND NOT ${active}`
          : '';
    return this.db.query<Patient>(
      `${patientSelect} WHERE (concat_ws(' ',given_name,family_name) ILIKE $1
      OR record_number::text=$2) ${filter} ORDER BY created_at DESC LIMIT 50`,
      [pattern, value],
    );
  }
  private async mutate(
    user: User,
    key: string,
    action: string,
    input: unknown,
    fn: (tx: Sql) => Promise<Record<string, unknown>>,
  ) {
    const requestKey = key || randomUUID();
    uuid(requestKey);
    const hash = createHash('sha256').update(JSON.stringify({ action, input })).digest('hex');
    try {
      return await this.db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO idempotency(key,actor_id,request_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,
          [requestKey, user.id, hash],
        );
        const [existing] = await tx.query('SELECT * FROM idempotency WHERE key=$1 FOR UPDATE', [
          requestKey,
        ]);
        if (existing.actor_id !== user.id || existing.request_hash !== hash)
          throw new ConflictException('La solicitud cambió. Vuelve a intentarlo.');
        if (existing.response !== null) return existing.response;
        const response = await fn(tx);
        await tx.query('UPDATE idempotency SET response=$2 WHERE key=$1', [
          requestKey,
          JSON.stringify(response),
        ]);
        await tx.query(
          'INSERT INTO audit_log(id,actor_id,action,entity_id,request_id) VALUES($1,$2,$3,$4,$5)',
          [randomUUID(), user.id, action, response.id, requestKey],
        );
        return response;
      });
    } catch (error: any) {
      if (error.code === '23505')
        throw new ConflictException(
          'El paciente o la cama ya tiene una asignación activa. Actualiza e inténtalo de nuevo.',
        );
      if (error.code === '23503')
        throw new NotFoundException(
          'No se encontró el registro relacionado. Actualiza la pantalla.',
        );
      throw error;
    }
  }
  private async event(tx: Sql, type: string, entityId: string) {
    await tx.query('INSERT INTO outbox(id,type,entity_id) VALUES($1,$2,$3)', [
      randomUUID(),
      type,
      entityId,
    ]);
  }
  /** Absent fields keep their stored value; an explicit null clears it. */
  private async saveDemographics(tx: Sql, id: string, input: Record<string, any>) {
    const columns = {
      sex: 'sex',
      bloodType: 'blood_type',
      phone: 'phone',
      emergencyContact: 'emergency_contact',
      insurer: 'insurer',
      policyNumber: 'policy_number',
    };
    for (const [field, column] of Object.entries(columns))
      if (input[field] !== undefined)
        await tx.query(`UPDATE patients SET ${column}=$2 WHERE id=$1`, [id, input[field]]);
  }
  reserve(user: User, key: string, bedId: string, body: unknown) {
    uuid(bedId);
    const input = parse(reserveSchema, body);
    return this.mutate(user, key, 'bed.reserved', { bedId, ...input }, async (tx) => {
      const [bed] = await tx.query('SELECT * FROM beds WHERE id=$1 FOR UPDATE', [bedId]);
      if (!bed) throw new NotFoundException('No se encontró la cama.');
      if (bed.status !== (input.patientId ? 'available' : 'reserved'))
        throw new ConflictException('La cama cambió. Actualiza antes de continuar.');
      await tx.query(
        'UPDATE beds SET status=$2,reserved_for=$3,version=version+1,updated_at=NOW() WHERE id=$1',
        [bedId, input.patientId ? 'reserved' : 'available', input.patientId],
      );
      await this.event(tx, 'bed.updated', bedId);
      return { id: bedId };
    });
  }
  createPatient(user: User, key: string, body: unknown) {
    const input = parse(patientSchema, body);
    return this.mutate(user, key, 'patient.created', input, async (tx) => {
      const id = randomUUID();
      await tx.query(
        'INSERT INTO patients(id,given_name,family_name,birth_date,provisional) VALUES($1,$2,$3,$4,$5)',
        [id, input.givenName, input.familyName, input.birthDate, input.provisional],
      );
      await this.saveDemographics(tx, id, input);
      await this.event(tx, 'patient.created', id);
      const [patient] = await tx.query(`${patientSelect} WHERE id=$1`, [id]);
      return patient;
    });
  }
  updatePatient(user: User, key: string, patientId: string, body: unknown) {
    uuid(patientId);
    const input = parse(patientSchema, body);
    return this.mutate(user, key, 'patient.updated', { patientId, ...input }, async (tx) => {
      const [existing] = await tx.query('SELECT id FROM patients WHERE id=$1 FOR UPDATE', [
        patientId,
      ]);
      if (!existing) throw new NotFoundException('Paciente no encontrado.');
      await tx.query(
        'UPDATE patients SET given_name=$2,family_name=$3,birth_date=$4,provisional=$5 WHERE id=$1',
        [patientId, input.givenName, input.familyName, input.birthDate, input.provisional],
      );
      await this.saveDemographics(tx, patientId, input);
      await this.event(tx, 'patient.created', patientId);
      const [patient] = await tx.query(`${patientSelect} WHERE id=$1`, [patientId]);
      return patient;
    });
  }
  createAdmission(user: User, key: string, body: unknown) {
    const input = parse(admissionSchema, body);
    return this.mutate(user, key, 'admission.created', input, async (tx) => {
      const [existing] = await tx.query<{ id: string }>(
        'SELECT id FROM admissions WHERE patient_id=$1 AND discharged_at IS NULL FOR UPDATE',
        [input.patientId],
      );
      if (existing) {
        await tx.query('UPDATE admissions SET type=$2,service=$3,critical=$4 WHERE id=$1', [
          existing.id,
          input.type,
          input.service,
          input.critical,
        ]);
        await this.event(tx, 'admission.created', existing.id);
        return { id: existing.id };
      }
      const id = randomUUID();
      await tx.query(
        'INSERT INTO admissions(id,patient_id,type,service,critical,created_by) VALUES($1,$2,$3,$4,$5,$6)',
        [id, input.patientId, input.type, input.service, input.critical, user.id],
      );
      await this.event(tx, 'admission.created', id);
      return { id };
    });
  }
  updateAdmission(user: User, key: string, admissionId: string, body: unknown) {
    uuid(admissionId);
    const input = parse(updateAdmissionSchema, body);
    return this.mutate(user, key, 'admission.updated', { admissionId, ...input }, async (tx) => {
      const [existing] = await tx.query('SELECT id FROM admissions WHERE id=$1 FOR UPDATE', [
        admissionId,
      ]);
      if (!existing) throw new NotFoundException('No se encontró el ingreso.');
      await tx.query('UPDATE admissions SET type=$2,service=$3,critical=$4 WHERE id=$1', [
        admissionId,
        input.type,
        input.service,
        input.critical,
      ]);
      await this.event(tx, 'admission.created', admissionId);
      return { id: admissionId };
    });
  }
  assign(user: User, key: string, bedId: string, body: unknown) {
    uuid(bedId);
    const input = parse(assignSchema, body);
    return this.mutate(user, key, 'bed.assigned', { bedId, ...input }, async (tx) => {
      // Allow input.admissionId to be either an admission ID or a patient ID
      let [admission] = await tx.query('SELECT * FROM admissions WHERE id=$1 FOR UPDATE', [
        input.admissionId,
      ]);
      if (!admission) {
        const [activeByPatient] = await tx.query(
          'SELECT * FROM admissions WHERE patient_id=$1 AND discharged_at IS NULL FOR UPDATE',
          [input.admissionId],
        );
        if (activeByPatient) {
          admission = activeByPatient;
        } else {
          const [patient] = await tx.query('SELECT id FROM patients WHERE id=$1', [
            input.admissionId,
          ]);
          if (patient) {
            const newId = randomUUID();
            await tx.query(
              "INSERT INTO admissions(id,patient_id,type,service,critical,created_by) VALUES($1,$2,'hospitalization','Medicina interna',false,$3)",
              [newId, patient.id, user.id],
            );
            const [created] = await tx.query('SELECT * FROM admissions WHERE id=$1 FOR UPDATE', [
              newId,
            ]);
            admission = created;
          }
        }
      }
      if (!admission || admission.discharged_at)
        throw new ConflictException('Este ingreso ya no está activo.');
      if (admission.type === 'outpatient') {
        await tx.query("UPDATE admissions SET type='hospitalization' WHERE id=$1", [admission.id]);
      }
      const [bed] = await tx.query('SELECT * FROM beds WHERE id=$1 FOR UPDATE', [bedId]);
      if (!bed) throw new NotFoundException('No se encontró la cama.');
      const reservedForThis =
        bed.status === 'reserved' && bed.reserved_for === admission.patient_id;
      if (bed.status !== 'available' && !reservedForThis)
        throw new ConflictException(
          'La cama cambió desde tu última consulta. Actualiza y selecciona otra disponible.',
        );
      // If patient already has another bed assigned, release the previous bed into cleaning
      const [prevAssignment] = await tx.query(
        'SELECT * FROM assignments WHERE admission_id=$1 AND ended_at IS NULL FOR UPDATE',
        [admission.id],
      );
      if (prevAssignment) {
        if (prevAssignment.bed_id === bedId) return { id: bedId };
        await tx.query('SELECT id FROM beds WHERE id=$1 FOR UPDATE', [prevAssignment.bed_id]);
        await tx.query('UPDATE assignments SET ended_at=NOW() WHERE id=$1', [prevAssignment.id]);
        await tx.query(
          "UPDATE beds SET status='cleaning',version=version+1,updated_at=NOW() WHERE id=$1",
          [prevAssignment.bed_id],
        );
        await tx.query(
          'INSERT INTO cleaning_tasks(id,bed_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
          [randomUUID(), prevAssignment.bed_id],
        );
        await this.event(tx, 'bed.updated', prevAssignment.bed_id);
      }
      await tx.query('INSERT INTO assignments(id,bed_id,admission_id) VALUES($1,$2,$3)', [
        randomUUID(),
        bedId,
        admission.id,
      ]);
      await tx.query(
        "UPDATE beds SET status='occupied',reserved_for=NULL,version=version+1,updated_at=NOW() WHERE id=$1",
        [bedId],
      );
      await this.event(tx, 'bed.updated', bedId);
      return { id: bedId };
    });
  }
  discharge(user: User, key: string, admissionId: string, body: unknown = {}) {
    uuid(admissionId);
    const input = parse(dischargeSchema, body ?? {});
    return this.mutate(user, key, 'admission.discharged', { admissionId, ...input }, async (tx) => {
      const [admission] = await tx.query('SELECT * FROM admissions WHERE id=$1 FOR UPDATE', [
        admissionId,
      ]);
      if (!admission) throw new NotFoundException('No se encontró el ingreso.');
      if (admission.discharged_at)
        throw new ConflictException('Este ingreso ya tiene un alta registrada.');
      const [assignment] = await tx.query(
        'SELECT * FROM assignments WHERE admission_id=$1 AND ended_at IS NULL',
        [admissionId],
      );
      if (assignment) {
        await tx.query('SELECT id FROM beds WHERE id=$1 FOR UPDATE', [assignment.bed_id]);
        await tx.query('UPDATE assignments SET ended_at=NOW() WHERE id=$1', [assignment.id]);
        await tx.query(
          "UPDATE beds SET status='cleaning',version=version+1,updated_at=NOW() WHERE id=$1",
          [assignment.bed_id],
        );
        await tx.query(
          'INSERT INTO cleaning_tasks(id,bed_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
          [randomUUID(), assignment.bed_id],
        );
        await this.event(tx, 'bed.updated', assignment.bed_id);
      }
      await tx.query('UPDATE admissions SET discharged_at=NOW() WHERE id=$1', [admissionId]);
      if (input.summary)
        await tx.query(
          "INSERT INTO clinical_notes(id,admission_id,author_id,type,content) VALUES($1,$2,$3,'discharge_summary',$4)",
          [randomUUID(), admissionId, user.id, input.summary],
        );
      if (input.followUp)
        await bookAppointment(tx, user.id, {
          patientId: admission.patient_id,
          kind: 'followup',
          specialty: admission.service,
          durationMin: 30,
          reason: 'Seguimiento posterior al alta',
          ...input.followUp,
        });
      const stays = await tx.query(
        `SELECT x.id,b.code,GREATEST(1,CEIL(EXTRACT(EPOCH FROM (x.ended_at-x.started_at))/86400))::int AS days
         FROM assignments x JOIN beds b ON b.id=x.bed_id WHERE x.admission_id=$1`,
        [admissionId],
      );
      for (const s of stays)
        await addCharge(tx, user.id, admission.patient_id, 'CAMA', s.id, {
          quantity: s.days,
          concept: `Hospitalización · cama ${s.code}`,
        });
      await this.event(tx, 'admission.discharged', admissionId);
      return { id: admissionId };
    });
  }
  cleaning(user: User, key: string, bedId: string, body: unknown, complete: boolean) {
    uuid(bedId);
    const input = parse(versionSchema, body);
    return this.mutate(
      user,
      key,
      complete ? 'cleaning.completed' : 'cleaning.started',
      { bedId, ...input },
      async (tx) => {
        const [bed] = await tx.query('SELECT * FROM beds WHERE id=$1 FOR UPDATE', [bedId]);
        if (!bed) throw new NotFoundException('No se encontró la cama.');
        if (bed.status !== 'cleaning')
          throw new ConflictException('La cama cambió. Actualiza antes de continuar.');
        let [task] = await tx.query(
          'SELECT * FROM cleaning_tasks WHERE bed_id=$1 AND completed_at IS NULL FOR UPDATE',
          [bedId],
        );
        if (!task) {
          const newTaskId = randomUUID();
          await tx.query('INSERT INTO cleaning_tasks(id,bed_id) VALUES($1,$2)', [newTaskId, bedId]);
          [task] = await tx.query('SELECT * FROM cleaning_tasks WHERE id=$1 FOR UPDATE', [
            newTaskId,
          ]);
        }
        if (complete) {
          await tx.query(
            'UPDATE cleaning_tasks SET started_at=COALESCE(started_at,NOW()),started_by=COALESCE(started_by,$2),completed_at=NOW(),completed_by=$2 WHERE id=$1',
            [task.id, user.id],
          );
          await tx.query(
            "UPDATE beds SET status='available',version=version+1,updated_at=NOW() WHERE id=$1",
            [bedId],
          );
        } else {
          await tx.query('UPDATE cleaning_tasks SET started_at=NOW(),started_by=$2 WHERE id=$1', [
            task.id,
            user.id,
          ]);
          await tx.query('UPDATE beds SET version=version+1,updated_at=NOW() WHERE id=$1', [bedId]);
        }
        await this.event(tx, 'bed.updated', bedId);
        return { id: bedId };
      },
    );
  }
}
