import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  Administration,
  ClinicalNote,
  Consent,
  Diagnosis,
  HealthItem,
  LabOrder,
  LabOrderItem,
  MediaAttachment,
  Prescription,
  PrescriptionItem,
  RadiologyOrder,
  TriageRecord,
  User,
  VitalSigns,
} from '@hsmart/contracts';
import { Database, Sql } from './database';
import { patientExtra } from './hospital';
import { addCharge, allergyConflicts, labAlert, setAlert, vitalsAlert } from './care-rules';
import {
  administrationSchema,
  diagnosisSchema,
  dispenseSchema,
  prescriptionStatusSchema,
  labOrderSchema,
  labResultSchema,
  mediaEntitySchema,
  mediaSchema,
  noteSchema,
  parse,
  prescriptionSchema,
  triageSchema,
  triageUpdateSchema,
  uuid,
  vitalsSchema,
} from './validation';

// ── Shared projections (column aliases match @hsmart/contracts) ─────────────
const noteSelect = `SELECT cn.id,cn.admission_id AS "admissionId",cn.author_id AS "authorId",
  u.name AS "authorName",cn.type,cn.content,
  cn.created_at AS "createdAt",cn.updated_at AS "updatedAt"
  FROM clinical_notes cn JOIN users u ON u.id=cn.author_id`;
const vitalsSelect = `SELECT vs.id,vs.admission_id AS "admissionId",vs.recorded_by AS "recordedBy",
  u.name AS "recordedByName",vs.recorded_at AS "recordedAt",
  vs.temperature::float AS temperature,vs.heart_rate AS "heartRate",
  vs.systolic_bp AS "systolicBp",vs.diastolic_bp AS "diastolicBp",
  vs.respiratory_rate AS "respiratoryRate",vs.oxygen_saturation::float AS "oxygenSaturation",
  vs.weight::float AS weight,vs.height::float AS height,vs.notes
  FROM vital_signs vs JOIN users u ON u.id=vs.recorded_by`;
const diagnosisSelect = `SELECT d.id,d.admission_id AS "admissionId",d.recorded_by AS "recordedBy",
  u.name AS "recordedByName",d.recorded_at AS "recordedAt",
  d.code,d.description,d.type,d.is_primary AS "isPrimary"
  FROM diagnoses d JOIN users u ON u.id=d.recorded_by`;
const triageColumns = `tr.id,tr.patient_id AS "patientId",tr.admission_id AS "admissionId",
  tr.assessed_by AS "assessedBy",u.name AS "assessedByName",
  tr.assessed_at AS "assessedAt",tr.level::int AS level,
  tr.chief_complaint AS "chiefComplaint",tr.discriminator,
  tr.temperature::float AS temperature,tr.heart_rate AS "heartRate",
  tr.systolic_bp AS "systolicBp",tr.oxygen_saturation::float AS "oxygenSaturation",
  tr.consciousness,tr.notes,tr.reassessed_at AS "reassessedAt"`;
const triageSelect = `SELECT ${triageColumns} FROM triage_records tr JOIN users u ON u.id=tr.assessed_by`;
const mediaSelect = `SELECT id,entity_type AS "entityType",entity_id AS "entityId",uploaded_by AS "uploadedBy",
  filename,mime_type AS "mimeType",size_bytes AS "sizeBytes",data_url AS "dataUrl",
  description,uploaded_at AS "uploadedAt" FROM media_attachments`;

/** Radiology study projection, shared by the worklist and the patient record. */
export const radiologySelect = `SELECT r.id,r.admission_id AS "admissionId",a.patient_id AS "patientId",
  concat_ws(' ',p.given_name,p.family_name) AS "patientName",p.record_number::int AS "recordNumber",
  r.ordered_by AS "orderedBy",u.name AS "orderedByName",r.ordered_at AS "orderedAt",
  r.modality,r.study,r.body_region AS "bodyRegion",r.priority,
  r.clinical_indication AS "clinicalIndication",r.contrast,r.status,r.findings,r.impression,
  r.reported_by AS "reportedBy",ru.name AS "reportedByName",r.reported_at AS "reportedAt",
  (SELECT COUNT(*)::int FROM media_attachments m
    WHERE m.entity_type='radiology_study' AND m.entity_id=r.id) AS "imageCount"
  FROM radiology_orders r
  JOIN admissions a ON a.id=r.admission_id
  JOIN patients p ON p.id=a.patient_id
  JOIN users u ON u.id=r.ordered_by
  LEFT JOIN users ru ON ru.id=r.reported_by`;

