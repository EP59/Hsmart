import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileText,
  FlaskConical,
  Heart,
  History as HistoryIcon,
  Image as ImageIcon,
  Plus,
  ScanLine,
  Stethoscope,
  Thermometer,
  Upload,
  X,
  Search,
} from 'lucide-react';
import type {
  Admission,
  ClinicalNote,
  Diagnosis,
  MediaAttachment,
  NoteType,
  Patient,
  PatientRecord,
  TriageLevel,
  TriageRecord,
  VitalSigns,
} from '@hsmart/contracts';
import { NOTE_LABELS, TRIAGE_COLORS, TRIAGE_LABELS } from '@hsmart/contracts';
import { api, describeError, newKey, post, put } from './api';
import { Empty, ErrorNotice, Modal, Spinner, SubmitButton } from './components';
import { ImageUpload, ImageViewer } from './media';
import { LabHistory } from './labpharmacy';
import { RadiologyHistory } from './radiology';

const record = (n: number) => String(n).padStart(6, '0');
const fmt = (d: string) =>
  new Date(d).toLocaleString('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const fmtDay = (d: string) =>
  new Date(d).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
const ADMISSION_TYPES: Record<string, string> = {
  hospitalization: 'Hospitalización',
  emergency: 'Urgencias',
  outpatient: 'Consulta externa',
};

/** Days between admission and discharge (or now, for the current admission). */
/** "Servicio · Tipo", without repeating a type that matches the service name. */
function admissionTitle(a: Admission) {
  const type = ADMISSION_TYPES[a.type] || a.type;
  return type === a.service ? a.service : `${a.service} · ${type}`;
}

function stay(a: Admission) {
  const end = a.dischargedAt ? new Date(a.dischargedAt) : new Date();
  const days = Math.floor((end.getTime() - new Date(a.admittedAt).getTime()) / 86_400_000);
  return days < 1 ? 'menos de 1 día' : days === 1 ? '1 día' : `${days} días`;
}

/** Narrows the record to one admission, so each stay can be read on its own. */
function recordFor(data: PatientRecord, admissionId: string): PatientRecord {
  if (admissionId === 'all') return data;
  const mine = <T extends { admissionId: string | null }>(rows: T[] = []) =>
    rows.filter((r) => r.admissionId === admissionId);
  return {
    ...data,
    notes: mine(data.notes),
    vitals: mine(data.vitals),
    diagnoses: mine(data.diagnoses),
    lab: mine(data.lab),
    radiology: mine(data.radiology),
  };
}

// ─── Hook para cargar el expediente ──────────────────────────────────────────
function useRecord(patientId: string) {
  const [data, setData] = useState<PatientRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    api<PatientRecord>(`/patients/${patientId}/record`)
      .then((d) => {
        if (!current) return;
        setData(d);
        setError('');
      })
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [patientId, rev]);

  return { data, loading, error, refresh: () => setRev((v) => v + 1) };
}

