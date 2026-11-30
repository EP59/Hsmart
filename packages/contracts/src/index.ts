export type Role =
  | 'admission'
  | 'nursing'
  | 'cleaning'
  | 'admin'
  | 'doctor'
  | 'lab'
  | 'pharmacy'
  | 'director'
  | 'billing'
  | 'imaging'
  | 'it';
export type BedStatus = 'available' | 'occupied' | 'cleaning' | 'reserved';
export type AdmissionType = 'hospitalization' | 'emergency' | 'outpatient';
export type TriageLevel = 1 | 2 | 3 | 4 | 5;
export type NoteType =
  | 'anamnesis'
  | 'physical_exam'
  | 'evolution'
  | 'discharge_summary'
  | 'emergency_note'
  | 'procedure';
export type LabPriority = 'routine' | 'urgent' | 'stat';
export type LabOrderStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';
export type PrescriptionStatus = 'active' | 'dispensed' | 'cancelled' | 'suspended';
export type RadiologyModality =
  'xray' | 'ct' | 'mri' | 'ultrasound' | 'mammography' | 'fluoroscopy' | 'other';

export interface User {
  id: string;
  name: string;
  role: Role;
}
export interface Patient {
  id: string;
  recordNumber: number;
  givenName: string;
  familyName: string;
  birthDate: string | null;
  provisional: boolean;
  createdAt: string;
  sex: 'female' | 'male' | 'other' | null;
  bloodType: string | null;
  phone: string | null;
  emergencyContact: string | null;
  insurer: string | null;
  policyNumber: string | null;
  noKnownAllergies: boolean;
}
export interface Admission {
  id: string;
  patientId: string;
  patientName: string;
  recordNumber: number;
  type: AdmissionType;
  service: string;
  critical: boolean;
  admittedAt: string;
  dischargedAt: string | null;
  bedCode: string | null;
}
export interface Bed {
  id: string;
  code: string;
  area: string;
  floor: number;
  status: BedStatus;
  version: number;
  updatedAt: string;
  admissionId: string | null;
  patientName: string | null;
  recordNumber: number | null;
  critical: boolean;
  cleaningStartedAt: string | null;
  reservedFor: string | null;
  reservedForName: string | null;
}
export interface Snapshot {
  beds: Bed[];
  admissions: Admission[];
  alerts: ClinicalAlert[];
  updatedAt: string;
}
export interface ChangeEvent {
  id: string;
  type:
    | 'patient.created'
    | 'admission.created'
    | 'bed.updated'
    | 'admission.discharged'
    | 'clinical.updated'
    | 'lab.updated';
  entityId: string;
  occurredAt: string;
}
export interface ApiError {
  message: string;
  code?: string;
  fields?: Record<string, string>;
}

// ── Historia Clínica ──────────────────────────────────────────────────────────
export interface ClinicalNote {
  id: string;
  admissionId: string;
  authorId: string;
  authorName: string;
  type: NoteType;
  content: string;
  createdAt: string;
  updatedAt: string;
  attachments?: MediaAttachment[];
}
export interface VitalSigns {
  id: string;
  admissionId: string;
  recordedBy: string;
  recordedByName: string;
  recordedAt: string;
  temperature: number | null;
  heartRate: number | null;
  systolicBp: number | null;
  diastolicBp: number | null;
  respiratoryRate: number | null;
  oxygenSaturation: number | null;
  weight: number | null;
  height: number | null;
  notes: string | null;
}
export interface MediaAttachment {
  id: string;
  entityType: 'clinical_note' | 'lab_result' | 'patient' | 'radiology_study';
  entityId: string;
  uploadedBy: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  description: string | null;
  uploadedAt: string;
}
export interface Diagnosis {
  id: string;
  admissionId: string;
  recordedBy: string;
  recordedByName: string;
  recordedAt: string;
  code: string | null;
  description: string;
  type: 'working' | 'confirmed' | 'differential' | 'discharge';
  isPrimary: boolean;
}
export interface PatientRecord {
  patient: Patient;
  admissions: Admission[];
  activeAdmission: Admission | null;
  notes: ClinicalNote[];
  vitals: VitalSigns[];
  diagnoses: Diagnosis[];
  triage: TriageRecord | null;
  radiology: RadiologyOrder[];
  lab: LabOrder[];
  health: HealthItem[];
  prescriptions: Prescription[];
  administrations: Administration[];
  consents: Consent[];
}