/** Lab order projection, shared by the lab worklist and the patient record. */
const labOrderSelect = `SELECT lo.id,lo.admission_id AS "admissionId",
  concat_ws(' ',p.given_name,p.family_name) AS "patientName",
  p.record_number::int AS "recordNumber",
  lo.ordered_by AS "orderedBy",u.name AS "orderedByName",
  lo.ordered_at AS "orderedAt",lo.priority,lo.status,lo.notes,
  lo.completed_at AS "completedAt"
  FROM lab_orders lo
  JOIN admissions a ON a.id=lo.admission_id
  JOIN patients p ON p.id=a.patient_id
  JOIN users u ON u.id=lo.ordered_by`;

/** Loads every order's items in one query instead of one query per order. */
async function withLabItems(db: Sql, orders: LabOrder[]) {
  if (!orders.length) return orders;
  const items = await db.query<LabOrderItem>(
    `SELECT id,order_id AS "orderId",test_name AS "testName",test_code AS "testCode",
     sample_type AS "sampleType",result_value AS "resultValue",result_unit AS "resultUnit",
     reference_range AS "referenceRange",is_abnormal AS "isAbnormal",
     resulted_at AS "resultedAt"
     FROM lab_order_items WHERE order_id=ANY($1::uuid[])`,
    [orders.map((o) => o.id)],
  );
  const byOrder = groupBy(items, 'orderId');
  for (const order of orders) order.items = byOrder.get(order.id) || [];
  return orders;
}

const prescriptionSelect = `SELECT pr.id,pr.admission_id AS "admissionId",a.patient_id AS "patientId",
  concat_ws(' ',p.given_name,p.family_name) AS "patientName",
  p.record_number::int AS "recordNumber",
  pr.prescribed_by AS "prescribedBy",u.name AS "prescribedByName",
  pr.prescribed_at AS "prescribedAt",pr.status,pr.notes,pr.override_reason AS "overrideReason",
  pr.dispensed_at AS "dispensedAt",pr.dispensed_by AS "dispensedBy"
  FROM prescriptions pr
  JOIN admissions a ON a.id=pr.admission_id
  JOIN patients p ON p.id=a.patient_id
  JOIN users u ON u.id=pr.prescribed_by`;
async function withPrescriptionItems(db: Sql, rxs: Prescription[]) {
  if (!rxs.length) return rxs;
  const items = await db.query<PrescriptionItem>(
    `SELECT id,prescription_id AS "prescriptionId",drug_name AS "drugName",
     concentration,dose,route,frequency,duration_days AS "durationDays",
     instructions,quantity_dispensed AS "quantityDispensed",dispensed_at AS "dispensedAt"
     FROM prescription_items WHERE prescription_id=ANY($1::uuid[])`,
    [rxs.map((rx) => rx.id)],
  );
  const byPrescription = groupBy(items, 'prescriptionId');
  for (const rx of rxs) rx.items = byPrescription.get(rx.id) || [];
  return rxs;
}
/** Blocks drugs that clash with a recorded allergy unless the clinician justifies it. */
async function checkAllergies(tx: Sql, patientId: string, drugs: string[], reason: string | null) {
  const conflicts = await allergyConflicts(tx, patientId, drugs);
  if (conflicts.length && !reason?.trim())
    throw new ConflictException({
      message: `Alerta de alergia: ${conflicts.join(' ')} Para continuar escribe una justificación clínica.`,
      code: 'ALLERGY',
    });
  return conflicts.length ? reason : null;
}

/** Maps constraint violations to the same human-readable errors used elsewhere. */
async function friendly<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error: any) {
    if (error?.code === '23503')
      throw new NotFoundException('No se encontró el registro relacionado. Actualiza la pantalla.');
    if (error?.code === '23505')
      throw new ConflictException('El registro cambió. Actualiza e inténtalo de nuevo.');
    throw error;
  }
}

/** Groups child rows by their parent id, preserving query order. */
function groupBy<T, K extends keyof T>(rows: T[], key: K) {
  const groups = new Map<T[K], T[]>();
  for (const row of rows) {
    const list = groups.get(row[key]);
    if (list) list.push(row);
    else groups.set(row[key], [row]);
  }
  return groups;
}

