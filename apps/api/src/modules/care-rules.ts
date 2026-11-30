// Rules shared by several modules: allergies, alerts, charges and agenda conflicts.
import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Sql } from './database';

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// Basic cross-reactivity families. They support the clinician, they do not replace
// a pharmacological database.
const penicillins = ['penicilina', 'amoxicilina', 'ampicilina', 'dicloxacilina', 'piperacilina'];
const cephalosporins = ['cefalosporina', 'ceftriaxona', 'cefalexina', 'cefotaxima', 'cefuroxima'];
const nsaids = [
  'aine',
  'ibuprofeno',
  'naproxeno',
  'diclofenaco',
  'ketorolaco',
  'aspirina',
  'acido acetilsalicilico',
  'indometacina',
  'meloxicam',
];
const sulfas = ['sulfa', 'sulfonamida', 'sulfametoxazol', 'trimetoprima/sulfametoxazol'];
// [names that identify the allergy, drugs that must raise the warning]
const FAMILIES: [string[], string[]][] = [
  [penicillins, [...penicillins, ...cephalosporins]],
  [cephalosporins, [...cephalosporins, ...penicillins]],
  [nsaids, nsaids],
  [sulfas, sulfas],
  [
    ['paracetamol', 'acetaminofen'],
    ['paracetamol', 'acetaminofen'],
  ],
  [
    ['metamizol', 'dipirona'],
    ['metamizol', 'dipirona'],
  ],
];
/** Whole-word match, tolerating plurals, so "aine" does not match "lidocaine". */
const mentions = (text: string, term: string) =>
  new RegExp(
    `(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?($|[^a-z0-9])`,
  ).test(text);

export function matchesAllergy(allergy: string, drug: string) {
  const a = normalize(allergy.trim());
  const d = normalize(drug.trim());
  if (mentions(d, a) || mentions(a, d)) return true;
  return FAMILIES.some(
    ([names, drugs]) => names.some((n) => mentions(a, n)) && drugs.some((n) => mentions(d, n)),
  );
}

export async function allergyConflicts(tx: Sql, patientId: string, drugs: string[]) {
  const allergies = await tx.query(
    "SELECT description,detail FROM health_items WHERE patient_id=$1 AND kind='allergy' AND active",
    [patientId],
  );
  return drugs.flatMap((drug) =>
    allergies
      .filter((a) => matchesAllergy(a.description, drug))
      .map(
        (a) =>
          `${drug} puede reaccionar con la alergia a ${a.description}${a.detail ? ` (${a.detail})` : ''}.`,
      ),
  );
}

/** "12,400" → 12400 · "0,9" → 0.9 */
const num = (text: string) => {
  const clean = text.trim();
  if (!/^-?[\d.,]+$/.test(clean)) return NaN;
  return Number(
    /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(clean) ? clean.replace(/,/g, '') : clean.replace(',', '.'),
  );
};
export function labAlert(
  test: string,
  r: {
    resultValue: string;
    resultUnit: string | null;
    referenceRange: string | null;
    isAbnormal: boolean;
  },
) {
  const value = num(r.resultValue);
  const range = r.referenceRange || '';
  const N = '([\\d.,]+)';
  const between = range.match(new RegExp(`^\\s*${N}\\s*(?:-|–|a)\\s*${N}`));
  const below = range.match(new RegExp(`^\\s*(?:<|≤|<=)\\s*${N}`));
  const above = range.match(new RegExp(`^\\s*(?:>|≥|>=)\\s*${N}`));
  const low = between ? num(between[1]) : above ? num(above[1]) : NaN;
  const high = between ? num(between[2]) : below ? num(below[1]) : NaN;
  // Comparisons with NaN are false: without numbers, only the technician's mark counts.
  const abnormal = r.isAbnormal || value < low || value > high;
  const critical = value < low * 0.7 || value > high * 1.5;
  return {
    abnormal,
    critical,
    message: abnormal
      ? `${test}: ${r.resultValue} ${r.resultUnit || ''}${range ? ` (referencia ${range})` : ''}`.replace(
          / +/g,
          ' ',
        )
      : null,
  };
}

/** Opens, updates or withdraws the alert that belongs to a clinical record. */
export async function setAlert(
  tx: Sql,
  patientId: string,
  sourceId: string,
  message: string | null,
  critical: boolean,
) {
  if (!message)
    await tx.query('DELETE FROM clinical_alerts WHERE source_id=$1 AND ack_at IS NULL', [sourceId]);
  else
    await tx.query(
      `INSERT INTO clinical_alerts(id,patient_id,source_id,critical,message) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(source_id) DO UPDATE SET critical=$4,message=$5,created_at=NOW(),ack_by=NULL,ack_at=NULL
       WHERE clinical_alerts.message<>$5`,
      [randomUUID(), patientId, sourceId, critical, message],
    );
  await tx.query("INSERT INTO outbox(id,type,entity_id) VALUES($1,'clinical.updated',$2)", [
    randomUUID(),
    patientId,
  ]);
}

