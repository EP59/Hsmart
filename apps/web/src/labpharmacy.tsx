import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Edit3,
  FlaskConical,
  Plus,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Admission,
  LabOrder,
  LabOrderItem,
  LabPriority,
  Medication,
  Patient,
  Prescription,
  PrescriptionStatus,
  Snapshot,
} from '@hsmart/contracts';
import { LAB_PRIORITY_LABELS, PRESCRIPTION_STATUS_LABELS } from '@hsmart/contracts';
import { api, describeError, newKey, post, put, RequestError } from './api';
import { Inventory } from './management';
import { Loading, Tabs, useLoad } from './ui';
import { Empty, ErrorNotice, Modal, Spinner, SubmitButton } from './components';

const record = (n: number) => String(n).padStart(6, '0');
const fmt = (d: string) =>
  new Date(d).toLocaleString('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function usePatientTargetOptions() {
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api<Snapshot>('/snapshot')
        .then((s) => s.admissions || [])
        .catch(() => [] as Admission[]),
      api<Patient[]>('/patients').catch(() => [] as Patient[]),
    ])
      .then(([adms, pts]) => {
        setAdmissions(adms);
        setPatients(pts);
      })
      .finally(() => setLoading(false));
  }, []);

  const admittedPatientIds = new Set(admissions.map((a) => a.patientId));
  const otherPatients = patients.filter((p) => !admittedPatientIds.has(p.id));

  return { admissions, otherPatients, loading };
}