// ─── Componente principal ─────────────────────────────────────────────────────
export function ClinicalRecord({
  patientId,
  patientName,
  canWrite,
  canReportRadiology = false,
  onClose,
}: {
  patientId: string;
  patientName: string;
  canWrite: boolean;
  canReportRadiology?: boolean;
  onClose: () => void;
}) {
  const { data, loading, error, refresh } = useRecord(patientId);
  const [tab, setTab] = useState<
    'summary' | 'history' | 'notes' | 'vitals' | 'images' | 'lab' | 'radiology' | 'triage'
  >('summary');
  // Admission being viewed; until the user picks one, the current admission (or all).
  const [episode, setEpisode] = useState<string | null>(null);
  const [imgRev, setImgRev] = useState(0);
  const [dialog, setDialog] = useState<
    | { kind: 'note'; note?: ClinicalNote }
    | { kind: 'vitals'; vitals?: VitalSigns }
    | { kind: 'image' }
    | { kind: 'diagnosis'; diagnosis?: Diagnosis }
    | { kind: 'triage'; triage?: TriageRecord }
    | { kind: 'patient'; patient: Patient }
    | null
  >(null);

  const activeAdmission = data?.activeAdmission;
  const targetAdmissionId = activeAdmission?.id || patientId;
  const selected =
    episode && data?.admissions.some((a) => a.id === episode)
      ? episode
      : activeAdmission?.id || 'all';
  const selectedAdmission = data?.admissions.find((a) => a.id === selected) || null;
  const view = data ? recordFor(data, selected) : null;
  // Tabs whose content belongs to one admission and follows the admission selector.
  const byAdmission = ['summary', 'notes', 'vitals', 'lab', 'radiology'].includes(tab);
  const closed = byAdmission && !!selectedAdmission?.dischargedAt;
  // A closed admission is read-only: new entries always go to the current admission.
  const writable = canWrite && !closed;
  const displayPatientName = data
    ? `${data.patient.givenName} ${data.patient.familyName}`.trim()
    : patientName;

  const tabs = [
    { id: 'summary' as const, label: 'Resumen', Icon: Stethoscope },
    { id: 'history' as const, label: 'Historial', Icon: HistoryIcon },
    { id: 'notes' as const, label: 'Notas clínicas', Icon: FileText },
    { id: 'vitals' as const, label: 'Signos vitales', Icon: Heart },
    { id: 'images' as const, label: 'Imágenes', Icon: ImageIcon },
    { id: 'lab' as const, label: 'Laboratorio', Icon: FlaskConical },
    { id: 'radiology' as const, label: 'Radiología', Icon: ScanLine },
    { id: 'triage' as const, label: 'Triage', Icon: AlertTriangle },
  ];

  return (
    <div className="clinical-overlay" role="dialog" aria-label="Expediente clínico" aria-modal>
      <div className="clinical-panel">
        {/* Header */}
        <div className="clinical-header">
          <div>
            <span className="eyebrow">Expediente clínico</span>
            <h2>{displayPatientName}</h2>
            {data && (
              <span className="muted-text">
                Exp. {record(data.patient.recordNumber)}
                {data.patient.birthDate &&
                  ` · Nacido el ${data.patient.birthDate.split('-').reverse().join('/')}`}
                {activeAdmission && ` · Ingresado: ${activeAdmission.service}`}
              </span>
            )}
          </div>
          <button className="icon-button" aria-label="Cerrar expediente" onClick={onClose}>
            <X />
          </button>
        </div>

        {/* Triage banner */}
        {data?.triage && (
          <div
            className="triage-banner"
            style={{ borderLeftColor: TRIAGE_COLORS[data.triage.level as TriageLevel] }}
          >
            <AlertTriangle
              size={18}
              style={{ color: TRIAGE_COLORS[data.triage.level as TriageLevel] }}
            />
            <span>
              Triage: <strong>{TRIAGE_LABELS[data.triage.level as TriageLevel]}</strong> —{' '}
              {data.triage.chiefComplaint}
            </span>
            <span className="muted-text" style={{ marginLeft: 'auto' }}>
              {fmt(data.triage.assessedAt)}
            </span>
          </div>
        )}

        {/* Tabs */}
        <div className="clinical-tabs" role="tablist">
          {tabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={`clinical-tab ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="clinical-body">
          {loading ? (
            <div className="loading-line">
              <Spinner /> Cargando expediente…
            </div>
          ) : error ? (
            <ErrorNotice message={error} />
          ) : !data || !view ? null : (
            <>
              {byAdmission && data.admissions.length > 0 && (
                <EpisodeBar
                  admissions={data.admissions}
                  selected={selected}
                  onSelect={setEpisode}
                />
              )}
              {closed && selectedAdmission?.dischargedAt && (
                <div className="episode-closed" role="status">
                  <HistoryIcon size={17} />
                  <span>
                    Ingreso cerrado: alta el {fmtDay(selectedAdmission.dischargedAt)}. Se muestra
                    solo para consulta; los registros nuevos se agregan al ingreso actual.
                  </span>
                </div>
              )}
              {tab === 'summary' && (
                <SummaryTab
                  data={view}
                  canWrite={writable}
                  onOpenHistory={() => setTab('history')}
                  onEditPatient={() => setDialog({ kind: 'patient', patient: data.patient })}
                  onAddDiagnosis={() => setDialog({ kind: 'diagnosis' })}
                  onEditDiagnosis={(diagnosis) => setDialog({ kind: 'diagnosis', diagnosis })}
                />
              )}
              {tab === 'history' && (
                <HistoryTab
                  data={data}
                  onOpen={(id) => {
                    setEpisode(id);
                    setTab('summary');
                  }}
                />
              )}
              {tab === 'notes' && (
                <NotesTab
                  notes={view.notes}
                  canWrite={writable}
                  onAdd={() => setDialog({ kind: 'note' })}
                  onEdit={(note) => setDialog({ kind: 'note', note })}
                />
              )}
              {tab === 'vitals' && (
                <VitalsTab
                  vitals={view.vitals}
                  canWrite={writable}
                  onAdd={() => setDialog({ kind: 'vitals' })}
                  onEdit={(vitals) => setDialog({ kind: 'vitals', vitals })}
                />
              )}
              {tab === 'images' && (
                <ImagesTab
                  key={imgRev}
                  patientId={patientId}
                  canWrite={canWrite}
                  onAdd={() => setDialog({ kind: 'image' })}
                />
              )}
              {tab === 'lab' && <LabHistory orders={view.lab || []} />}
              {tab === 'radiology' && (
                <RadiologyHistory
                  studies={view.radiology || []}
                  canReport={canReportRadiology}
                  onChanged={() => {
                    setImgRev((v) => v + 1);
                    refresh();
                  }}
                />
              )}
              {tab === 'triage' && (
                <TriageTab
                  triage={data.triage}
                  canWrite={canWrite}
                  onAdd={() => setDialog({ kind: 'triage' })}
                  onEdit={(triage) => setDialog({ kind: 'triage', triage })}
                />
              )}
            </>
          )}
        </div>

        {/* Action buttons */}
        {writable && (
          <div className="clinical-footer">
            {tab === 'notes' && (
              <button className="button primary" onClick={() => setDialog({ kind: 'note' })}>
                <Plus size={18} /> Nueva nota
              </button>
            )}
            {tab === 'vitals' && (
              <button className="button primary" onClick={() => setDialog({ kind: 'vitals' })}>
                <Plus size={18} /> Registrar signos
              </button>
            )}
            {tab === 'images' && (
              <button className="button primary" onClick={() => setDialog({ kind: 'image' })}>
                <Upload size={18} /> Subir imagen
              </button>
            )}
            {tab === 'triage' && (
              <button className="button primary" onClick={() => setDialog({ kind: 'triage' })}>
                <Plus size={18} /> Nuevo triage
              </button>
            )}
          </div>
        )}
      </div>

      {/* Dialogs */}
      {dialog?.kind === 'patient' && (
        <PatientEditModal
          patient={dialog.patient}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'note' && (
        <NoteForm
          admissionId={targetAdmissionId}
          note={dialog.note}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'vitals' && (
        <VitalsForm
          admissionId={targetAdmissionId}
          initial={dialog.vitals}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'image' && (
        <ImageUpload
          entityType="patient"
          entityId={patientId}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            setImgRev((v) => v + 1);
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'diagnosis' && (
        <DiagnosisForm
          admissionId={targetAdmissionId}
          initial={dialog.diagnosis}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'triage' && (
        <TriageForm
          patientId={patientId}
          admissionId={activeAdmission?.id}
          initial={dialog.triage}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

// ─── Modal: Editar datos del paciente ─────────────────────────────────────────
function PatientEditModal({
  patient,
  onClose,
  onSaved,
}: {
  patient: Patient;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    givenName: patient.givenName,
    familyName: patient.familyName || '',
    birthDate: patient.birthDate || '',
    provisional: patient.provisional,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.givenName.trim()) {
      setError('El nombre es obligatorio.');
      return;
    }
    if (!form.provisional && !form.familyName.trim()) {
      setError('Escribe los apellidos o activa identidad provisional.');
      return;
    }
    setBusy(true);
    try {
      await put(`/patients/${patient.id}`, {
        givenName: form.givenName.trim(),
        familyName: form.familyName.trim(),
        birthDate: form.birthDate || null,
        provisional: form.provisional,
      });
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Modificar datos del paciente"
      description="Actualiza la información personal del expediente."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        <label className="check-row">
          <input
            type="checkbox"
            checked={form.provisional}
            onChange={(e) => setForm({ ...form, provisional: e.target.checked })}
          />
          <span>
            <strong>Identidad provisional</strong>
          </span>
        </label>
        <div className="form-grid">
          <label>
            Nombre(s) *
            <input
              value={form.givenName}
              onChange={(e) => setForm({ ...form, givenName: e.target.value })}
              required
            />
          </label>
          <label>
            Apellidos {form.provisional ? '(opcional)' : '*'}
            <input
              value={form.familyName}
              onChange={(e) => setForm({ ...form, familyName: e.target.value })}
              required={!form.provisional}
            />
          </label>
          <label className="span-full">
            Fecha de nacimiento
            <input
              type="date"
              value={form.birthDate}
              onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
            />
          </label>
        </div>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Guardar cambios</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

// ─── Pestaña resumen ──────────────────────────────────────────────────────────
function SummaryTab({
  data,
  canWrite,
  onEditPatient,
  onAddDiagnosis,
  onEditDiagnosis,
  onOpenHistory,
}: {
  data: PatientRecord;
  canWrite: boolean;
  onOpenHistory: () => void;
  onEditPatient: () => void;
  onAddDiagnosis: () => void;
  onEditDiagnosis: (d: Diagnosis) => void;
}) {
  const lastVitals = data.vitals[0];
  return (
    <div className="summary-grid">
      {/* Datos del paciente */}
      <div className="panel summary-card">
        <div className="section-title">
          <h3>Datos del paciente</h3>
          {canWrite && (
            <button className="button secondary" onClick={onEditPatient}>
              <Edit3 size={15} /> Editar
            </button>
          )}
        </div>
        <dl className="detail-list">
          <dt>Nombre completo</dt>
          <dd>
            {data.patient.givenName} {data.patient.familyName}
          </dd>
          <dt>Expediente</dt>
          <dd>{record(data.patient.recordNumber)}</dd>
          <dt>Fecha de nacimiento</dt>
          <dd>
            {data.patient.birthDate
              ? data.patient.birthDate.split('-').reverse().join('/')
              : 'No registrada'}
          </dd>
          <dt>Identidad</dt>
          <dd>{data.patient.provisional ? 'Provisional' : 'Verificada'}</dd>
        </dl>
      </div>

      {/* Últimos signos vitales */}
      {lastVitals && (
        <div className="panel summary-card">
          <div className="section-title">
            <h3>Últimos signos vitales</h3>
            <span className="muted-text">{fmt(lastVitals.recordedAt)}</span>
          </div>
          <div className="vitals-grid">
            {lastVitals.temperature !== null && (
              <div className="vital-chip">
                <Thermometer size={16} />
                <strong>{lastVitals.temperature}°C</strong>
                <span>Temp.</span>
              </div>
            )}
            {lastVitals.heartRate !== null && (
              <div className="vital-chip">
                <Heart size={16} />
                <strong>{lastVitals.heartRate} bpm</strong>
                <span>FC</span>
              </div>
            )}
            {lastVitals.systolicBp !== null && (
              <div className="vital-chip">
                <Activity size={16} />
                <strong>
                  {lastVitals.systolicBp}/{lastVitals.diastolicBp}
                </strong>
                <span>TA</span>
              </div>
            )}
            {lastVitals.oxygenSaturation !== null && (
              <div className="vital-chip">
                <Activity size={16} />
                <strong>{lastVitals.oxygenSaturation}%</strong>
                <span>SpO₂</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Diagnósticos */}
      <div className="panel summary-card span-full">
        <div className="section-title">
          <h3>Diagnósticos</h3>
          {canWrite && (
            <button className="button secondary" onClick={onAddDiagnosis}>
              <Plus size={16} /> Agregar
            </button>
          )}
        </div>
        {!data.diagnoses.length ? (
          <Empty title="Sin diagnósticos registrados">Agrega el diagnóstico del paciente.</Empty>
        ) : (
          <div className="diagnosis-list">
            {data.diagnoses.map((d) => (
              <div key={d.id} className="diagnosis-row">
                <span className={`diag-badge ${d.type}`}>{diagLabel(d.type)}</span>
                <div style={{ flex: 1 }}>
                  <strong>{d.description}</strong>
                  {d.code && <span className="muted-text"> · {d.code}</span>}
                </div>
                {d.isPrimary && <span className="primary-badge">Principal</span>}
                {canWrite && (
                  <button
                    className="button secondary"
                    style={{ padding: '4px 10px', minHeight: 32, gap: 4 }}
                    onClick={() => onEditDiagnosis(d)}
                  >
                    <Edit3 size={14} /> Editar
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historial de ingresos */}
      <div className="panel summary-card span-full">
        <div className="section-title">
          <h3>Historial de ingresos</h3>
          {data.admissions.length > 0 && (
            <button className="button secondary" onClick={onOpenHistory}>
              <HistoryIcon size={15} /> Ver historial
            </button>
          )}
        </div>
        {!data.admissions.length ? (
          <Empty title="Sin ingresos previos">
            No hay registros de ingresos anteriores para este paciente.
          </Empty>
        ) : (
          <p className="muted-text">
            {data.admissions.length === 1
              ? '1 ingreso registrado'
              : `${data.admissions.length} ingresos registrados`}
            {data.admissions.some((a) => a.dischargedAt) &&
              ` · última alta: ${fmtDay(
                data.admissions.find((a) => a.dischargedAt)!.dischargedAt!,
              )}`}
            . Cada alta conserva sus notas, signos, diagnósticos y estudios.
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Selector de ingreso ──────────────────────────────────────────────────────
function EpisodeBar({
  admissions,
  selected,
  onSelect,
}: {
  admissions: Admission[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  if (admissions.length < 2) return null;
  return (
    <div className="episode-bar" role="group" aria-label="Ver registros por ingreso">
      <button
        aria-pressed={selected === 'all'}
        className={selected === 'all' ? 'selected' : ''}
        onClick={() => onSelect('all')}
      >
        <strong>Todos los ingresos</strong>
        <span>{admissions.length} en total</span>
      </button>
      {admissions.map((a) => (
        <button
          key={a.id}
          aria-pressed={selected === a.id}
          className={selected === a.id ? 'selected' : ''}
          onClick={() => onSelect(a.id)}
        >
          <strong>
            {a.dischargedAt
              ? `${fmtDay(a.admittedAt)} – ${fmtDay(a.dischargedAt)}`
              : `Ingreso actual · desde ${fmtDay(a.admittedAt)}`}
          </strong>
          <span>{admissionTitle(a)}</span>
        </button>
      ))}
    </div>
  );
}

// ─── Pestaña historial ────────────────────────────────────────────────────────
function HistoryTab({ data, onOpen }: { data: PatientRecord; onOpen: (id: string) => void }) {
  if (!data.admissions.length)
    return (
      <Empty title="Sin ingresos registrados">
        El historial se forma con cada ingreso y alta del paciente.
      </Empty>
    );
  return (
    <div className="history-timeline">
      {data.admissions.map((a) => {
        const r = recordFor(data, a.id);
        const diagnoses = [...r.diagnoses].sort(
          (x, y) => Number(y.isPrimary) - Number(x.isPrimary),
        );
        const summary = r.notes.find((n) => n.type === 'discharge_summary');
        const labResults = (r.lab || []).flatMap((o) => o.items);
        const abnormal = labResults.filter((i) => i.isAbnormal).length;
        const counts = [
          [r.notes.length, 'nota clínica', 'notas clínicas'],
          [r.vitals.length, 'registro de signos', 'registros de signos'],
          [(r.lab || []).length, 'orden de laboratorio', 'órdenes de laboratorio'],
          [(r.radiology || []).length, 'estudio de imagen', 'estudios de imagen'],
        ] as const;
        return (
          <article key={a.id} className={`history-card panel ${a.dischargedAt ? '' : 'current'}`}>
            <div className="history-card-header">
              <div>
                <span className={`status-pill ${a.dischargedAt ? 'available' : 'occupied'}`}>
                  {a.dischargedAt ? 'Alta' : 'Ingreso actual'}
                </span>
                <h3>{admissionTitle(a)}</h3>
                <span className="muted-text">
                  Ingreso: {fmt(a.admittedAt)}
                  {a.dischargedAt ? ` · Alta: ${fmt(a.dischargedAt)}` : ''} · Estancia: {stay(a)}
                  {a.bedCode ? ` · Cama ${a.bedCode}` : ''}
                </span>
              </div>
              <button className="button secondary" onClick={() => onOpen(a.id)}>
                Ver registros
              </button>
            </div>

            <div className="history-section">
              <h4>Diagnósticos</h4>
              {!diagnoses.length ? (
                <span className="muted-text">Sin diagnósticos registrados.</span>
              ) : (
                <ul className="history-diagnoses">
                  {diagnoses.map((d) => (
                    <li key={d.id}>
                      <span className={`diag-badge ${d.type}`}>{diagLabel(d.type)}</span>
                      <strong>{d.description}</strong>
                      {d.code && <span className="muted-text"> · {d.code}</span>}
                      {d.isPrimary && <span className="primary-badge">Principal</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {summary && (
              <div className="history-section">
                <h4>Resumen de alta</h4>
                <p className="history-summary">
                  {summary.content.length > 400
                    ? `${summary.content.slice(0, 400).trimEnd()}…`
                    : summary.content}
                </p>
              </div>
            )}

            <div className="history-counts">
              {counts.map(([n, one, many]) => (
                <span key={one} className={n ? '' : 'empty'}>
                  {n} {n === 1 ? one : many}
                </span>
              ))}
              {abnormal > 0 && (
                <span className="abnormal">
                  {abnormal === 1
                    ? '1 resultado fuera de rango'
                    : `${abnormal} resultados fuera de rango`}
                </span>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function diagLabel(type: string) {
  const map: Record<string, string> = {
    working: 'Presuntivo',
    confirmed: 'Confirmado',
    differential: 'Diferencial',
    discharge: 'Alta',
  };
  return map[type] || type;
}

// ─── Pestaña notas ────────────────────────────────────────────────────────────
function NotesTab({
  notes,
  canWrite,
  onAdd,
  onEdit,
}: {
  notes: ClinicalNote[];
  canWrite: boolean;
  onAdd: () => void;
  onEdit: (note: ClinicalNote) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(notes[0]?.id || null);
  return (
    <div>
      {canWrite && (
        <button className="button primary" style={{ marginBottom: 20 }} onClick={onAdd}>
          <Plus size={18} /> Nueva nota clínica
        </button>
      )}
      {!notes.length ? (
        <Empty title="Sin notas registradas">Registra la primera nota clínica del paciente.</Empty>
      ) : (
        <div className="notes-list">
          {notes.map((n) => (
            <div key={n.id} className="note-card panel">
              <div
                className="note-header"
                onClick={() => setExpanded(expanded === n.id ? null : n.id)}
              >
                <div>
                  <span className={`note-type-badge note-${n.type}`}>
                    {NOTE_LABELS[n.type as NoteType]}
                  </span>
                  <span className="muted-text">
                    {' '}
                    · {n.authorName} · {fmt(n.createdAt)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {canWrite && (
                    <button
                      type="button"
                      className="button secondary"
                      style={{ padding: '4px 10px', minHeight: 32, gap: 4 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit(n);
                      }}
                    >
                      <Edit3 size={14} /> Editar
                    </button>
                  )}
                  {expanded === n.id ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </div>
              </div>
              {expanded === n.id && (
                <div className="note-content">
                  <pre>{n.content}</pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Pestaña signos vitales ────────────────────────────────────────────────────
function VitalsTab({
  vitals,
  canWrite,
  onAdd,
  onEdit,
}: {
  vitals: VitalSigns[];
  canWrite: boolean;
  onAdd: () => void;
  onEdit: (vitals: VitalSigns) => void;
}) {
  return (
    <div>
      {canWrite && (
        <button className="button primary" style={{ marginBottom: 20 }} onClick={onAdd}>
          <Plus size={18} /> Registrar signos vitales
        </button>
      )}
      {!vitals.length ? (
        <Empty title="Sin signos vitales registrados">
          Aún no se han tomado signos vitales en este ingreso.
        </Empty>
      ) : (
        <div className="vitals-table-wrap">
          <table className="vitals-table">
            <thead>
              <tr>
                <th>Fecha/hora</th>
                <th>Temp.</th>
                <th>FC</th>
                <th>TA</th>
                <th>FR</th>
                <th>SpO₂</th>
                <th>Peso</th>
                <th>Registrado por</th>
                {canWrite && <th>Acción</th>}
              </tr>
            </thead>
            <tbody>
              {vitals.map((v) => (
                <tr key={v.id}>
                  <td>{fmt(v.recordedAt)}</td>
                  <td>{v.temperature !== null ? `${v.temperature}°C` : '—'}</td>
                  <td>{v.heartRate !== null ? `${v.heartRate}` : '—'}</td>
                  <td>{v.systolicBp !== null ? `${v.systolicBp}/${v.diastolicBp}` : '—'}</td>
                  <td>{v.respiratoryRate !== null ? `${v.respiratoryRate}` : '—'}</td>
                  <td>{v.oxygenSaturation !== null ? `${v.oxygenSaturation}%` : '—'}</td>
                  <td>{v.weight !== null ? `${v.weight} kg` : '—'}</td>
                  <td>{v.recordedByName}</td>
                  {canWrite && (
                    <td>
                      <button
                        type="button"
                        className="button secondary"
                        style={{ padding: '4px 10px', minHeight: 32, gap: 4 }}
                        onClick={() => onEdit(v)}
                      >
                        <Edit3 size={14} /> Editar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Pestaña imágenes ─────────────────────────────────────────────────────────
function ImagesTab({
  patientId,
  canWrite,
  onAdd,
}: {
  patientId: string;
  canWrite: boolean;
  onAdd: () => void;
}) {
  const [attachments, setAttachments] = useState<MediaAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<MediaAttachment | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    api<MediaAttachment[]>(`/media/patient/${patientId}`)
      .then((data) => current && setAttachments(data))
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [patientId, retry]);

  return (
    <div>
      {canWrite && (
        <button className="button primary" style={{ marginBottom: 20 }} onClick={onAdd}>
          <Upload size={18} /> Subir imagen o documento
        </button>
      )}
      {loading ? (
        <div className="loading-line">
          <Spinner /> Cargando archivos…
        </div>
      ) : error ? (
        <ErrorNotice message={error} retry={() => setRetry((v) => v + 1)} />
      ) : !attachments.length ? (
        <Empty title="Sin archivos adjuntos">Sube radiografías, estudios u otros documentos.</Empty>
      ) : (
        <div className="image-gallery">
          {attachments.map((a) => (
            <button
              key={a.id}
              className="image-thumb"
              onClick={() => setSelected(a)}
              aria-label={`Ver ${a.filename}`}
            >
              {a.mimeType.startsWith('image/') ? (
                <img src={a.dataUrl} alt={a.filename} />
              ) : (
                <div className="file-thumb">
                  <FileText size={40} />
                  <span>{a.filename}</span>
                </div>
              )}
              <p>{a.description || a.filename}</p>
            </button>
          ))}
        </div>
      )}
      {selected && <ImageViewer attachment={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

// ─── Pestaña triage ────────────────────────────────────────────────────────────
function TriageTab({
  triage,
  canWrite,
  onAdd,
  onEdit,
}: {
  triage: TriageRecord | null;
  canWrite: boolean;
  onAdd: () => void;
  onEdit: (triage: TriageRecord) => void;
}) {
  if (!triage)
    return (
      <div>
        {canWrite && (
          <button className="button primary" style={{ marginBottom: 20 }} onClick={onAdd}>
            <Plus size={18} /> Registrar triage
          </button>
        )}
        <Empty title="Sin evaluación de triage">Registra la evaluación inicial del paciente.</Empty>
      </div>
    );
  const color = TRIAGE_COLORS[triage.level as TriageLevel];
  return (
    <div>
      {canWrite && (
        <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
          <button className="button secondary" onClick={() => onEdit(triage)}>
            <Edit3 size={16} /> Editar evaluación
          </button>
          <button className="button primary" onClick={onAdd}>
            <Plus size={18} /> Nueva evaluación
          </button>
        </div>
      )}
      <div className="panel triage-detail" style={{ borderLeft: `4px solid ${color}` }}>
        <div className="triage-level-header">
          <span className="triage-badge" style={{ background: color }}>
            Nivel {triage.level} — {TRIAGE_LABELS[triage.level as TriageLevel]}
          </span>
          <span className="muted-text">{fmt(triage.assessedAt)}</span>
        </div>
        <dl className="detail-list">
          <dt>Motivo de consulta</dt>
          <dd>{triage.chiefComplaint}</dd>
          <dt>Discriminador</dt>
          <dd>{triage.discriminator}</dd>
          <dt>Evaluado por</dt>
          <dd>{triage.assessedByName}</dd>
          {triage.consciousness && (
            <>
              <dt>Consciencia</dt>
              <dd>{triage.consciousness}</dd>
            </>
          )}
          {triage.notes && (
            <>
              <dt>Notas</dt>
              <dd>{triage.notes}</dd>
            </>
          )}
        </dl>
        {(triage.temperature ||
          triage.heartRate ||
          triage.systolicBp ||
          triage.oxygenSaturation) && (
          <div className="vitals-grid" style={{ marginTop: 16 }}>
            {triage.temperature && (
              <div className="vital-chip">
                <Thermometer size={16} />
                <strong>{triage.temperature}°C</strong>
                <span>Temp.</span>
              </div>
            )}
            {triage.heartRate && (
              <div className="vital-chip">
                <Heart size={16} />
                <strong>{triage.heartRate} bpm</strong>
                <span>FC</span>
              </div>
            )}
            {triage.systolicBp && (
              <div className="vital-chip">
                <Activity size={16} />
                <strong>{triage.systolicBp}</strong>
                <span>TA sist.</span>
              </div>
            )}
            {triage.oxygenSaturation && (
              <div className="vital-chip">
                <Activity size={16} />
                <strong>{triage.oxygenSaturation}%</strong>
                <span>SpO₂</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Formulario: nota clínica (crear / editar) ───────────────────────────────
function NoteForm({
  admissionId,
  note,
  onClose,
  onSaved,
}: {
  admissionId: string;
  note?: ClinicalNote;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<NoteType>(note?.type || 'evolution');
  const [content, setContent] = useState(note?.content || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!content.trim()) {
      setError('El contenido es obligatorio.');
      return;
    }
    setBusy(true);
    try {
      if (note) {
        await put(`/notes/${note.id}`, { type, content });
      } else {
        await post(`/admissions/${admissionId}/notes`, { type, content }, newKey());
      }
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={note ? 'Editar nota clínica' : 'Nueva nota clínica'}
      description="Documenta la evolución o hallazgos del paciente."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        <label>
          Tipo de nota
          <select value={type} onChange={(e) => setType(e.target.value as NoteType)}>
            {Object.entries(NOTE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Contenido *
          <textarea
            rows={8}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Escribe aquí la nota clínica…"
            required
            className="clinical-textarea"
          />
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>{note ? 'Guardar cambios' : 'Guardar nota'}</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

// ─── Formulario: signos vitales (crear / editar) ──────────────────────────────
function VitalsForm({
  admissionId,
  initial,
  onClose,
  onSaved,
}: {
  admissionId: string;
  initial?: VitalSigns;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    temperature: initial?.temperature != null ? String(initial.temperature) : '',
    heartRate: initial?.heartRate != null ? String(initial.heartRate) : '',
    systolicBp: initial?.systolicBp != null ? String(initial.systolicBp) : '',
    diastolicBp: initial?.diastolicBp != null ? String(initial.diastolicBp) : '',
    respiratoryRate: initial?.respiratoryRate != null ? String(initial.respiratoryRate) : '',
    oxygenSaturation: initial?.oxygenSaturation != null ? String(initial.oxygenSaturation) : '',
    weight: initial?.weight != null ? String(initial.weight) : '',
    height: initial?.height != null ? String(initial.height) : '',
    notes: initial?.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = Object.fromEntries(
        Object.entries(form).map(([k, v]) => [
          k,
          v === '' ? null : isNaN(Number(v)) ? v : Number(v),
        ]),
      );
      if (initial) {
        await put(`/vitals/${initial.id}`, body);
      } else {
        await post(`/admissions/${admissionId}/vitals`, body, newKey());
      }
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  const fields = [
    { key: 'temperature', label: 'Temperatura (°C)', placeholder: '36.5' },
    { key: 'heartRate', label: 'Frec. cardíaca (lpm)', placeholder: '80' },
    { key: 'systolicBp', label: 'TA sistólica (mmHg)', placeholder: '120' },
    { key: 'diastolicBp', label: 'TA diastólica (mmHg)', placeholder: '80' },
    { key: 'respiratoryRate', label: 'Frec. respiratoria (rpm)', placeholder: '18' },
    { key: 'oxygenSaturation', label: 'Saturación O₂ (%)', placeholder: '98' },
    { key: 'weight', label: 'Peso (kg)', placeholder: '70' },
    { key: 'height', label: 'Talla (cm)', placeholder: '170' },
  ];

  return (
    <Modal
      title={initial ? 'Editar signos vitales' : 'Registrar signos vitales'}
      description="Todos los campos son opcionales; registra los disponibles."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        <div className="form-grid">
          {fields.map(({ key, label, placeholder }) => (
            <label key={key}>
              {label}
              <input
                type="number"
                step="any"
                placeholder={placeholder}
                value={(form as any)[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              />
            </label>
          ))}
          <label className="span-full">
            Observaciones
            <input
              placeholder="Observaciones adicionales…"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>
        </div>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>
            {initial ? 'Guardar cambios' : 'Registrar signos'}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

// ─── Formulario: diagnóstico (crear / editar) ─────────────────────────────────
function DiagnosisForm({
  admissionId,
  initial,
  onClose,
  onSaved,
}: {
  admissionId: string;
  initial?: Diagnosis;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    description: initial?.description || '',
    code: initial?.code || '',
    type: initial?.type || 'working',
    isPrimary: initial?.isPrimary || false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.description.trim()) {
      setError('La descripción es obligatoria.');
      return;
    }
    setBusy(true);
    try {
      if (initial) {
        await put(`/diagnoses/${initial.id}`, form);
      } else {
        await post(`/admissions/${admissionId}/diagnoses`, form, newKey());
      }
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={initial ? 'Editar diagnóstico' : 'Agregar diagnóstico'}
      description=""
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="span-full">
            Descripción *
            <input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
            />
          </label>
          <label>
            Código CIE-10 (opcional)
            <input
              placeholder="J06.9"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
            />
          </label>
          <label>
            Tipo
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as any })}
            >
              <option value="working">Presuntivo</option>
              <option value="confirmed">Confirmado</option>
              <option value="differential">Diferencial</option>
              <option value="discharge">Alta</option>
            </select>
          </label>
        </div>
        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={form.isPrimary}
            onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })}
          />
          <span>
            <strong>Diagnóstico principal</strong>
          </span>
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>
            {initial ? 'Guardar cambios' : 'Guardar diagnóstico'}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

// ─── Formulario: triage (crear / editar) ──────────────────────────────────────
function TriageForm({
  patientId,
  admissionId,
  initial,
  onClose,
  onSaved,
}: {
  patientId: string;
  admissionId?: string;
  initial?: TriageRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    level: initial ? String(initial.level) : '3',
    chiefComplaint: initial?.chiefComplaint || '',
    discriminator: initial?.discriminator || '',
    temperature: initial?.temperature != null ? String(initial.temperature) : '',
    heartRate: initial?.heartRate != null ? String(initial.heartRate) : '',
    systolicBp: initial?.systolicBp != null ? String(initial.systolicBp) : '',
    oxygenSaturation: initial?.oxygenSaturation != null ? String(initial.oxygenSaturation) : '',
    consciousness: initial?.consciousness || 'alert',
    notes: initial?.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.chiefComplaint.trim() || !form.discriminator.trim()) {
      setError('El motivo y el discriminador son obligatorios.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        patientId,
        admissionId,
        level: Number(form.level),
        chiefComplaint: form.chiefComplaint,
        discriminator: form.discriminator,
        temperature: form.temperature ? Number(form.temperature) : null,
        heartRate: form.heartRate ? Number(form.heartRate) : null,
        systolicBp: form.systolicBp ? Number(form.systolicBp) : null,
        oxygenSaturation: form.oxygenSaturation ? Number(form.oxygenSaturation) : null,
        consciousness: form.consciousness || null,
        notes: form.notes || null,
      };
      if (initial) {
        await put(`/triage/${initial.id}`, payload);
      } else {
        await post('/triage', payload, newKey());
      }
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={initial ? 'Editar evaluación de triage' : 'Evaluación de triage'}
      description="Escala de Manchester simplificada."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        <label>
          Nivel de triage (Manchester)
          <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
            {[1, 2, 3, 4, 5].map((l) => (
              <option key={l} value={l}>
                {l} — {TRIAGE_LABELS[l as TriageLevel]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Motivo de consulta *
          <input
            value={form.chiefComplaint}
            onChange={(e) => setForm({ ...form, chiefComplaint: e.target.value })}
            required
          />
        </label>
        <label>
          Discriminador *
          <input
            placeholder="p.ej. Dolor torácico, Disnea, Fiebre…"
            value={form.discriminator}
            onChange={(e) => setForm({ ...form, discriminator: e.target.value })}
            required
          />
        </label>
        <div className="form-grid">
          <label>
            <Thermometer size={14} /> Temperatura
            <input
              type="number"
              step="0.1"
              placeholder="37.0"
              value={form.temperature}
              onChange={(e) => setForm({ ...form, temperature: e.target.value })}
            />
          </label>
          <label>
            <Heart size={14} /> FC (lpm)
            <input
              type="number"
              placeholder="80"
              value={form.heartRate}
              onChange={(e) => setForm({ ...form, heartRate: e.target.value })}
            />
          </label>
          <label>
            <Activity size={14} /> TA sistólica
            <input
              type="number"
              placeholder="120"
              value={form.systolicBp}
              onChange={(e) => setForm({ ...form, systolicBp: e.target.value })}
            />
          </label>
          <label>
            <Activity size={14} /> SpO₂ (%)
            <input
              type="number"
              placeholder="98"
              value={form.oxygenSaturation}
              onChange={(e) => setForm({ ...form, oxygenSaturation: e.target.value })}
            />
          </label>
        </div>
        <label>
          Estado de consciencia
          <select
            value={form.consciousness}
            onChange={(e) => setForm({ ...form, consciousness: e.target.value as any })}
          >
            <option value="alert">Alerta</option>
            <option value="voice">Responde a la voz</option>
            <option value="pain">Responde al dolor</option>
            <option value="unresponsive">No responde</option>
          </select>
        </label>
        <label>
          Notas adicionales
          <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>
            {initial ? 'Guardar cambios' : 'Registrar triage'}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

// ─── Panel Triage Queue (para vista de urgencias) ─────────────────────────────
export function TriageQueue({
  canWrite,
  onOpenRecord,
}: {
  canWrite: boolean;
  onOpenRecord?: (patientId: string, patientName: string) => void;
}) {
  const [queue, setQueue] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<any | null>(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    api<any[]>('/triage')
      .then((data) => current && setQueue(data))
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [rev]);

  if (loading)
    return (
      <div className="loading-line">
        <Spinner /> Cargando cola de triage…
      </div>
    );
  if (error) return <ErrorNotice message={error} retry={() => setRev((v) => v + 1)} />;
  if (!queue.length)
    return <Empty title="Cola vacía">No hay pacientes en espera de atención en urgencias.</Empty>;

  return (
    <div className="triage-queue">
      {queue.map((t) => {
        const color = TRIAGE_COLORS[t.level as TriageLevel];
        return (
          <div key={t.id} className="triage-queue-row" style={{ borderLeftColor: color }}>
            <span className="triage-badge" style={{ background: color }}>
              N{t.level}
            </span>
            <div style={{ flex: 1 }}>
              <strong>
                {t.givenName} {t.familyName}
              </strong>
              <span className="muted-text"> · Exp. {record(t.recordNumber)}</span>
              <p style={{ margin: '4px 0 0', color: 'var(--text-muted)' }}>{t.chiefComplaint}</p>
            </div>
            <span className="muted-text" style={{ fontSize: '0.85rem' }}>
              {fmt(t.assessedAt)}
            </span>
            {canWrite && (
              <button
                className="button secondary"
                style={{ padding: '6px 12px', minHeight: 36, gap: 6 }}
                onClick={() => setEditing(t)}
              >
                <Edit3 size={15} />
                Editar
              </button>
            )}
            {onOpenRecord && (
              <button
                className="button secondary"
                style={{ padding: '6px 14px', minHeight: 36, gap: 6 }}
                onClick={() => onOpenRecord(t.patientId, `${t.givenName} ${t.familyName}`)}
              >
                <Stethoscope size={16} />
                Expediente
              </button>
            )}
          </div>
        );
      })}
      {editing && (
        <TriageForm
          patientId={editing.patientId}
          admissionId={editing.admissionId}
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setRev((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

// ─── Directorio de Casos y Expedientes Clínicos ────────────────────────────────
export function ClinicalDirectory({
  onOpenRecord,
}: {
  onOpenRecord: (patientId: string, patientName: string) => void;
}) {
  const [patients, setPatients] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      api<any[]>(`/patients?search=${encodeURIComponent(search)}`, { signal: controller.signal })
        .then((data) => {
          setPatients(data);
          setError('');
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search]);

  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h2>Directorio de casos clínicos y expedientes</h2>
          <p>
            Consulta el historial médico completo, notas de evolución, signos vitales y estudios
            radiológicos de los pacientes.
          </p>
        </div>
      </div>
      <label className="search-box">
        <Search size={20} aria-hidden="true" />
        <input
          aria-label="Buscar paciente por nombre o expediente"
          placeholder="Buscar por nombre de paciente o número de expediente…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {loading ? (
        <div className="loading-line" role="status">
          <Spinner />
          Cargando expedientes clínicos…
        </div>
      ) : error ? (
        <ErrorNotice message={error} />
      ) : !patients.length ? (
        <Empty title={search ? 'No encontramos coincidencias' : 'Sin pacientes registrados'}>
          {search
            ? 'Prueba con otro término de búsqueda.'
            : 'No hay pacientes registrados en el hospital.'}
        </Empty>
      ) : (
        <div className="patient-list">
          {patients.map((p) => (
            <div className="patient-row" key={p.id}>
              <span className="avatar" aria-hidden="true">
                {p.givenName[0]}
                {p.familyName[0] || ''}
              </span>
              <div>
                <strong>
                  {p.givenName} {p.familyName}
                </strong>
                <span>
                  Exp. {record(p.recordNumber)} ·{' '}
                  {p.birthDate
                    ? `Nacimiento: ${p.birthDate.split('-').reverse().join('/')}`
                    : 'Nacimiento sin registrar'}
                </span>
              </div>
              <button
                className="button primary"
                style={{ marginLeft: 'auto', gap: 6 }}
                onClick={() => onOpenRecord(p.id, `${p.givenName} ${p.familyName}`)}
              >
                <Stethoscope size={18} />
                Ver expediente clínico
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