export async function vitalsAlert(
  tx: Sql,
  admissionId: string,
  id: string,
  v: {
    temperature: number | null;
    heartRate: number | null;
    systolicBp: number | null;
    respiratoryRate: number | null;
    oxygenSaturation: number | null;
  },
) {
  const [patient] = await tx.query(
    `SELECT p.id,(p.birth_date > CURRENT_DATE-INTERVAL '14 years') AS child
     FROM admissions a JOIN patients p ON p.id=a.patient_id WHERE a.id=$1`,
    [admissionId],
  );
  const out = (n: number | null, low: number, high: number) => n !== null && (n < low || n > high);
  const found: string[] = [];
  if (out(v.temperature, 35, 39.4)) found.push(`temperatura ${v.temperature} °C`);
  if (out(v.oxygenSaturation, 90, 100)) found.push(`SpO₂ ${v.oxygenSaturation}%`);
  // Pulse, pressure and breathing limits below are for adults only.
  if (!patient.child) {
    if (out(v.heartRate, 40, 130)) found.push(`frecuencia cardiaca ${v.heartRate}`);
    if (out(v.systolicBp, 90, 179)) found.push(`presión sistólica ${v.systolicBp}`);
    if (out(v.respiratoryRate, 8, 30)) found.push(`frecuencia respiratoria ${v.respiratoryRate}`);
  }
  await setAlert(
    tx,
    patient.id,
    id,
    found.length ? `Signos críticos: ${found.join(', ')}` : null,
    true,
  );
}

/** Adds a charge once per source; repeating or correcting the record never duplicates it. */
export async function addCharge(
  tx: Sql,
  userId: string,
  patientId: string,
  code: string,
  sourceId: string | null,
  options: { concept?: string; quantity?: number; price?: number } = {},
) {
  const [catalog] = await tx.query('SELECT name,price FROM service_prices WHERE code=$1', [code]);
  await tx.query(
    `INSERT INTO charges(id,patient_id,code,concept,quantity,unit_price,source_id,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(source_id) DO NOTHING`,
    [
      randomUUID(),
      patientId,
      code,
      options.concept || catalog?.name || code,
      options.quantity || 1,
      options.price ?? Number(catalog?.price || 0),
      sourceId,
      userId,
    ],
  );
}

export async function bookAppointment(
  tx: Sql,
  userId: string,
  a: {
    patientId: string;
    doctorId: string;
    kind: string;
    specialty: string;
    room: string;
    startsAt: string;
    durationMin: number;
    reason: string | null;
  },
) {
  if (Date.parse(a.startsAt) < Date.now() - 5 * 60_000)
    throw new ConflictException('La cita no puede programarse en el pasado.');
  const [doctor] = await tx.query("SELECT id FROM users WHERE id=$1 AND role='doctor' AND active", [
    a.doctorId,
  ]);
  if (!doctor) throw new ConflictException('Selecciona un médico activo.');
  // One booking at a time, so two people cannot take the same slot.
  await tx.query('SELECT pg_advisory_xact_lock(482020)');
  const [clash] = await tx.query(
    `SELECT (doctor_id=$1) AS doctor,(patient_id=$2) AS patient FROM appointments
     WHERE status IN ('scheduled','arrived') AND (doctor_id=$1 OR patient_id=$2 OR lower(room)=lower($3))
     AND starts_at < $4::timestamptz+make_interval(mins=>$5::int)
     AND starts_at+make_interval(mins=>duration_min) > $4::timestamptz LIMIT 1`,
    [a.doctorId, a.patientId, a.room.trim(), a.startsAt, a.durationMin],
  );
  if (clash)
    throw new ConflictException(
      `${clash.doctor ? 'El médico' : clash.patient ? 'El paciente' : 'La sala o consultorio'} ya tiene una cita en ese horario.`,
    );
  const id = randomUUID();
  await tx.query(
    `INSERT INTO appointments(id,patient_id,doctor_id,kind,specialty,room,starts_at,duration_min,reason,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      id,
      a.patientId,
      a.doctorId,
      a.kind,
      a.specialty,
      a.room.trim(),
      a.startsAt,
      a.durationMin,
      a.reason,
      userId,
    ],
  );
  return id;
}