@Injectable()
export class ClinicalService {
  constructor(@Inject(Database) private db: Database) {}

  /**
   * Resolves an admission id, or a patient id to that patient's active admission,
   * opening an outpatient admission when the patient has none. Must run inside the
   * caller's transaction so the new admission and the clinical record commit together.
   */
  async ensureAdmission(tx: Sql, idOrPatientId: string, userId: string): Promise<string> {
    const [admission] = await tx.query('SELECT id FROM admissions WHERE id=$1', [idOrPatientId]);
    if (admission) return admission.id;

    const activeFor = () =>
      tx.query(
        'SELECT id FROM admissions WHERE patient_id=$1 AND discharged_at IS NULL ORDER BY admitted_at DESC LIMIT 1',
        [idOrPatientId],
      );
    const [active] = await activeFor();
    if (active) return active.id;

    const [patient] = await tx.query('SELECT id FROM patients WHERE id=$1', [idOrPatientId]);
    if (!patient) throw new NotFoundException('Ingreso no encontrado.');
    // A concurrent request may open the admission first; the partial unique index
    // (one active admission per patient) makes that a no-op instead of an error.
    await tx.query(
      `INSERT INTO admissions(id,patient_id,type,service,critical,created_by)
       VALUES($1,$2,'outpatient','Medicina interna',false,$3)
       ON CONFLICT (patient_id) WHERE discharged_at IS NULL DO NOTHING`,
      [randomUUID(), patient.id, userId],
    );
    const [created] = await activeFor();
    return created.id;
  }

  // ── Historia clínica del paciente ─────────────────────────────────────────
  async patientRecord(patientId: string) {
    uuid(patientId);
    const [patient] = await this.db.query(
      `SELECT id,record_number::int AS "recordNumber",given_name AS "givenName",
       family_name AS "familyName",birth_date::text AS "birthDate",provisional,created_at AS "createdAt",${patientExtra}
       FROM patients WHERE id=$1`,
      [patientId],
    );
    if (!patient) throw new NotFoundException('Paciente no encontrado.');

    const admissions = await this.db.query(
      `SELECT a.id,a.patient_id AS "patientId",
       concat_ws(' ',p.given_name,p.family_name) AS "patientName",
       p.record_number::int AS "recordNumber",a.type,a.service,a.critical,
       a.admitted_at AS "admittedAt",a.discharged_at AS "dischargedAt",
       CASE WHEN a.discharged_at IS NULL THEN b.code ELSE (
         -- Discharge ends the bed assignment; past admissions show the last bed used.
         SELECT lb.code FROM assignments lx JOIN beds lb ON lb.id=lx.bed_id
         WHERE lx.admission_id=a.id ORDER BY lx.started_at DESC LIMIT 1
       ) END AS "bedCode"
       FROM admissions a JOIN patients p ON p.id=a.patient_id
       LEFT JOIN assignments x ON x.admission_id=a.id AND x.ended_at IS NULL
       LEFT JOIN beds b ON b.id=x.bed_id
       WHERE a.patient_id=$1 ORDER BY a.admitted_at DESC`,
      [patientId],
    );

    const activeAdmission = admissions.find((a: any) => !a.dischargedAt) || null;
    const admissionIds = admissions.map((a: any) => a.id);

    const [triage = null] = await this.db.query<TriageRecord>(
      `${triageSelect} WHERE tr.patient_id=$1 ORDER BY tr.assessed_at DESC LIMIT 1`,
      [patientId],
    );

    const health = await this.db.query<HealthItem>(
      `SELECT h.id,h.patient_id AS "patientId",h.kind,h.description,h.detail,h.severe,h.active,
       u.name AS "recordedByName",h.recorded_at AS "recordedAt" FROM health_items h
       JOIN users u ON u.id=h.recorded_by WHERE h.patient_id=$1
       ORDER BY h.active DESC,h.severe DESC,h.recorded_at DESC`,
      [patientId],
    );
    const consents = await this.db.query<Consent>(
      `SELECT c.id,c.title,c.signed_by AS "signedBy",c.relationship,c.media_id AS "mediaId",
       u.name AS "recordedByName",c.signed_at AS "signedAt" FROM consents c
       JOIN users u ON u.id=c.recorded_by WHERE c.patient_id=$1 ORDER BY c.signed_at DESC`,
      [patientId],
    );

    if (!admissionIds.length) {
      return {
        health,
        consents,
        prescriptions: [],
        administrations: [],
        patient,
        admissions,
        activeAdmission: null,
        notes: [],
        vitals: [],
        diagnoses: [],
        triage,
        radiology: [],
        lab: [],
      };
    }

    const notes = await this.db.query<ClinicalNote>(
      `${noteSelect} WHERE cn.admission_id=ANY($1::uuid[]) ORDER BY cn.created_at DESC`,
      [admissionIds],
    );
    const vitals = await this.db.query<VitalSigns>(
      `${vitalsSelect} WHERE vs.admission_id=ANY($1::uuid[]) ORDER BY vs.recorded_at DESC`,
      [admissionIds],
    );
    const diagnoses = await this.db.query<Diagnosis>(
      `${diagnosisSelect} WHERE d.admission_id=ANY($1::uuid[]) ORDER BY d.recorded_at DESC`,
      [admissionIds],
    );

    const radiology = await this.db.query<RadiologyOrder>(
      `${radiologySelect} WHERE r.admission_id=ANY($1::uuid[]) ORDER BY r.ordered_at DESC`,
      [admissionIds],
    );

    const lab = await withLabItems(
      this.db,
      await this.db.query<LabOrder>(
        `${labOrderSelect} WHERE lo.admission_id=ANY($1::uuid[]) ORDER BY lo.ordered_at DESC`,
        [admissionIds],
      ),
    );

    const prescriptions = await withPrescriptionItems(
      this.db,
      await this.db.query<Prescription>(
        `${prescriptionSelect} WHERE a.patient_id=$1 ORDER BY pr.prescribed_at DESC`,
        [patientId],
      ),
    );
    const administrations = await this.db.query<Administration>(
      `SELECT m.id,m.prescription_item_id AS "prescriptionItemId",m.status,m.notes,
       u.name AS "givenByName",m.given_at AS "givenAt" FROM administrations m
       JOIN users u ON u.id=m.given_by JOIN prescription_items i ON i.id=m.prescription_item_id
       JOIN prescriptions pr ON pr.id=i.prescription_id JOIN admissions a ON a.id=pr.admission_id
       WHERE a.patient_id=$1 ORDER BY m.given_at DESC`,
      [patientId],
    );

    return {
      health,
      consents,
      prescriptions,
      administrations,
      patient,
      admissions,
      activeAdmission,
      notes,
      vitals,
      diagnoses,
      triage,
      radiology,
      lab,
    };
  }

