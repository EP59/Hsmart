// Direction and IT: indicators, users, audit log and backups. Also pharmacy inventory.
import { useState } from 'react';
import { Download, KeyRound, Plus } from 'lucide-react';
import type {
  AppointmentStatus,
  Medication,
  Report,
  Role,
  StaffUser,
  TriageLevel,
} from '@hsmart/contracts';
import { APPOINTMENT_STATUS_LABELS, ROLE_LABELS, TRIAGE_LABELS } from '@hsmart/contracts';
import { newKey, post, put } from './api';
import { Empty, ErrorNotice, Success } from './components';
import {
  FormModal,
  Loading,
  SearchBox,
  Tabs,
  dateTime,
  localDay,
  money,
  record,
  useAction,
  useDebounced,
  useLoad,
} from './ui';

// ─── Indicadores ──────────────────────────────────────────────────────────────
const RANGES = [
  { id: '7', label: '7 días' },
  { id: '30', label: '30 días' },
  { id: '90', label: '90 días' },
  { id: '365', label: '1 año' },
];
type Row = { label: string; value: number };
export function Reports() {
  const [days, setDays] = useState('30');
  const start = new Date();
  start.setDate(start.getDate() - Number(days) + 1);
  const from = localDay(start);
  const to = localDay();
  const { data: r, error, refresh } = useLoad<Report>(`/reports?from=${from}&to=${to}`);
  if (!r) return <Loading error={error} retry={refresh} />;
  const fixed = (n: number | null, unit: string) =>
    n === null ? 'Sin datos' : `${n.toFixed(1)} ${unit}`;
  const occupancy = r.beds.total ? Math.round((r.beds.occupied / r.beds.total) * 100) : 0;
  const tiles: [string, string, string][] = [
    [
      'Ocupación actual',
      `${occupancy}%`,
      `${r.beds.occupied} de ${r.beds.total} camas · ${r.beds.available} libres`,
    ],
    ['Ingresos', String(r.admissions), `${r.discharges} altas`],
    ['Estancia promedio', fixed(r.avgStayDays, 'días'), 'Pacientes hospitalizados con alta'],
    ['Entrega de laboratorio', fixed(r.avgLabHours, 'h'), 'De la solicitud al resultado'],
    ['Respuesta a alertas', fixed(r.avgAlertMinutes, 'min'), `${r.openAlerts} alertas sin atender`],
    ['Cobrado', money(r.collected), `De ${money(r.billed)} facturado`],
    ['Medicamentos por reponer', String(r.lowStock), 'Bajo mínimo o caducados'],
  ];
  const charts: [string, Row[]][] = [
    ['Ingresos por servicio', r.byService],
    ['Diagnósticos más frecuentes', r.diagnoses],
    [
      'Urgencias por nivel de triage',
      r.triage.map((t) => ({
        ...t,
        label: `${t.label} · ${TRIAGE_LABELS[Number(t.label) as TriageLevel]}`,
      })),
    ],
    [
      'Citas por estado',
      r.appointments.map((a) => ({
        ...a,
        label: APPOINTMENT_STATUS_LABELS[a.label as AppointmentStatus],
      })),
    ],
  ];
  function download() {
    // A leading = + - @ would run as a formula when opened in Excel.
    const cell = (v: unknown) => {
      const s = String(v);
      return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
    };
    const rows: unknown[][] = [
      ['Reporte Hsmart', `${from} a ${to}`],
      ...tiles,
      ...charts.flatMap(([title, data]) => data.map((d) => [title, d.label, d.value])),
      ...r!.byDay.map((d) => ['Ingresos por día', d.label, d.value]),
    ];
    const url = URL.createObjectURL(
      new Blob(['﻿' + rows.map((x) => x.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte-${from}-a-${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <div className="report-tools">
        <Tabs label="Periodo" value={days} onChange={setDays} items={RANGES} />
        <button className="button secondary" onClick={download}>
          <Download size={18} /> Descargar para Excel
        </button>
      </div>
      {error && <ErrorNotice message={error} retry={refresh} />}
      <div className="tile-row">
        {tiles.map(([label, value, note]) => (
          <div className="tile" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{note}</small>
          </div>
        ))}
      </div>
      <section className="panel">
        <h3>Ingresos por día{Number(days) > 31 ? ' (últimos 31 días)' : ''}</h3>
        <Columns data={r.byDay} />
      </section>
      <div className="chart-grid">
        {charts.map(([title, data]) => (
          <section className="panel" key={title}>
            <h3>{title}</h3>
            <Bars data={data} />
          </section>
        ))}
      </div>
    </>
  );
}
function Bars({ data }: { data: Row[] }) {
  if (!data.length) return <p className="muted-text">Sin datos en este periodo.</p>;
  const max = Math.max(...data.map((d) => d.value));
  return (
    <ul className="bars">
      {data.map((d) => (
        <li key={d.label} title={`${d.label}: ${d.value}`}>
          <span>{d.label}</span>
          <span className="bar-track">
            <span style={{ width: `${(d.value / max) * 100}%` }} />
          </span>
          <strong>{d.value}</strong>
        </li>
      ))}
    </ul>
  );
}
function Columns({ data }: { data: Row[] }) {
  const [hover, setHover] = useState<Row | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const peak = data.find((d) => d.value === max);
  const shown = hover || peak;
  return (
    <div className="columns-chart" onMouseLeave={() => setHover(null)}>
      <p className="muted-text">
        {shown
          ? `${hover ? '' : 'Máximo: '}${shown.label} · ${shown.value} ingresos`
          : 'Sin ingresos en el periodo.'}
      </p>
      <div className="columns">
        {data.map((d) => (
          <div
            key={d.label}
            role="img"
            aria-label={`${d.label}: ${d.value} ingresos`}
            onMouseEnter={() => setHover(d)}
          >
            <span style={{ height: `${(d.value / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="columns-axis">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
}

// ─── Administración del sistema ───────────────────────────────────────────────
export function Admin({ role, userId }: { role: Role; userId: string }) {
  const [tab, setTab] = useState<'users' | 'audit' | 'backups'>('users');
  return (
    <section className="panel">
      <Tabs
        label="Administración"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'users', label: 'Usuarios' },
          { id: 'audit', label: 'Bitácora' },
          { id: 'backups', label: 'Respaldos' },
        ]}
      />
      {tab === 'users' ? (
        <Users role={role} userId={userId} />
      ) : tab === 'audit' ? (
        <Audit />
      ) : (
        <Backups />
      )}
    </section>
  );
}
function Users({ role, userId }: { role: Role; userId: string }) {
  const { data, error, refresh } = useLoad<StaffUser[]>('/admin/users');
  const [editing, setEditing] = useState<StaffUser | 'new' | null>(null);
  if (!data) return <Loading error={error} retry={refresh} />;
  const existing = editing && editing !== 'new' ? editing : null;
  const options = (Object.keys(ROLE_LABELS) as Role[])
    .filter((r) => r !== 'admin' || role === 'admin')
    .map((value) => ({ value, label: ROLE_LABELS[value] }));
  return (
    <>
      <button className="button primary" onClick={() => setEditing('new')}>
        <Plus size={18} /> Nuevo usuario
      </button>
      <div className="row-list">
        {data.map((u) => (
          <div className={`data-row ${u.active ? '' : 'inactive'}`} key={u.id}>
            <div className="row-main">
              <strong>{u.name}</strong>
              <span>{u.username}</span>
            </div>
            <span className="status-pill occupied">{ROLE_LABELS[u.role]}</span>
            {!u.active && <span className="status-pill no-admission">Inactivo</span>}
            {u.id !== userId && (role === 'admin' || u.role !== 'admin') && (
              <button className="button secondary" onClick={() => setEditing(u)}>
                Editar
              </button>
            )}
          </div>
        ))}
      </div>
      {editing && (
        <FormModal
          title={existing ? `Editar ${existing.username}` : 'Nuevo usuario'}
          submit="Guardar usuario"
          initial={existing ? { ...existing, password: '' } : { role: 'nursing' }}
          onClose={() => setEditing(null)}
          fields={[
            ...(existing
              ? []
              : [
                  {
                    name: 'username',
                    label: 'Usuario',
                    required: true,
                    placeholder: 'nombre.apellido',
                  },
                ]),
            { name: 'name', label: 'Nombre', required: true },
            { name: 'role', label: 'Rol', type: 'select', options },
            {
              name: 'password',
              label: existing ? 'Nueva contraseña (opcional)' : 'Contraseña (mínimo 10 caracteres)',
              type: 'password',
              required: !existing,
            },
            ...(existing
              ? [{ name: 'active', label: 'Puede iniciar sesión', type: 'checkbox' as const }]
              : []),
          ]}
          onSubmit={async (v) => {
            if (existing) await put(`/admin/users/${existing.id}`, v);
            else await post('/admin/users', v, newKey());
            setEditing(null);
            refresh();
          }}
        />
      )}
    </>
  );
}
const ACTIONS: Record<string, string> = {
  'patient.created': 'Registró paciente',
  'patient.updated': 'Modificó paciente',
  'admission.created': 'Registró ingreso',
  'admission.updated': 'Modificó ingreso',
  'admission.discharged': 'Dio de alta',
  'bed.assigned': 'Asignó cama',
  'bed.reserved': 'Reservó o liberó cama',
  'cleaning.started': 'Inició limpieza',
  'cleaning.completed': 'Terminó limpieza',
  'GET patients/:id/record': 'Consultó expediente',
  'GET patients/:id/fhir': 'Exportó expediente FHIR',
  'GET billing/accounts/:id': 'Consultó cuenta',
  'POST admissions/:id/notes': 'Agregó nota clínica',
  'PUT notes/:id': 'Modificó nota clínica',
  'POST admissions/:id/vitals': 'Registró signos vitales',
  'PUT vitals/:id': 'Modificó signos vitales',
  'POST admissions/:id/diagnoses': 'Agregó diagnóstico',
  'PUT diagnoses/:id': 'Modificó diagnóstico',
  'POST patients/:id/health': 'Agregó antecedente',
  'PUT health/:id': 'Cambió antecedente',
  'POST patients/:id/no-allergies': 'Confirmó que no hay alergias',
  'POST patients/:id/consents': 'Registró consentimiento',
  'POST alerts/:id/ack': 'Atendió alerta',
  'POST triage': 'Registró triage',
  'PUT triage/:id': 'Modificó triage',
  'POST triage/:id/close': 'Cerró triage',
  'POST appointments': 'Programó cita',
  'PUT appointments/:id/status': 'Cambió estado de cita',
  'POST lab/orders': 'Solicitó laboratorio',
  'PUT lab/items/:id/result': 'Capturó resultado',
  'POST radiology/orders': 'Solicitó imagen',
  'PUT radiology/orders/:id/report': 'Informó estudio de imagen',
  'POST pharmacy/prescriptions': 'Recetó',
  'PUT pharmacy/prescriptions/:id/status': 'Cambió estado de receta',
  'POST pharmacy/prescriptions/:id/dispense': 'Dispensó receta',
  'POST prescription-items/:id/administrations': 'Registró administración',
  'POST pharmacy/medications': 'Agregó medicamento',
  'PUT pharmacy/medications/:id': 'Modificó medicamento',
  'POST pharmacy/medications/:id/stock': 'Movió inventario',
  'POST billing/accounts/:id/charges': 'Agregó cargo',
  'POST billing/charges/:id/void': 'Canceló cargo',
  'POST billing/accounts/:id/payments': 'Registró pago',
  'POST billing/accounts/:id/claims': 'Solicitó a aseguradora',
  'PUT billing/claims/:id': 'Actualizó aseguradora',
  'POST admin/users': 'Creó usuario',
  'PUT admin/users/:id': 'Modificó usuario',
  'POST admin/backups': 'Creó respaldo',
  'POST auth/password': 'Cambió su contraseña',
};
function Audit() {
  const [search, setSearch] = useState('');
  const { data, error, refresh } = useLoad<
    {
      id: string;
      actorName: string;
      action: string;
      occurredAt: string;
      recordNumber: number | null;
    }[]
  >(`/admin/audit?search=${encodeURIComponent(useDebounced(search))}`);
  return (
    <>
      <SearchBox value={search} onChange={setSearch} label="Buscar por nombre del usuario" />
      {!data ? (
        <Loading error={error} retry={refresh} />
      ) : !data.length ? (
        <Empty title="Sin movimientos">No hay registros con esa búsqueda.</Empty>
      ) : (
        <div className="row-list">
          {data.map((l) => (
            <div className="data-row" key={l.id}>
              <div className="row-main">
                <strong>{ACTIONS[l.action] || l.action}</strong>
                <span>
                  {l.actorName}
                  {l.recordNumber ? ` · Exp. ${record(l.recordNumber)}` : ''}
                </span>
              </div>
              <span className="muted-text">{dateTime(l.occurredAt)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function Backups() {
  const { data, error, refresh } = useLoad<string[]>('/admin/backups');
  const action = useAction(refresh);
  if (!data) return <Loading error={error} retry={refresh} />;
  return (
    <>
      <p className="muted-text">
        Se crea un respaldo diario automático y se conservan los 14 más recientes en la carpeta
        backups. Contienen datos clínicos: protege el acceso a esa carpeta.
      </p>
      <button
        className="button primary"
        disabled={action.busy}
        onClick={() => void action.run(() => post('/admin/backups', {}, newKey()))}
      >
        {action.busy ? 'Respaldando…' : 'Respaldar ahora'}
      </button>
      {action.error && <ErrorNotice message={action.error} />}
      <div className="row-list">
        {data.map((b) => (
          <div className="data-row" key={b}>
            <Success>{b}</Success>
          </div>
        ))}
      </div>
    </>
  );
}
export function PasswordButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="nav-item" onClick={() => setOpen(true)}>
        <KeyRound size={21} /> Cambiar contraseña
      </button>
      {open && (
        <FormModal
          title="Cambiar contraseña"
          submit="Cambiar contraseña"
          onClose={() => setOpen(false)}
          fields={[
            { name: 'current', label: 'Contraseña actual', type: 'password', required: true },
            {
              name: 'next',
              label: 'Nueva (mínimo 10 caracteres)',
              type: 'password',
              required: true,
            },
          ]}
          onSubmit={async (v) => {
            await post('/auth/password', v, newKey());
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

// ─── Inventario de farmacia ───────────────────────────────────────────────────
export function Inventory({ canEdit }: { canEdit: boolean }) {
  const { data, error, refresh } = useLoad<Medication[]>('/pharmacy/medications');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<{ edit: Medication | null } | { stock: Medication } | null>(
    null,
  );
  if (!data) return <Loading error={error} retry={refresh} />;
  const today = localDay();
  const done = () => {
    setDialog(null);
    refresh();
  };
  const list = data.filter((m) =>
    `${m.name} ${m.presentation}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h2>Inventario</h2>
          <p>Existencias, mínimos y caducidades.</p>
        </div>
        {canEdit && (
          <button className="button primary" onClick={() => setDialog({ edit: null })}>
            <Plus size={18} /> Nuevo medicamento
          </button>
        )}
      </div>
      <SearchBox value={search} onChange={setSearch} label="Buscar medicamento" />
      {!list.length && <Empty title="Sin medicamentos">No hay coincidencias.</Empty>}
      <div className="row-list">
        {list.map((m) => {
          const expired = !!m.expiresOn && m.expiresOn < today;
          const low = m.stock <= m.minStock;
          return (
            <div className="data-row" key={m.id}>
              <div className="row-main">
                <strong>{m.name}</strong>
                <span>
                  {m.presentation} · {money(m.unitPrice)} · Mínimo {m.minStock}
                  {m.expiresOn ? ` · Caduca ${m.expiresOn.split('-').reverse().join('/')}` : ''}
                </span>
              </div>
              <span
                className={`status-pill ${expired ? 'critical' : low ? 'cleaning' : 'available'}`}
              >
                {m.stock} piezas{expired ? ' · Caducado' : low ? ' · Reponer' : ''}
              </span>
              {canEdit && (
                <div className="row-actions">
                  <button className="button primary" onClick={() => setDialog({ stock: m })}>
                    Entrada / salida
                  </button>
                  <button className="button secondary" onClick={() => setDialog({ edit: m })}>
                    Editar
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {dialog && 'stock' in dialog && (
        <FormModal
          title={dialog.stock.name}
          description={`Existencia actual: ${dialog.stock.stock} piezas.`}
          submit="Registrar movimiento"
          onClose={() => setDialog(null)}
          fields={[
            {
              name: 'kind',
              label: 'Movimiento',
              type: 'select',
              options: [
                { value: '1', label: 'Entrada (compra)' },
                { value: '-1', label: 'Salida (merma o ajuste)' },
              ],
            },
            { name: 'quantity', label: 'Piezas', type: 'number', min: 1, required: true },
            {
              name: 'reason',
              label: 'Motivo',
              required: true,
              full: true,
              suggestions: ['Compra', 'Caducidad', 'Ajuste de inventario'],
            },
          ]}
          onSubmit={async (v) => {
            await post(
              `/pharmacy/medications/${dialog.stock.id}/stock`,
              { quantity: Number(v.kind) * Number(v.quantity), reason: v.reason },
              newKey(),
            );
            done();
          }}
        />
      )}
      {dialog && 'edit' in dialog && (
        <FormModal
          title={dialog.edit ? 'Editar medicamento' : 'Nuevo medicamento'}
          submit="Guardar medicamento"
          initial={dialog.edit || { minStock: 10, unitPrice: 0 }}
          onClose={() => setDialog(null)}
          fields={[
            { name: 'name', label: 'Nombre', required: true },
            {
              name: 'presentation',
              label: 'Presentación',
              required: true,
              placeholder: 'Tableta 500 mg',
            },
            {
              name: 'minStock',
              label: 'Existencia mínima',
              type: 'number',
              min: 0,
              required: true,
            },
            {
              name: 'unitPrice',
              label: 'Precio por pieza',
              type: 'number',
              min: 0,
              step: '0.01',
              required: true,
            },
            { name: 'expiresOn', label: 'Caducidad', type: 'date' },
          ]}
          onSubmit={async (v) => {
            if (dialog.edit) await put(`/pharmacy/medications/${dialog.edit.id}`, v);
            else await post('/pharmacy/medications', v, newKey());
            done();
          }}
        />
      )}
    </section>
  );
}