// ── Radiología ────────────────────────────────────────────────────────────────
export interface RadiologyOrder {
  id: string;
  admissionId: string;
  patientId: string;
  patientName: string;
  recordNumber: number;
  orderedBy: string;
  orderedByName: string;
  orderedAt: string;
  modality: RadiologyModality;
  study: string;
  bodyRegion: string | null;
  priority: LabPriority;
  clinicalIndication: string | null;
  contrast: boolean;
  status: LabOrderStatus;
  findings: string | null;
  impression: string | null;
  reportedBy: string | null;
  reportedByName: string | null;
  reportedAt: string | null;
  imageCount: number;
}

// ── Triage ────────────────────────────────────────────────────────────────────
export interface TriageRecord {
  id: string;
  patientId: string;
  admissionId: string | null;
  assessedBy: string;
  assessedByName: string;
  assessedAt: string;
  level: TriageLevel;
  chiefComplaint: string;
  discriminator: string;
  temperature: number | null;
  heartRate: number | null;
  systolicBp: number | null;
  oxygenSaturation: number | null;
  consciousness: 'alert' | 'voice' | 'pain' | 'unresponsive' | null;
  notes: string | null;
  reassessedAt: string | null;
}

// ── Laboratorio ───────────────────────────────────────────────────────────────
export interface LabOrderItem {
  id: string;
  orderId: string;
  testName: string;
  testCode: string | null;
  sampleType: string | null;
  resultValue: string | null;
  resultUnit: string | null;
  referenceRange: string | null;
  isAbnormal: boolean | null;
  resultedAt: string | null;
}
export interface LabOrder {
  id: string;
  admissionId: string;
  patientName: string;
  recordNumber: number;
  orderedBy: string;
  orderedByName: string;
  orderedAt: string;
  priority: LabPriority;
  status: LabOrderStatus;
  notes: string | null;
  completedAt: string | null;
  items: LabOrderItem[];
  attachments?: MediaAttachment[];
}

// ── Farmacia ──────────────────────────────────────────────────────────────────
export interface PrescriptionItem {
  id: string;
  prescriptionId: string;
  drugName: string;
  concentration: string | null;
  dose: string;
  route: string;
  frequency: string;
  durationDays: number | null;
  instructions: string | null;
  quantityDispensed: number | null;
  dispensedAt: string | null;
}
export interface Prescription {
  id: string;
  admissionId: string;
  patientName: string;
  recordNumber: number;
  prescribedBy: string;
  prescribedByName: string;
  prescribedAt: string;
  status: PrescriptionStatus;
  notes: string | null;
  dispensedAt: string | null;
  dispensedBy: string | null;
  patientId: string;
  overrideReason: string | null;
  items: PrescriptionItem[];
}