  // ── Notas clínicas ────────────────────────────────────────────────────────
  async createNote(user: User, admissionOrPatientId: string, body: unknown) {
    uuid(admissionOrPatientId);
    const input = parse(noteSchema, body);
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      const admissionId = await this.ensureAdmission(tx, admissionOrPatientId, user.id);
      await tx.query(
        `INSERT INTO clinical_notes(id,admission_id,author_id,type,content) VALUES($1,$2,$3,$4,$5)`,
        [id, admissionId, user.id, input.type, input.content],
      );
    });
    const [note] = await this.db.query<ClinicalNote>(`${noteSelect} WHERE cn.id=$1`, [id]);
    return note;
  }

  async updateNote(user: User, noteId: string, body: unknown) {
    uuid(noteId);
    const input = parse(noteSchema, body);
    const [updated] = await this.db.query(
      `UPDATE clinical_notes SET type=$1,content=$2,updated_at=NOW() WHERE id=$3 RETURNING id`,
      [input.type, input.content, noteId],
    );
    if (!updated) throw new NotFoundException('Nota clínica no encontrada.');
    const [note] = await this.db.query<ClinicalNote>(`${noteSelect} WHERE cn.id=$1`, [noteId]);
    return note;
  }

  // ── Signos vitales ────────────────────────────────────────────────────────
  async createVitals(user: User, admissionOrPatientId: string, body: unknown) {
    uuid(admissionOrPatientId);
    const v = parse(vitalsSchema, body);
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      const admissionId = await this.ensureAdmission(tx, admissionOrPatientId, user.id);
      await tx.query(
        `INSERT INTO vital_signs(id,admission_id,recorded_by,temperature,heart_rate,
         systolic_bp,diastolic_bp,respiratory_rate,oxygen_saturation,weight,height,notes)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          id,
          admissionId,
          user.id,
          v.temperature,
          v.heartRate,
          v.systolicBp,
          v.diastolicBp,
          v.respiratoryRate,
          v.oxygenSaturation,
          v.weight,
          v.height,
          v.notes,
        ],
      );
      await vitalsAlert(tx, admissionId, id, v);
    });
    const [vitals] = await this.db.query<VitalSigns>(`${vitalsSelect} WHERE vs.id=$1`, [id]);
    return vitals;
  }

  async updateVitals(user: User, vitalsId: string, body: unknown) {
    uuid(vitalsId);
    const v = parse(vitalsSchema, body);
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx.query(
        `UPDATE vital_signs SET temperature=$1,heart_rate=$2,systolic_bp=$3,diastolic_bp=$4,
       respiratory_rate=$5,oxygen_saturation=$6,weight=$7,height=$8,notes=$9
       WHERE id=$10 RETURNING id,admission_id`,
        [
          v.temperature,
          v.heartRate,
          v.systolicBp,
          v.diastolicBp,
          v.respiratoryRate,
          v.oxygenSaturation,
          v.weight,
          v.height,
          v.notes,
          vitalsId,
        ],
      );
      if (row) await vitalsAlert(tx, row.admission_id, vitalsId, v);
      return row;
    });
    if (!updated) throw new NotFoundException('Registro de signos vitales no encontrado.');
    const [vitals] = await this.db.query<VitalSigns>(`${vitalsSelect} WHERE vs.id=$1`, [vitalsId]);
    return vitals;
  }

  // ── Diagnósticos ──────────────────────────────────────────────────────────
  async createDiagnosis(user: User, admissionOrPatientId: string, body: unknown) {
    uuid(admissionOrPatientId);
    const input = parse(diagnosisSchema, body);
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      const admissionId = await this.ensureAdmission(tx, admissionOrPatientId, user.id);
      await tx.query(
        `INSERT INTO diagnoses(id,admission_id,recorded_by,code,description,type,is_primary)
         VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [id, admissionId, user.id, input.code, input.description, input.type, input.isPrimary],
      );
    });
    const [diag] = await this.db.query<Diagnosis>(`${diagnosisSelect} WHERE d.id=$1`, [id]);
    return diag;
  }

  async updateDiagnosis(user: User, diagId: string, body: unknown) {
    uuid(diagId);
    const input = parse(diagnosisSchema, body);
    const [updated] = await this.db.query(
      `UPDATE diagnoses SET code=$1,description=$2,type=$3,is_primary=$4 WHERE id=$5 RETURNING id`,
      [input.code, input.description, input.type, input.isPrimary, diagId],
    );
    if (!updated) throw new NotFoundException('Diagnóstico no encontrado.');
    const [diag] = await this.db.query<Diagnosis>(`${diagnosisSelect} WHERE d.id=$1`, [diagId]);
    return diag;
  }

  // ── Imágenes / adjuntos ───────────────────────────────────────────────────
  async uploadAttachment(user: User, entityType: string, entityId: string, body: unknown) {
    const type = parse(mediaEntitySchema, entityType);
    uuid(entityId);
    const input = parse(mediaSchema, body);
    const id = randomUUID();
    await this.db.query(
      `INSERT INTO media_attachments(id,entity_type,entity_id,uploaded_by,filename,mime_type,size_bytes,data_url,description)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        type,
        entityId,
        user.id,
        input.filename,
        input.mimeType,
        input.sizeBytes,
        input.dataUrl,
        input.description,
      ],
    );
    const [attachment] = await this.db.query<MediaAttachment>(`${mediaSelect} WHERE id=$1`, [id]);
    return attachment;
  }

  async getAttachments(entityType: string, entityId: string) {
    const type = parse(mediaEntitySchema, entityType);
    uuid(entityId);
    if (type === 'patient') {
      return this.db.query<MediaAttachment>(
        `${mediaSelect}
         WHERE (entity_type='patient' AND entity_id=$1)
            OR (entity_type='clinical_note' AND entity_id IN (
                  SELECT cn.id FROM clinical_notes cn
                  JOIN admissions a ON a.id = cn.admission_id
                  WHERE a.patient_id = $1
               ))
            OR (entity_type='lab_result' AND entity_id IN (
                  SELECT lo.id FROM lab_orders lo
                  JOIN admissions a ON a.id = lo.admission_id
                  WHERE a.patient_id = $1
               ))
            OR (entity_type='radiology_study' AND entity_id IN (
                  SELECT ro.id FROM radiology_orders ro
                  JOIN admissions a ON a.id = ro.admission_id
                  WHERE a.patient_id = $1
               ))
         ORDER BY uploaded_at DESC`,
        [entityId],
      );
    }
    return this.db.query<MediaAttachment>(
      `${mediaSelect} WHERE entity_type=$1 AND entity_id=$2 ORDER BY uploaded_at DESC`,
      [type, entityId],
    );
  }

  // ── Triage ────────────────────────────────────────────────────────────────
  async createTriage(user: User, body: unknown) {
    const t = parse(triageSchema, body);
    const [patient] = await this.db.query('SELECT id FROM patients WHERE id=$1', [t.patientId]);
    if (!patient) throw new NotFoundException('Paciente no encontrado.');
    const id = randomUUID();
    await friendly(
      this.db.query(
        `INSERT INTO triage_records(id,patient_id,admission_id,assessed_by,level,chief_complaint,
         discriminator,temperature,heart_rate,systolic_bp,oxygen_saturation,consciousness,notes)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          id,
          t.patientId,
          t.admissionId,
          user.id,
          t.level,
          t.chiefComplaint,
          t.discriminator,
          t.temperature,
          t.heartRate,
          t.systolicBp,
          t.oxygenSaturation,
          t.consciousness,
          t.notes,
        ],
      ),
    );
    const [record] = await this.db.query<TriageRecord>(`${triageSelect} WHERE tr.id=$1`, [id]);
    return record;
  }

  async updateTriage(user: User, triageId: string, body: unknown) {
    uuid(triageId);
    const t = parse(triageUpdateSchema, body);
    const [updated] = await this.db.query(
      `UPDATE triage_records SET level=$1,chief_complaint=$2,discriminator=$3,
       temperature=$4,heart_rate=$5,systolic_bp=$6,oxygen_saturation=$7,
       consciousness=$8,notes=$9
       WHERE id=$10 RETURNING id`,
      [
        t.level,
        t.chiefComplaint,
        t.discriminator,
        t.temperature,
        t.heartRate,
        t.systolicBp,
        t.oxygenSaturation,
        t.consciousness,
        t.notes,
        triageId,
      ],
    );
    if (!updated) throw new NotFoundException('Registro de triage no encontrado.');
    const [record] = await this.db.query<TriageRecord>(`${triageSelect} WHERE tr.id=$1`, [
      triageId,
    ]);
    return record;
  }

  async triageQueue() {
    return this.db.query<TriageRecord>(
      `SELECT ${triageColumns},
       p.given_name AS "givenName", p.family_name AS "familyName",
       p.record_number::int AS "recordNumber"
       FROM triage_records tr
       JOIN users u ON u.id=tr.assessed_by
       JOIN patients p ON p.id=tr.patient_id
       WHERE tr.reassessed_at IS NULL
       ORDER BY tr.level ASC, tr.assessed_at ASC`,
    );
  }
}

