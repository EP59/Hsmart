import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { RadiologyOrder, User } from '@hsmart/contracts';
import { Database } from './database';
import { ClinicalService, radiologySelect } from './clinical';
import { addCharge } from './care-rules';
import { parse, radiologyOrderSchema, radiologyReportSchema, uuid } from './validation';

@Injectable()
export class RadiologyService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(ClinicalService) private clinical: ClinicalService,
  ) {}

  async orders(status?: string) {
    const filtered = !!status && status !== 'all';
    return this.db.query<RadiologyOrder>(
      `${radiologySelect} ${filtered ? 'WHERE r.status=$1' : ''} ORDER BY
         CASE WHEN r.status='completed' THEN 1 ELSE 0 END,
         CASE r.priority WHEN 'stat' THEN 1 WHEN 'urgent' THEN 2 ELSE 3 END,
         r.ordered_at DESC
       LIMIT 100`,
      filtered ? [status] : [],
    );
  }

  private async byId(id: string) {
    const [order] = await this.db.query<RadiologyOrder>(`${radiologySelect} WHERE r.id=$1`, [id]);
    if (!order) throw new NotFoundException('Estudio radiológico no encontrado.');
    return order;
  }

  async createOrder(user: User, body: unknown) {
    const input = parse(radiologyOrderSchema, body);
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      const admissionId = await this.clinical.ensureAdmission(tx, input.admissionId, user.id);
      await tx.query(
        `INSERT INTO radiology_orders(id,admission_id,ordered_by,modality,study,body_region,
         priority,clinical_indication,contrast) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          id,
          admissionId,
          user.id,
          input.modality,
          input.study,
          input.bodyRegion,
          input.priority,
          input.clinicalIndication,
          input.contrast,
        ],
      );
    });
    return this.byId(id);
  }

  /** Records (or corrects) the radiologist's report; this completes the study. */
  async report(user: User, orderId: string, body: unknown) {
    uuid(orderId);
    const input = parse(radiologyReportSchema, body);
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx.query(
        `UPDATE radiology_orders SET findings=$1,impression=$2,reported_by=$3,reported_at=NOW(),
       status='completed' WHERE id=$4 RETURNING id,study,
       (SELECT patient_id FROM admissions WHERE id=admission_id) AS patient_id`,
        [input.findings, input.impression, user.id, orderId],
      );
      if (row)
        await addCharge(tx, user.id, row.patient_id, 'IMAGEN', orderId, { concept: row.study });
      return row;
    });
    if (!updated) throw new NotFoundException('Estudio radiológico no encontrado.');
    return this.byId(orderId);
  }
}
