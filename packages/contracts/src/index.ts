export type Role = 'admission' | 'nursing' | 'cleaning' | 'admin';
export type BedStatus = 'available' | 'occupied' | 'cleaning';
export type AdmissionType = 'hospitalization' | 'emergency' | 'outpatient';
export interface RuntimeConfig {
  demo: boolean;
  realtime: 'websocket' | 'polling';
  pollIntervalMs: number;
}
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
}
export interface Snapshot {
  beds: Bed[];
  admissions: Admission[];
  updatedAt: string;
}
export interface ChangeEvent {
  id: string;
  type: 'patient.created' | 'admission.created' | 'bed.updated' | 'admission.discharged';
  entityId: string;
  occurredAt: string;
}
export interface ApiError {
  message: string;
  code?: string;
  fields?: Record<string, string>;
}
export const ROLE_LABELS: Record<Role, string> = {
  admission: 'Admisión',
  nursing: 'Enfermería',
  cleaning: 'Limpieza',
  admin: 'Administración',
};
export const BED_LABELS: Record<BedStatus, string> = {
  available: 'Disponible',
  occupied: 'Ocupada',
  cleaning: 'En limpieza',
};