@Injectable()
export class LabService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(ClinicalService) private clinical: ClinicalService,
  ) {}

  async orders(status?: string) {
    const filtered = !!status && status !== 'all';
    const orders = await this.db.query<LabOrder>(
      `${labOrderSelect}
       ${filtered ? 'WHERE lo.status=$1' : ''} ORDER BY
         CASE lo.priority WHEN 'stat' THEN 1 WHEN 'urgent' THEN 2 ELSE 3 END,
         lo.ordered_at DESC
       LIMIT 100`,
      filtered ? [status] : [],
    );
    return withLabItems(this.db, orders);
  }

  async createOrder(user: User, body: unknown) {
    const input = parse(labOrderSchema, body);
    const id = randomUUID();
    await friendly(
      this.db.transaction(async (tx) => {
        const admissionId = await this.clinical.ensureAdmission(tx, input.admissionId, user.id);
        await tx.query(
          `INSERT INTO lab_orders(id,admission_id,ordered_by,priority,notes) VALUES($1,$2,$3,$4,$5)`,
          [id, admissionId, user.id, input.priority, input.notes],
        );
        for (const item of input.items) {
          const itemId = randomUUID();
          await tx.query(
            `INSERT INTO lab_order_items(id,order_id,test_name,test_code,sample_type)
             VALUES($1,$2,$3,$4,$5)`,
            [itemId, id, item.testName, item.testCode, item.sampleType],
          );
        }
      }),
    );
    return { id };
  }

  async resultItem(user: User, itemId: string, body: unknown) {
    uuid(itemId);
    const input = parse(labResultSchema, body);
    await this.db.transaction(async (tx) => {
      const [item] = await tx.query(
        `SELECT i.id,i.order_id,i.test_name,a.patient_id
         FROM lab_order_items i JOIN lab_orders o ON o.id=i.order_id
         JOIN admissions a ON a.id=o.admission_id WHERE i.id=$1`,
        [itemId],
      );
      if (!item) throw new NotFoundException('Elemento no encontrado.');
      const alert = labAlert(item.test_name, input);
      // Lock the order so concurrent results compute its status from a consistent view.
      await tx.query('SELECT id FROM lab_orders WHERE id=$1 FOR UPDATE', [item.order_id]);
      await tx.query(
        `UPDATE lab_order_items SET result_value=$1,result_unit=$2,reference_range=$3,
         is_abnormal=$4,resulted_at=NOW() WHERE id=$5`,
        [input.resultValue, input.resultUnit, input.referenceRange, alert.abnormal, itemId],
      );
      await setAlert(tx, item.patient_id, itemId, alert.message, alert.critical);
      await addCharge(tx, user.id, item.patient_id, 'LAB', itemId, {
        concept: `Laboratorio · ${item.test_name}`,
      });
      const [{ pending }] = await tx.query(
        `SELECT COUNT(*)::int AS pending FROM lab_order_items WHERE order_id=$1 AND resulted_at IS NULL`,
        [item.order_id],
      );
      await tx.query(
        pending === 0
          ? `UPDATE lab_orders SET status='completed',completed_at=NOW() WHERE id=$1`
          : `UPDATE lab_orders SET status='in_progress',completed_at=NULL WHERE id=$1`,
        [item.order_id],
      );
    });
    return { id: itemId };
  }
}