// ── Antecedentes, alertas, agenda, inventario y facturación ────────────────────
export type HealthKind = 'allergy' | 'medication' | 'condition' | 'surgery' | 'family';
export interface HealthItem {
  id: string;
  patientId: string;
  kind: HealthKind;
  description: string;
  detail: string | null;
  severe: boolean;
  active: boolean;
  recordedByName: string;
  recordedAt: string;
}
export interface ClinicalAlert {
  id: string;
  patientId: string;
  patientName: string;
  critical: boolean;
  message: string;
  createdAt: string;
}
export interface Administration {
  id: string;
  prescriptionItemId: string;
  status: 'given' | 'refused' | 'held';
  notes: string | null;
  givenByName: string;
  givenAt: string;
}
export interface Consent {
  id: string;
  title: string;
  signedBy: string;
  relationship: string | null;
  mediaId: string | null;
  recordedByName: string;
  signedAt: string;
}
export type AppointmentKind = 'consult' | 'followup' | 'surgery';
export type AppointmentStatus = 'scheduled' | 'arrived' | 'done' | 'cancelled' | 'no_show';
export interface Appointment {
  id: string;
  patientId: string;
  patientName: string;
  recordNumber: number;
  doctorId: string;
  doctorName: string;
  kind: AppointmentKind;
  specialty: string;
  room: string;
  startsAt: string;
  durationMin: number;
  status: AppointmentStatus;
  reason: string | null;
}
export interface Medication {
  id: string;
  name: string;
  presentation: string;
  stock: number;
  minStock: number;
  unitPrice: number;
  expiresOn: string | null;
}
export interface Account {
  patient: Patient;
  charges: {
    id: string;
    code: string;
    concept: string;
    quantity: number;
    unitPrice: number;
    total: number;
    voided: boolean;
    createdAt: string;
  }[];
  payments: { id: string; amount: number; method: string; createdAt: string }[];
  claims: {
    id: string;
    insurer: string;
    policyNumber: string;
    amount: number;
    status: 'pending' | 'authorized' | 'rejected' | 'paid';
    authorizationCode: string | null;
    createdAt: string;
  }[];
  total: number;
  paid: number;
  balance: number;
}
export interface AccountSummary {
  patientId: string;
  patientName: string;
  recordNumber: number;
  insurer: string | null;
  total: number;
  paid: number;
  balance: number;
}
export interface Report {
  beds: { total: number; occupied: number; available: number; cleaning: number; reserved: number };
  admissions: number;
  discharges: number;
  avgStayDays: number | null;
  avgLabHours: number | null;
  avgAlertMinutes: number | null;
  openAlerts: number;
  lowStock: number;
  billed: number;
  collected: number;
  byService: { label: string; value: number }[];
  byDay: { label: string; value: number }[];
  triage: { label: string; value: number }[];
  diagnoses: { label: string; value: number }[];
  appointments: { label: string; value: number }[];
}
export interface StaffUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  active: boolean;
}
export const HEALTH_LABELS: Record<HealthKind, string> = {
  allergy: 'Alergia',
  medication: 'Medicación actual',
  condition: 'Enfermedad',
  surgery: 'Cirugía previa',
  family: 'Antecedente familiar',
};
export const APPOINTMENT_KIND_LABELS: Record<AppointmentKind, string> = {
  consult: 'Consulta',
  followup: 'Seguimiento',
  surgery: 'Cirugía',
};
export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: 'Programada',
  arrived: 'En espera',
  done: 'Atendida',
  cancelled: 'Cancelada',
  no_show: 'No asistió',
};

// ── Labels ─────────────────────────────────────────────────────────────────────
export const ROLE_LABELS: Record<Role, string> = {
  admission: 'Admisión',
  nursing: 'Enfermería',
  cleaning: 'Limpieza',
  admin: 'Administración',
  doctor: 'Médico',
  lab: 'Laboratorio',
  pharmacy: 'Farmacia',
  director: 'Dirección',
  billing: 'Facturación',
  imaging: 'Imagenología',
  it: 'Sistemas (TI)',
};
export const BED_LABELS: Record<BedStatus, string> = {
  available: 'Disponible',
  occupied: 'Ocupada',
  cleaning: 'En limpieza',
  reserved: 'Reservada',
};
export const TRIAGE_LABELS: Record<TriageLevel, string> = {
  1: 'Reanimación',
  2: 'Emergencia',
  3: 'Urgente',
  4: 'Menos urgente',
  5: 'No urgente',
};
export const TRIAGE_COLORS: Record<TriageLevel, string> = {
  1: '#e53e3e',
  2: '#dd6b20',
  3: '#d69e2e',
  4: '#38a169',
  5: '#3182ce',
};
export const NOTE_LABELS: Record<NoteType, string> = {
  anamnesis: 'Anamnesis',
  physical_exam: 'Exploración física',
  evolution: 'Nota de evolución',
  discharge_summary: 'Resumen de alta',
  emergency_note: 'Nota de urgencias',
  procedure: 'Procedimiento',
};
export const LAB_PRIORITY_LABELS: Record<LabPriority, string> = {
  routine: 'Rutina',
  urgent: 'Urgente',
  stat: 'STAT',
};
export const MODALITY_LABELS: Record<RadiologyModality, string> = {
  xray: 'Radiografía',
  ct: 'Tomografía (TC)',
  mri: 'Resonancia magnética',
  ultrasound: 'Ultrasonido',
  mammography: 'Mastografía',
  fluoroscopy: 'Fluoroscopía',
  other: 'Otro estudio',
};
export const PRESCRIPTION_STATUS_LABELS: Record<PrescriptionStatus, string> = {
  active: 'Activa',
  dispensed: 'Dispensada',
  cancelled: 'Cancelada',
  suspended: 'Suspendida',
};
