import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  BarChart3,
  BedDouble,
  CalendarDays,
  CheckCircle2,
  FlaskConical,
  Pill,
  ReceiptText,
  ScanLine,
  Settings,
  Siren,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ClinicalAlert, Role, Snapshot } from '@hsmart/contracts';
import { newKey, post } from './api';
import { Empty, ErrorNotice, Modal } from './components';
import { dateTime, useAction } from './ui';

export type View =
  | 'overview'
  | 'beds'
  | 'patients'
  | 'agenda'
  | 'triage'
  | 'lab'
  | 'pharmacy'
  | 'billing'
  | 'reports'
  | 'admin';

/** Which sections each role uses. The menu and the home screen both follow this table. */
export const ACCESS: Record<View, Role[]> = {
  overview: [
    'admin',
    'admission',
    'nursing',
    'doctor',
    'lab',
    'pharmacy',
    'cleaning',
    'director',
    'billing',
    'imaging',
    'it',
  ],
  patients: ['admin', 'admission', 'doctor', 'nursing'],
  agenda: ['admin', 'admission', 'doctor', 'nursing'],
  triage: ['admin', 'doctor', 'nursing'],
  beds: ['admin', 'admission', 'doctor', 'nursing', 'cleaning', 'director'],
  lab: ['admin', 'doctor', 'nursing', 'lab', 'imaging'],
  pharmacy: ['admin', 'doctor', 'nursing', 'pharmacy'],
  billing: ['admin', 'billing'],
  reports: ['admin', 'director'],
  admin: ['admin', 'it'],
};
const CARDS: { view: View; Icon: LucideIcon; title: string; text: string }[] = [
  {
    view: 'patients',
    Icon: Users,
    title: 'Pacientes',
    text: 'Buscar, registrar, ingresar y abrir expedientes',
  },
  {
    view: 'agenda',
    Icon: CalendarDays,
    title: 'Agenda',
    text: 'Consultas, seguimientos y cirugías',
  },
  { view: 'triage', Icon: Siren, title: 'Urgencias', text: 'Pacientes en espera por prioridad' },
  { view: 'beds', Icon: BedDouble, title: 'Camas', text: 'Asignar, reservar, limpiar y liberar' },
  { view: 'lab', Icon: FlaskConical, title: 'Estudios', text: 'Laboratorio e imagenología' },
  { view: 'pharmacy', Icon: Pill, title: 'Farmacia', text: 'Recetas e inventario' },
  {
    view: 'billing',
    Icon: ReceiptText,
    title: 'Facturación',
    text: 'Cuentas, pagos y aseguradoras',
  },
  {
    view: 'reports',
    Icon: BarChart3,
    title: 'Indicadores',
    text: 'Reportes para tomar decisiones',
  },
  {
    view: 'admin',
    Icon: Settings,
    title: 'Administración',
    text: 'Usuarios, bitácora y respaldos',
  },
];

export function Home({
  role,
  data,
  onGo,
  onNewPatient,
  onOpenRecord,
  onChanged,
}: {
  role: Role;
  data: Snapshot | null;
  onGo: (view: View) => void;
  onNewPatient: () => void;
  onOpenRecord: (patientId: string, name: string) => void;
  onChanged: () => void;
}) {
  const count = (s: string) => data?.beds.filter((b) => b.status === s).length ?? 0;
  const critical = data?.admissions.filter((a) => a.critical) || [];
  const noBed = data?.admissions.filter((a) => !a.bedCode && a.type !== 'outpatient').length ?? 0;
  const hint: Partial<Record<View, string>> = {
    beds: data ? `${count('available')} libres · ${count('cleaning')} en limpieza` : '',
    patients: data
      ? `${data.admissions.length} ingresos activos${noBed ? ` · ${noBed} sin cama` : ''}`
      : '',
  };
  const seesAlerts = ACCESS.triage.includes(role);
  return (
    <>
      {seesAlerts && data && (data.alerts.length > 0 || critical.length > 0) && (
        <section className="panel home-attention" aria-label="Requiere atención">
          <h2>
            <AlertTriangle size={22} /> Requiere atención
          </h2>
          <AlertList alerts={data.alerts} onOpenRecord={onOpenRecord} onChanged={onChanged} />
          {critical.map((a) => (
            <div className="alert-row critical" key={a.id}>
              <div>
                <strong>{a.patientName}</strong>
                <span>Ingreso con prioridad crítica · {a.bedCode || 'Pendiente de cama'}</span>
              </div>
              <button
                className="button secondary"
                onClick={() => onOpenRecord(a.patientId, a.patientName)}
              >
                Expediente
              </button>
            </div>
          ))}
        </section>
      )}
      <section aria-label="Accesos principales">
        <h2 className="home-title">¿Qué necesitas hacer?</h2>
        <div className="home-grid">
          {ACCESS.patients.includes(role) && (
            <button className="home-card primary-card" onClick={onNewPatient}>
              <UserPlus size={28} />
              <strong>Registrar paciente</strong>
              <span>Crear un expediente nuevo</span>
            </button>
          )}
          {CARDS.filter((c) => ACCESS[c.view].includes(role)).map(({ view, Icon, title, text }) => (
            <button className="home-card" key={view} onClick={() => onGo(view)}>
              {view === 'lab' && role === 'imaging' ? <ScanLine size={28} /> : <Icon size={28} />}
              <strong>{title}</strong>
              <span>{text}</span>
              {hint[view] && <em>{hint[view]}</em>}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function AlertList({
  alerts,
  onOpenRecord,
  onChanged,
}: {
  alerts: ClinicalAlert[];
  onOpenRecord: (patientId: string, name: string) => void;
  onChanged: () => void;
}) {
  const action = useAction(onChanged);
  const [all, setAll] = useState(false);
  return (
    <>
      {action.error && <ErrorNotice message={action.error} />}
      {(all ? alerts : alerts.slice(0, 5)).map((a) => (
        <div className={`alert-row ${a.critical ? 'critical' : ''}`} key={a.id}>
          <div>
            <strong>
              {a.patientName}
              {a.critical && <span className="status-pill critical">Crítico</span>}
            </strong>
            <span>
              {a.message} · {dateTime(a.createdAt)}
            </span>
          </div>
          <button
            className="button secondary"
            onClick={() => onOpenRecord(a.patientId, a.patientName)}
          >
            Expediente
          </button>
          <button
            className="button secondary"
            disabled={action.busy}
            onClick={() => void action.run(() => post(`/alerts/${a.id}/ack`, {}, newKey()))}
          >
            <CheckCircle2 size={17} /> Atendida
          </button>
        </div>
      ))}
      {alerts.length > 5 && (
        <button className="text-button" onClick={() => setAll(!all)}>
          {all ? 'Ver menos' : `Ver las ${alerts.length} alertas`}
        </button>
      )}
    </>
  );
}

export function AlertsModal(props: {
  alerts: ClinicalAlert[];
  onOpenRecord: (patientId: string, name: string) => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title="Alertas clínicas"
      description="Resultados fuera de rango y signos vitales críticos sin atender."
      onClose={props.onClose}
    >
      {props.alerts.length ? (
        <AlertList {...props} />
      ) : (
        <Empty title="Sin alertas pendientes">Todo ha sido atendido.</Empty>
      )}
    </Modal>
  );
}