@Injectable()
export class PharmacyService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(ClinicalService) private clinical: ClinicalService,
  ) {}

  async prescriptions(status?: string) {
    const filtered = !!status && status !== 'all';
    const rxs = await this.db.query<Prescription>(
      `${prescriptionSelect}
       ${filtered ? 'WHERE pr.status=$1' : ''} ORDER BY pr.prescribed_at DESC LIMIT 100`,
      filtered ? [status] : [],
    );
    return withPrescriptionItems(this.db, rxs);
  }

  async createPrescription(user: User, body: unknown) {
    const input = parse(prescriptionSchema, body);
    const id = randomUUID();
    await friendly(
      this.db.transaction(async (tx) => {
        const admissionId = await this.clinical.ensureAdmission(tx, input.admissionId, user.id);
        const [{ patient_id: patientId }] = await tx.query(
          'SELECT patient_id FROM admissions WHERE id=$1',
          [admissionId],
        );
        const override = await checkAllergies(
          tx,
          patientId,
          input.items.map((i) => i.drugName),
          input.overrideReason,
        );
        await tx.query(
          `INSERT INTO prescriptions(id,admission_id,prescribed_by,notes,override_reason) VALUES($1,$2,$3,$4,$5)`,
          [id, admissionId, user.id, input.notes, override],
        );
        for (const item of input.items) {
          await tx.query(
            `INSERT INTO prescription_items(id,prescription_id,drug_name,concentration,dose,route,frequency,duration_days,instructions)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              randomUUID(),
              id,
              item.drugName,
              item.concentration,
              item.dose,
              item.route,
              item.frequency,
              item.durationDays,
              item.instructions,
            ],
          );
        }
      }),
    );
    return { id };
  }

  /** Discounts stock, records charges and closes the prescription as one operation. */
  async dispense(user: User, prescriptionId: string, body: unknown = {}) {
    uuid(prescriptionId);
    const input = parse(dispenseSchema, body ?? {});
    await this.db.transaction(async (tx) => {
      const [rx] = await tx.query(
        `SELECT pr.status,pr.override_reason,a.patient_id FROM prescriptions pr
         JOIN admissions a ON a.id=pr.admission_id WHERE pr.id=$1 FOR UPDATE OF pr`,
        [prescriptionId],
      );
      if (!rx) throw new NotFoundException('Prescripción no encontrada.');
      if (rx.status !== 'active') throw new ConflictException('Esta prescripción no está activa.');
      const rxItems = await tx.query(
        'SELECT id,drug_name FROM prescription_items WHERE prescription_id=$1',
        [prescriptionId],
      );
      // Rechecked here: the allergy may have been recorded after prescribing.
      const override = await checkAllergies(
        tx,
        rx.patient_id,
        rxItems.map((i) => i.drug_name),
        input.overrideReason || rx.override_reason,
      );
      if (new Set(input.items.map((i) => i.itemId)).size !== input.items.length)
        throw new ConflictException('Hay un medicamento repetido en la dispensación.');
      // Lock stock in a stable order so concurrent dispensations cannot deadlock.
      for (const line of [...input.items].sort((a, b) =>
        a.medicationId.localeCompare(b.medicationId),
      )) {
        if (!rxItems.some((i) => i.id === line.itemId))
          throw new ConflictException('El medicamento no pertenece a esta prescripción.');
        const [med] = await tx.query(
          'SELECT *,(expires_on < CURRENT_DATE) AS expired FROM medications WHERE id=$1 FOR UPDATE',
          [line.medicationId],
        );
        if (!med) throw new NotFoundException('Medicamento no encontrado en el inventario.');
        // The delivered product can differ from the prescribed name, so check it too.
        await checkAllergies(tx, rx.patient_id, [med.name], override || input.overrideReason);
        if (med.expired) throw new ConflictException(`${med.name} está caducado.`);
        if (med.stock < line.quantity)
          throw new ConflictException(
            `Existencia insuficiente de ${med.name}: quedan ${med.stock}.`,
          );
        await tx.query('UPDATE medications SET stock=stock-$2 WHERE id=$1', [
          med.id,
          line.quantity,
        ]);
        await tx.query(
          'INSERT INTO stock_moves(id,medication_id,quantity,reason,actor_id) VALUES($1,$2,$3,$4,$5)',
          [randomUUID(), med.id, -line.quantity, 'Dispensación de receta', user.id],
        );
        await tx.query(
          'UPDATE prescription_items SET quantity_dispensed=$2,dispensed_at=NOW() WHERE id=$1',
          [line.itemId, line.quantity],
        );
        await addCharge(tx, user.id, rx.patient_id, 'FARMACIA', line.itemId, {
          concept: `${med.name} · ${med.presentation}`,
          quantity: line.quantity,
          price: Number(med.unit_price),
        });
      }
      await tx.query(
        `UPDATE prescriptions SET status='dispensed',dispensed_at=NOW(),dispensed_by=$1,
         override_reason=COALESCE($3,override_reason) WHERE id=$2`,
        [user.id, prescriptionId, override || input.overrideReason],
      );
    });
    return { id: prescriptionId };
  }

  async setStatus(user: User, id: string, body: unknown) {
    uuid(id);
    const { status } = parse(prescriptionStatusSchema, body);
    const [row] = await this.db.query(
      `UPDATE prescriptions SET status=$2 WHERE id=$1 AND status IN ('active','suspended') RETURNING id`,
      [id, status],
    );
    if (!row) throw new ConflictException('Esta prescripción ya no puede modificarse.');
    return row;
  }

  async administer(user: User, itemId: string, body: unknown) {
    uuid(itemId);
    const input = parse(administrationSchema, body);
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      const [rx] = await tx.query(
        `SELECT pr.status,pr.override_reason,a.patient_id,a.discharged_at,i.drug_name
         FROM prescription_items i JOIN prescriptions pr ON pr.id=i.prescription_id
         JOIN admissions a ON a.id=pr.admission_id WHERE i.id=$1 FOR UPDATE OF pr`,
        [itemId],
      );
      if (!rx) throw new NotFoundException('Medicamento no encontrado.');
      if (rx.discharged_at) throw new ConflictException('El ingreso ya tiene alta.');
      if (input.status === 'given') {
        if (rx.status !== 'dispensed')
          throw new ConflictException(
            'Farmacia debe dispensar el medicamento antes de administrarlo.',
          );
        await checkAllergies(tx, rx.patient_id, [rx.drug_name], rx.override_reason);
      }
      await tx.query(
        'INSERT INTO administrations(id,prescription_item_id,status,notes,given_by) VALUES($1,$2,$3,$4,$5)',
        [id, itemId, input.status, input.notes, user.id],
      );
    });
    return { id };
  }
}
