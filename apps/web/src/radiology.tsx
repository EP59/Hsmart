import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  FileText,
  FlaskConical,
  Plus,
  ScanLine,
  Upload,
} from 'lucide-react';
import type {
  LabPriority,
  MediaAttachment,
  RadiologyModality,
  RadiologyOrder,
} from '@hsmart/contracts';
import { LAB_PRIORITY_LABELS, MODALITY_LABELS } from '@hsmart/contracts';
import { api, describeError, newKey, post, put } from './api';
import { Empty, ErrorNotice, Modal, Spinner, SubmitButton } from './components';
import { LabModule, usePatientTargetOptions } from './labpharmacy';
import { ImageUpload, ImageViewer } from './media';

const record = (n: number) => String(n).padStart(6, '0');
const fmt = (d: string) =>
  new Date(d).toLocaleString('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const STATUS_LABELS: Record<RadiologyOrder['status'], string> = {
  pending: 'Pendiente',
  in_progress: 'En proceso',
  completed: 'Informado',
  cancelled: 'Cancelado',
};

// ─── Apartado de diagnóstico: laboratorio + radiología ────────────────────────
export function DiagnosticsSection({
  canOrder,
  canResult,
  only,
}: {
  canOrder: boolean;
  canResult: boolean;
  only?: 'radiology';
}) {
  const [tab, setTab] = useState<'lab' | 'radiology'>('lab');
  if (only) return <RadiologyModule canOrder={canOrder} canReport={canResult} />;
  return (
    <>
      <div className="clinical-tabs section-tabs" role="tablist" aria-label="Área de diagnóstico">
        {(
          [
            { id: 'lab', label: 'Laboratorio clínico', Icon: FlaskConical },
            { id: 'radiology', label: 'Radiología e imagen', Icon: ScanLine },
          ] as const
        ).map(({ id, label, Icon }) => (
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
      {tab === 'lab' ? (
        <LabModule canOrder={canOrder} canResult={canResult} />
      ) : (
        <RadiologyModule canOrder={canOrder} canReport={canResult} />
      )}
    </>
  );
}

// ─── Lista de trabajo de radiología ───────────────────────────────────────────
export function RadiologyModule({
  canOrder,
  canReport,
}: {
  canOrder: boolean;
  canReport: boolean;
}) {
  const [orders, setOrders] = useState<RadiologyOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [rev, setRev] = useState(0);
  const refresh = () => setRev((v) => v + 1);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    api<RadiologyOrder[]>(
      `/radiology/orders${statusFilter !== 'all' ? `?status=${statusFilter}` : ''}`,
    )
      .then((data) => current && setOrders(data))
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [statusFilter, rev]);

  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h2>Radiología e imagen</h2>
          <p>Solicitudes de estudios, imágenes e interpretación radiológica.</p>
        </div>
        {canOrder && (
          <button className="button primary" onClick={() => setCreating(true)}>
            <Plus size={18} /> Solicitar estudio
          </button>
        )}
      </div>

      <div
        className="filter-tabs"
        role="group"
        aria-label="Filtrar por estado"
        style={{ marginBottom: 20 }}
      >
        {[
          { id: 'all', label: 'Todos' },
          { id: 'pending', label: 'Pendientes' },
          { id: 'completed', label: 'Informados' },
        ].map((f) => (
          <button
            key={f.id}
            aria-pressed={statusFilter === f.id}
            className={statusFilter === f.id ? 'selected' : ''}
            onClick={() => setStatusFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="loading-line">
          <Spinner /> Cargando estudios…
        </div>
      ) : error ? (
        <ErrorNotice message={error} retry={refresh} />
      ) : !orders.length ? (
        <Empty title="Sin estudios radiológicos">
          {canOrder ? 'Solicita el primer estudio de imagen.' : 'No hay estudios en este estado.'}
        </Empty>
      ) : (
        <div className="lab-list">
          {orders.map((order) => (
            <RadiologyStudyCard
              key={order.id}
              order={order}
              canReport={canReport}
              showPatient
              onChanged={refresh}
            />
          ))}
        </div>
      )}

      {creating && (
        <NewRadiologyOrderForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            refresh();
          }}
        />
      )}
    </section>
  );
}

// ─── Estudios dentro del expediente clínico ───────────────────────────────────
export function RadiologyHistory({
  studies,
  canReport,
  onChanged,
}: {
  studies: RadiologyOrder[];
  canReport: boolean;
  onChanged: () => void;
}) {
  if (!studies.length)
    return (
      <Empty title="Sin estudios de imagen">
        Los estudios se solicitan desde Laboratorio y radiología.
      </Empty>
    );
  return (
    <div className="lab-list">
      {studies.map((order) => (
        <RadiologyStudyCard
          key={order.id}
          order={order}
          canReport={canReport}
          onChanged={onChanged}
        />
      ))}
    </div>
  );
}

// ─── Tarjeta de estudio ───────────────────────────────────────────────────────
function RadiologyStudyCard({
  order,
  canReport,
  showPatient = false,
  onChanged,
}: {
  order: RadiologyOrder;
  canReport: boolean;
  showPatient?: boolean;
  onChanged: () => void;
}) {
  const [expanded, setExpanded] = useState(order.status !== 'completed' || !showPatient);
  const [reporting, setReporting] = useState(false);
  const done = order.status === 'completed';

  return (
    <div className="lab-order-card panel">
      <div
        className="lab-order-header"
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded(!expanded);
          }
        }}
      >
        <div className="lab-order-info">
          <span className={`status-pill ${done ? 'available' : 'cleaning'}`}>
            {done ? <CheckCircle2 size={16} /> : <Clock3 size={16} />} {STATUS_LABELS[order.status]}
          </span>
          {order.priority !== 'routine' && (
            <span className={`status-pill ${order.priority === 'stat' ? 'critical' : 'cleaning'}`}>
              {LAB_PRIORITY_LABELS[order.priority as LabPriority]}
            </span>
          )}
          <strong>
            {MODALITY_LABELS[order.modality as RadiologyModality]} · {order.study}
          </strong>
          {showPatient && (
            <span className="muted-text">
              {order.patientName} · Exp. {record(order.recordNumber)}
            </span>
          )}
        </div>
        <div className="lab-order-meta">
          <span className="muted-text">
            {fmt(order.orderedAt)} · {order.orderedByName}
          </span>
          {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </div>
      </div>

      {expanded && (
        <div className="lab-items">
          <dl className="detail-list">
            {order.bodyRegion && (
              <>
                <dt>Región</dt>
                <dd>{order.bodyRegion}</dd>
              </>
            )}
            <dt>Contraste</dt>
            <dd>{order.contrast ? 'Con medio de contraste' : 'Simple (sin contraste)'}</dd>
            {order.clinicalIndication && (
              <>
                <dt>Indicación clínica</dt>
                <dd>{order.clinicalIndication}</dd>
              </>
            )}
          </dl>

          {done ? (
            <div className="radiology-report">
              <div className="radiology-report-head">
                <strong>
                  <FileText size={16} /> Informe radiológico
                </strong>
                <span className="muted-text">
                  {order.reportedByName} · {order.reportedAt && fmt(order.reportedAt)}
                </span>
              </div>
              <h4>Hallazgos</h4>
              <p>{order.findings}</p>
              <h4>Impresión diagnóstica</h4>
              <p className="radiology-impression">{order.impression}</p>
            </div>
          ) : (
            <p className="muted-text">Pendiente de interpretación radiológica.</p>
          )}

          <StudyImages
            studyId={order.id}
            count={order.imageCount}
            canUpload={canReport}
            onUploaded={onChanged}
          />

          {canReport && (
            <div>
              <button className="button secondary" onClick={() => setReporting(true)}>
                <FileText size={16} /> {done ? 'Corregir informe' : 'Registrar informe'}
              </button>
            </div>
          )}
        </div>
      )}

      {reporting && (
        <ReportForm
          order={order}
          onClose={() => setReporting(false)}
          onSaved={() => {
            setReporting(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

// ─── Imágenes del estudio ─────────────────────────────────────────────────────
function StudyImages({
  studyId,
  count,
  canUpload,
  onUploaded,
}: {
  studyId: string;
  count: number;
  canUpload: boolean;
  onUploaded: () => void;
}) {
  const [images, setImages] = useState<MediaAttachment[]>([]);
  const [loading, setLoading] = useState(count > 0);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<MediaAttachment | null>(null);
  const [uploading, setUploading] = useState(false);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (count === 0 && rev === 0) return;
    let current = true;
    setLoading(true);
    setError('');
    api<MediaAttachment[]>(`/media/radiology_study/${studyId}`)
      .then((data) => current && setImages(data))
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [studyId, count, rev]);

  return (
    <div>
      <h4 className="radiology-subtitle">Imágenes del estudio</h4>
      {loading ? (
        <div className="loading-line">
          <Spinner /> Cargando imágenes…
        </div>
      ) : error ? (
        <ErrorNotice message={error} retry={() => setRev((v) => v + 1)} />
      ) : !images.length ? (
        <p className="muted-text">Aún no se han cargado imágenes.</p>
      ) : (
        <div className="image-gallery">
          {images.map((a) => (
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
      {canUpload && (
        <button
          className="button secondary"
          style={{ marginTop: 10 }}
          onClick={() => setUploading(true)}
        >
          <Upload size={16} /> Subir imágenes
        </button>
      )}
      {selected && <ImageViewer attachment={selected} onClose={() => setSelected(null)} />}
      {uploading && (
        <ImageUpload
          entityType="radiology_study"
          entityId={studyId}
          onClose={() => setUploading(false)}
          onSaved={() => {
            setUploading(false);
            setRev((v) => v + 1);
            onUploaded();
          }}
        />
      )}
    </div>
  );
}

// ─── Formulario: solicitud de estudio ─────────────────────────────────────────
export function NewRadiologyOrderForm({
  initialId = '',
  onClose,
  onSaved,
}: {
  initialId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { admissions, otherPatients, loading } = usePatientTargetOptions();
  const [form, setForm] = useState({
    admissionId: '',
    modality: 'xray' as RadiologyModality,
    study: '',
    bodyRegion: '',
    priority: 'routine',
    clinicalIndication: '',
    contrast: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialId);

  useEffect(() => {
    if (form.admissionId) return;
    const first = admissions[0]?.id || otherPatients[0]?.id;
    if (first) setForm((f) => ({ ...f, admissionId: first }));
  }, [admissions, otherPatients, form.admissionId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.admissionId) {
      setError('Selecciona un paciente o ingreso activo.');
      return;
    }
    if (!form.study.trim()) {
      setError('Indica el estudio solicitado.');
      return;
    }
    setBusy(true);
    try {
      await post('/radiology/orders', form, newKey());
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Solicitar estudio de imagen"
      description="El estudio quedará en la lista de trabajo de radiología."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        {!initialId && (
          <label>
            Paciente / Ingreso *
            {loading ? (
              <div className="loading-line">
                <Spinner /> Cargando pacientes…
              </div>
            ) : admissions.length || otherPatients.length ? (
              <select
                value={form.admissionId}
                onChange={(e) => setForm({ ...form, admissionId: e.target.value })}
                required
              >
                {admissions.length > 0 && (
                  <optgroup label="Ingresos activos">
                    {admissions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.patientName} · Exp. {record(a.recordNumber)} ({a.service})
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherPatients.length > 0 && (
                  <optgroup label="Otros pacientes registrados">
                    {otherPatients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.givenName} {p.familyName} · Exp. {record(p.recordNumber)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            ) : (
              <p className="muted-text">No hay pacientes registrados.</p>
            )}
          </label>
        )}
        <div className="form-grid">
          <label>
            Modalidad *
            <select
              value={form.modality}
              onChange={(e) => setForm({ ...form, modality: e.target.value as RadiologyModality })}
            >
              {Object.entries(MODALITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Prioridad
            <select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
            >
              <option value="routine">Rutina</option>
              <option value="urgent">Urgente</option>
              <option value="stat">STAT (inmediato)</option>
            </select>
          </label>
          <label>
            Estudio *
            <input
              placeholder="Tórax PA, cráneo simple…"
              value={form.study}
              maxLength={200}
              onChange={(e) => setForm({ ...form, study: e.target.value })}
              required
            />
          </label>
          <label>
            Región anatómica
            <input
              placeholder="Tórax, abdomen, rodilla derecha…"
              value={form.bodyRegion}
              maxLength={100}
              onChange={(e) => setForm({ ...form, bodyRegion: e.target.value })}
            />
          </label>
          <label className="span-full">
            Indicación clínica
            <textarea
              rows={3}
              className="clinical-textarea"
              placeholder="Motivo del estudio y sospecha diagnóstica…"
              value={form.clinicalIndication}
              onChange={(e) => setForm({ ...form, clinicalIndication: e.target.value })}
            />
          </label>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={form.contrast}
            onChange={(e) => setForm({ ...form, contrast: e.target.checked })}
          />
          <span>
            <strong>Con medio de contraste</strong>
            <span>Verifica alergias y función renal antes de programarlo.</span>
          </span>
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Solicitar estudio</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

// ─── Formulario: informe radiológico ──────────────────────────────────────────
function ReportForm({
  order,
  onClose,
  onSaved,
}: {
  order: RadiologyOrder;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [findings, setFindings] = useState(order.findings || '');
  const [impression, setImpression] = useState(order.impression || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!findings.trim() || !impression.trim()) {
      setError('Los hallazgos y la impresión diagnóstica son obligatorios.');
      return;
    }
    setBusy(true);
    try {
      await put(`/radiology/orders/${order.id}/report`, { findings, impression });
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Informe · ${order.study}`}
      description={`${order.patientName} · Exp. ${record(order.recordNumber)}. Al guardar, el estudio queda informado.`}
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        <label>
          Hallazgos *
          <textarea
            rows={7}
            className="clinical-textarea"
            placeholder="Describe los hallazgos radiológicos…"
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
            required
          />
        </label>
        <label>
          Impresión diagnóstica *
          <textarea
            rows={3}
            className="clinical-textarea"
            placeholder="Conclusión del estudio…"
            value={impression}
            onChange={(e) => setImpression(e.target.value)}
            required
          />
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Guardar informe</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