// ─── Módulo de Laboratorio ────────────────────────────────────────────────────
export function LabModule({ canOrder, canResult }: { canOrder: boolean; canResult: boolean }) {
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dialog, setDialog] = useState<
    { kind: 'new' } | { kind: 'result'; item: LabOrderItem; orderId: string } | null
  >(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    api<LabOrder[]>(`/lab/orders${statusFilter !== 'all' ? `?status=${statusFilter}` : ''}`)
      .then((data) => current && setOrders(data))
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    // Ignore a slower response from a previous filter.
    return () => {
      current = false;
    };
  }, [statusFilter, rev]);

  const refresh = () => setRev((v) => v + 1);

  const statusFilters = [
    { id: 'all', label: 'Todas' },
    { id: 'pending', label: 'Pendientes' },
    { id: 'in_progress', label: 'En proceso' },
    { id: 'completed', label: 'Completadas' },
  ];

  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h2>Laboratorio</h2>
          <p>Órdenes de estudios y resultados.</p>
        </div>
        {canOrder && (
          <button className="button primary" onClick={() => setDialog({ kind: 'new' })}>
            <Plus size={18} /> Nueva orden
          </button>
        )}
      </div>

      <div
        className="filter-tabs"
        role="group"
        aria-label="Filtrar por estado"
        style={{ marginBottom: 20 }}
      >
        {statusFilters.map((f) => (
          <button
            key={f.id}
            className={statusFilter === f.id ? 'selected' : ''}
            onClick={() => setStatusFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="loading-line">
          <Spinner /> Cargando órdenes…
        </div>
      ) : error ? (
        <ErrorNotice message={error} retry={refresh} />
      ) : !orders.length ? (
        <Empty title="Sin órdenes de laboratorio">
          {canOrder ? 'Crea la primera orden de laboratorio.' : 'No hay órdenes en este estado.'}
        </Empty>
      ) : (
        <div className="lab-list">
          {orders.map((order) => (
            <LabOrderCard
              key={order.id}
              order={order}
              canResult={canResult}
              onResult={(item) => setDialog({ kind: 'result', item, orderId: order.id })}
            />
          ))}
        </div>
      )}

      {dialog?.kind === 'new' && (
        <NewLabOrderForm
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'result' && (
        <ResultForm
          item={dialog.item}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

/** Read-only list of a patient's lab orders and results, shown in the clinical record. */
export function LabHistory({ orders }: { orders: LabOrder[] }) {
  if (!orders.length)
    return (
      <Empty title="Sin estudios de laboratorio">
        Las órdenes se solicitan desde Laboratorio y radiología.
      </Empty>
    );
  const abnormal = orders.reduce((n, o) => n + o.items.filter((i) => i.isAbnormal).length, 0);
  return (
    <div className="lab-list">
      {abnormal > 0 && (
        <div className="lab-abnormal-note">
          <AlertCircle size={17} />
          {abnormal === 1 ? '1 resultado fuera de rango' : `${abnormal} resultados fuera de rango`}
        </div>
      )}
      {orders.map((order) => (
        <LabOrderCard key={order.id} order={order} showPatient={false} />
      ))}
    </div>
  );
}

function LabOrderCard({
  order,
  canResult = false,
  onResult,
  showPatient = true,
}: {
  order: LabOrder;
  canResult?: boolean;
  onResult?: (item: LabOrderItem) => void;
  showPatient?: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
  const statusIcon = {
    pending: <Clock3 size={16} />,
    in_progress: <FlaskConical size={16} />,
    completed: <CheckCircle2 size={16} />,
    cancelled: <XCircle size={16} />,
  }[order.status];

  const priorityClass = {
    stat: 'red',
    urgent: 'amber',
    routine: 'blue',
  }[order.priority];

  return (
    <div className="lab-order-card panel">
      <div className="lab-order-header" onClick={() => setExpanded(!expanded)}>
        <div className="lab-order-info">
          <span
            className={`status-pill ${order.status === 'completed' ? 'available' : order.status === 'pending' ? 'cleaning' : 'occupied'}`}
          >
            {statusIcon}{' '}
            {order.status === 'completed'
              ? 'Completada'
              : order.status === 'pending'
                ? 'Pendiente'
                : order.status === 'in_progress'
                  ? 'En proceso'
                  : 'Cancelada'}
          </span>
          <span className={`status-pill ${priorityClass}`}>
            {LAB_PRIORITY_LABELS[order.priority as LabPriority]}
          </span>
          {showPatient ? (
            <>
              <strong>{order.patientName}</strong>
              <span className="muted-text">Exp. {record(order.recordNumber)}</span>
            </>
          ) : (
            <strong>
              {order.items.length === 1
                ? order.items[0].testName
                : `${order.items.length} estudios`}
            </strong>
          )}
        </div>
        <div className="lab-order-meta">
          <span className="muted-text">{fmt(order.orderedAt)}</span>
          <span className="muted-text">· {order.orderedByName}</span>
        </div>
      </div>

      {expanded && (
        <div className="lab-items">
          {order.items.map((item) => (
            <div key={item.id} className={`lab-item ${item.isAbnormal ? 'abnormal' : ''}`}>
              <div className="lab-item-name">
                <strong>{item.testName}</strong>
                {item.testCode && <span className="muted-text"> · {item.testCode}</span>}
                {item.sampleType && <span className="muted-text"> · {item.sampleType}</span>}
              </div>
              <div
                className="lab-item-result"
                style={{ display: 'flex', alignItems: 'center', gap: 10 }}
              >
                {item.resultValue ? (
                  <>
                    <span className={item.isAbnormal ? 'abnormal-value' : ''}>
                      {item.isAbnormal && <AlertCircle size={14} />}
                      {item.resultValue} {item.resultUnit}
                    </span>
                    {item.referenceRange && (
                      <span className="muted-text">Ref: {item.referenceRange}</span>
                    )}
                    {canResult && (
                      <button
                        className="button secondary"
                        style={{ padding: '4px 10px', minHeight: 32, gap: 4 }}
                        onClick={() => onResult?.(item)}
                      >
                        <Edit3 size={14} /> Editar
                      </button>
                    )}
                  </>
                ) : canResult ? (
                  <button
                    className="button secondary"
                    style={{ padding: '6px 12px', minHeight: 36 }}
                    onClick={() => onResult?.(item)}
                  >
                    Cargar resultado
                  </button>
                ) : (
                  <span className="muted-text">Pendiente</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NewLabOrderForm({
  initialId = '',
  onClose,
  onSaved,
}: {
  initialId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { admissions, otherPatients, loading } = usePatientTargetOptions();
  const [admissionId, setAdmissionId] = useState(initialId);
  const [priority, setPriority] = useState('routine');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([{ testName: '', testCode: '', sampleType: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!admissionId) {
      if (admissions.length > 0) setAdmissionId(admissions[0].id);
      else if (otherPatients.length > 0) setAdmissionId(otherPatients[0].id);
    }
  }, [admissions, otherPatients, admissionId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!admissionId.trim()) {
      setError('Selecciona un paciente o ingreso activo.');
      return;
    }
    if (items.every((i) => !i.testName.trim())) {
      setError('Agrega al menos un estudio.');
      return;
    }
    setBusy(true);
    try {
      await post(
        '/lab/orders',
        {
          admissionId,
          priority,
          notes: notes || null,
          items: items.filter((i) => i.testName.trim()),
        },
        newKey(),
      );
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Nueva orden de laboratorio"
      description="Especifica el paciente y los estudios requeridos."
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
            ) : admissions.length > 0 || otherPatients.length > 0 ? (
              <select value={admissionId} onChange={(e) => setAdmissionId(e.target.value)} required>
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
              <input
                placeholder="UUID del ingreso o paciente"
                value={admissionId}
                onChange={(e) => setAdmissionId(e.target.value)}
                required
              />
            )}
          </label>
        )}
        <label>
          Prioridad
          <select value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="routine">Rutina</option>
            <option value="urgent">Urgente</option>
            <option value="stat">STAT (inmediato)</option>
          </select>
        </label>
        <div className="lab-items-form">
          <strong>Estudios</strong>
          {items.map((item, idx) => (
            <div key={idx} className="form-grid lab-item-row">
              <label className="span-full">
                Nombre del estudio *
                <input
                  placeholder="Biometría hemática, glucosa…"
                  value={item.testName}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], testName: e.target.value };
                    setItems(next);
                  }}
                />
              </label>
              <label>
                Código (opcional)
                <input
                  placeholder="BH, QS"
                  value={item.testCode}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], testCode: e.target.value };
                    setItems(next);
                  }}
                />
              </label>
              <label>
                Tipo de muestra
                <input
                  placeholder="Sangre, orina…"
                  value={item.sampleType}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], sampleType: e.target.value };
                    setItems(next);
                  }}
                />
              </label>
              {items.length > 1 && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setItems(items.filter((_, i) => i !== idx))}
                  aria-label="Eliminar estudio"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="button secondary"
            onClick={() => setItems([...items, { testName: '', testCode: '', sampleType: '' }])}
          >
            <Plus size={16} /> Agregar estudio
          </button>
        </div>
        <label style={{ marginTop: 16 }}>
          Notas
          <input
            placeholder="Indicaciones adicionales…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Crear orden</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

function ResultForm({
  item,
  onClose,
  onSaved,
}: {
  item: LabOrderItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    resultValue: item.resultValue || '',
    resultUnit: item.resultUnit || '',
    referenceRange: item.referenceRange || '',
    isAbnormal: item.isAbnormal || false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.resultValue.trim()) {
      setError('El resultado es obligatorio.');
      return;
    }
    setBusy(true);
    try {
      await put(`/lab/items/${item.id}/result`, form);
      onSaved();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Resultado: ${item.testName}`} description="" onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="span-full">
            Valor del resultado *
            <input
              value={form.resultValue}
              onChange={(e) => setForm({ ...form, resultValue: e.target.value })}
              required
            />
          </label>
          <label>
            Unidad
            <input
              placeholder="mg/dL, %, /µL…"
              value={form.resultUnit}
              onChange={(e) => setForm({ ...form, resultUnit: e.target.value })}
            />
          </label>
          <label>
            Rango de referencia
            <input
              placeholder="70-100 mg/dL"
              value={form.referenceRange}
              onChange={(e) => setForm({ ...form, referenceRange: e.target.value })}
            />
          </label>
        </div>
        <label className="check-row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            checked={form.isAbnormal}
            onChange={(e) => setForm({ ...form, isAbnormal: e.target.checked })}
          />
          <span>
            <strong>Resultado anormal</strong>
          </span>
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Guardar resultado</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

/** Pharmacy opens on the work to do; inventory is one tap away. */
export function PharmacySection(props: { canPrescribe: boolean; canDispense: boolean }) {
  const [tab, setTab] = useState<'rx' | 'stock'>('rx');
  return (
    <>
      <Tabs
        label="Farmacia"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'rx', label: 'Recetas' },
          { id: 'stock', label: 'Inventario' },
        ]}
      />
      {tab === 'rx' ? <PharmacyModule {...props} /> : <Inventory canEdit={props.canDispense} />}
    </>
  );
}
/** Asks for the clinical justification after the server reports an allergy conflict. */
function OverrideField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="override-field">
      Justificación clínica para continuar pese a la alergia
      <input value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
const isAllergy = (e: unknown) => (e as RequestError).details?.code === 'ALLERGY';

// ─── Módulo de Farmacia ────────────────────────────────────────────────────────
export function PharmacyModule({
  canPrescribe,
  canDispense,
}: {
  canPrescribe: boolean;
  canDispense: boolean;
}) {
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [dialog, setDialog] = useState<
    { kind: 'new' } | { kind: 'dispense'; rx: Prescription } | null
  >(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    api<Prescription[]>(
      `/pharmacy/prescriptions${statusFilter !== 'all' ? `?status=${statusFilter}` : ''}`,
    )
      .then((data) => current && setPrescriptions(data))
      .catch((e) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    // Ignore a slower response from a previous filter.
    return () => {
      current = false;
    };
  }, [statusFilter, rev]);

  const refresh = () => setRev((v) => v + 1);

  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h2>Farmacia</h2>
          <p>Prescripciones y dispensación de medicamentos.</p>
        </div>
        {canPrescribe && (
          <button className="button primary" onClick={() => setDialog({ kind: 'new' })}>
            <Plus size={18} /> Nueva prescripción
          </button>
        )}
      </div>

      <div className="filter-tabs" role="group" style={{ marginBottom: 20 }}>
        {(['active', 'dispensed', 'all'] as const).map((s) => (
          <button
            key={s}
            className={statusFilter === s ? 'selected' : ''}
            onClick={() => setStatusFilter(s)}
          >
            {s === 'all' ? 'Todas' : s === 'active' ? 'Activas' : 'Dispensadas'}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="loading-line">
          <Spinner /> Cargando prescripciones…
        </div>
      ) : error ? (
        <ErrorNotice message={error} retry={refresh} />
      ) : !prescriptions.length ? (
        <Empty title="Sin prescripciones">
          {canPrescribe ? 'Crea la primera prescripción.' : 'No hay prescripciones en este estado.'}
        </Empty>
      ) : (
        <div className="rx-list">
          {prescriptions.map((rx) => (
            <PrescriptionCard
              key={rx.id}
              rx={rx}
              canDispense={canDispense && rx.status === 'active'}
              onDispense={() => setDialog({ kind: 'dispense', rx })}
            />
          ))}
        </div>
      )}

      {dialog?.kind === 'new' && (
        <NewPrescriptionForm
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'dispense' && (
        <DispenseConfirm
          rx={dialog.rx}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

function PrescriptionCard({
  rx,
  canDispense,
  onDispense,
}: {
  rx: Prescription;
  canDispense: boolean;
  onDispense: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const statusColor =
    { active: 'blue', dispensed: 'available', cancelled: 'cleaning', suspended: 'cleaning' }[
      rx.status
    ] || 'blue';

  return (
    <div className="rx-card panel">
      <div className="rx-header" onClick={() => setExpanded(!expanded)}>
        <div className="rx-info">
          <span className={`status-pill ${statusColor}`}>
            {PRESCRIPTION_STATUS_LABELS[rx.status as PrescriptionStatus]}
          </span>
          <strong>{rx.patientName}</strong>
          <span className="muted-text">Exp. {record(rx.recordNumber)}</span>
        </div>
        <div className="rx-meta">
          <span className="muted-text">
            {fmt(rx.prescribedAt)} · {rx.prescribedByName}
          </span>
          {canDispense && (
            <button
              className="button primary"
              style={{ padding: '6px 14px', minHeight: 36 }}
              onClick={(e) => {
                e.stopPropagation();
                onDispense();
              }}
            >
              Dispensar
            </button>
          )}
        </div>
      </div>
      {expanded && (
        <div className="rx-items">
          {rx.items.map((item) => (
            <div key={item.id} className="rx-item">
              <strong>{item.drugName}</strong>
              {item.concentration && <span className="muted-text"> {item.concentration}</span>}
              <div className="rx-dose">
                <span>{item.dose}</span>
                <span>{item.route}</span>
                <span>{item.frequency}</span>
                {item.durationDays && <span>{item.durationDays} días</span>}
              </div>
              {item.instructions && <p className="muted-text">{item.instructions}</p>}
            </div>
          ))}
          {rx.notes && (
            <p className="muted-text" style={{ marginTop: 12 }}>
              {rx.notes}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function NewPrescriptionForm({
  initialId = '',
  onClose,
  onSaved,
}: {
  initialId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { admissions, otherPatients, loading } = usePatientTargetOptions();
  const [admissionId, setAdmissionId] = useState(initialId);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([
    {
      drugName: '',
      concentration: '',
      dose: '',
      route: '',
      frequency: '',
      durationDays: '',
      instructions: '',
    },
  ]);
  const [allergy, setAllergy] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const meds = useLoad<Medication[]>('/pharmacy/medications');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!admissionId) {
      if (admissions.length > 0) setAdmissionId(admissions[0].id);
      else if (otherPatients.length > 0) setAdmissionId(otherPatients[0].id);
    }
  }, [admissions, otherPatients, admissionId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!admissionId.trim()) {
      setError('Selecciona un paciente o ingreso activo.');
      return;
    }
    if (items.every((i) => !i.drugName.trim())) {
      setError('Agrega al menos un medicamento.');
      return;
    }
    if (
      items.some(
        (i) => i.drugName.trim() && (!i.dose.trim() || !i.route.trim() || !i.frequency.trim()),
      )
    ) {
      setError('Completa dosis, vía y frecuencia de cada medicamento.');
      return;
    }
    setBusy(true);
    try {
      await post(
        '/pharmacy/prescriptions',
        {
          admissionId,
          notes: notes || null,
          overrideReason: overrideReason || null,
          items: items
            .filter((i) => i.drugName.trim())
            .map((i) => ({ ...i, durationDays: i.durationDays ? Number(i.durationDays) : null })),
        },
        newKey(),
      );
      onSaved();
    } catch (err) {
      if (isAllergy(err)) setAllergy(true);
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Nueva prescripción médica" description="" onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <datalist id="rx-drugs">
          {[...new Set(meds.data?.map((m) => m.name))].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="rx-routes">
          {['Oral', 'Intravenosa', 'Intramuscular', 'Subcutánea', 'Tópica', 'Inhalada'].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="rx-freq">
          {['Dosis única', 'Cada 6 horas', 'Cada 8 horas', 'Cada 12 horas', 'Cada 24 horas'].map(
            (n) => (
              <option key={n} value={n} />
            ),
          )}
        </datalist>
        {!initialId && (
          <label>
            Paciente / Ingreso *
            {loading ? (
              <div className="loading-line">
                <Spinner /> Cargando pacientes…
              </div>
            ) : admissions.length > 0 || otherPatients.length > 0 ? (
              <select value={admissionId} onChange={(e) => setAdmissionId(e.target.value)} required>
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
              <input
                placeholder="UUID del ingreso o paciente"
                value={admissionId}
                onChange={(e) => setAdmissionId(e.target.value)}
                required
              />
            )}
          </label>
        )}
        <div className="lab-items-form">
          <strong>Medicamentos</strong>
          {items.map((item, idx) => (
            <div key={idx} className="rx-item-form">
              <div className="form-grid">
                <label className="span-full">
                  Medicamento *
                  <input
                    placeholder="Amoxicilina"
                    list="rx-drugs"
                    value={item.drugName}
                    onChange={(e) => {
                      const n = [...items];
                      n[idx] = { ...n[idx], drugName: e.target.value };
                      setItems(n);
                    }}
                  />
                </label>
                <label>
                  Concentración
                  <input
                    placeholder="500 mg"
                    value={item.concentration}
                    onChange={(e) => {
                      const n = [...items];
                      n[idx] = { ...n[idx], concentration: e.target.value };
                      setItems(n);
                    }}
                  />
                </label>
                <label>
                  Dosis *
                  <input
                    placeholder="1 cápsula"
                    value={item.dose}
                    onChange={(e) => {
                      const n = [...items];
                      n[idx] = { ...n[idx], dose: e.target.value };
                      setItems(n);
                    }}
                  />
                </label>
                <label>
                  Vía *
                  <input
                    placeholder="Oral, IV, IM…"
                    list="rx-routes"
                    value={item.route}
                    onChange={(e) => {
                      const n = [...items];
                      n[idx] = { ...n[idx], route: e.target.value };
                      setItems(n);
                    }}
                  />
                </label>
                <label>
                  Frecuencia *
                  <input
                    placeholder="Cada 8 horas"
                    list="rx-freq"
                    value={item.frequency}
                    onChange={(e) => {
                      const n = [...items];
                      n[idx] = { ...n[idx], frequency: e.target.value };
                      setItems(n);
                    }}
                  />
                </label>
                <label>
                  Duración (días)
                  <input
                    type="number"
                    placeholder="7"
                    value={item.durationDays}
                    onChange={(e) => {
                      const n = [...items];
                      n[idx] = { ...n[idx], durationDays: e.target.value };
                      setItems(n);
                    }}
                  />
                </label>
              </div>
              {items.length > 1 && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setItems(items.filter((_, i) => i !== idx))}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="button secondary"
            onClick={() =>
              setItems([
                ...items,
                {
                  drugName: '',
                  concentration: '',
                  dose: '',
                  route: '',
                  frequency: '',
                  durationDays: '',
                  instructions: '',
                },
              ])
            }
          >
            <Plus size={16} /> Agregar medicamento
          </button>
        </div>
        <label style={{ marginTop: 16 }}>
          Notas adicionales
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {allergy && <OverrideField value={overrideReason} onChange={setOverrideReason} />}
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Crear prescripción</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

function DispenseConfirm({
  rx,
  onClose,
  onSaved,
}: {
  rx: Prescription;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [allergy, setAllergy] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const meds = useLoad<Medication[]>('/pharmacy/medications');
  const [lines, setLines] = useState<Record<string, { med?: string; qty: string }>>({});
  const line = (item: { id: string; drugName: string }) => {
    const match = meds.data?.filter(
      (m) => m.name.trim().toLowerCase() === item.drugName.trim().toLowerCase(),
    );
    // Preselect only when the name leaves no doubt about the product.
    return {
      med: lines[item.id]?.med ?? (match?.length === 1 ? match[0].id : ''),
      qty: lines[item.id]?.qty ?? '1',
    };
  };

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (!meds.data) return;
    setBusy(true);
    try {
      const items = rx.items
        .map((i) => ({ itemId: i.id, medicationId: line(i).med, quantity: Number(line(i).qty) }))
        .filter((i) => i.medicationId !== 'none');
      await post(
        `/pharmacy/prescriptions/${rx.id}/dispense`,
        { items, overrideReason: overrideReason || null },
        newKey(),
      );
      onSaved();
    } catch (err) {
      if (isAllergy(err)) setAllergy(true);
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Confirmar dispensación"
      description="Verifica que los medicamentos sean los correctos antes de dispensar."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={confirm}>
        <div className="patient-identity">
          <strong>{rx.patientName}</strong>
          <span>
            Exp. {record(rx.recordNumber)} · {rx.items.length} medicamento(s)
          </span>
        </div>
        <div className="rx-items" style={{ marginTop: 16 }}>
          {rx.items.map((i) => (
            <div key={i.id} className="rx-item">
              <strong>{i.drugName}</strong>{' '}
              {i.concentration && <span className="muted-text">{i.concentration}</span>}
              <div className="rx-dose">
                <span>{i.dose}</span>
                <span>{i.route}</span>
                <span>{i.frequency}</span>
              </div>
              <div className="form-grid">
                <label>
                  Producto del inventario
                  <select
                    required
                    value={line(i).med}
                    onChange={(e) =>
                      setLines({ ...lines, [i.id]: { ...line(i), med: e.target.value } })
                    }
                  >
                    <option value="">Selecciona…</option>
                    {meds.data?.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.presentation} ({m.stock})
                      </option>
                    ))}
                    <option value="none">Surtido fuera del inventario</option>
                  </select>
                </label>
                {line(i).med !== 'none' && (
                  <label>
                    Piezas a entregar
                    <input
                      type="number"
                      min={1}
                      required
                      value={line(i).qty}
                      onChange={(e) =>
                        setLines({ ...lines, [i.id]: { ...line(i), qty: e.target.value } })
                      }
                    />
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
        {!meds.data && <Loading error={meds.error} retry={meds.refresh} />}
        {allergy && <OverrideField value={overrideReason} onChange={setOverrideReason} />}
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Confirmar dispensación</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
