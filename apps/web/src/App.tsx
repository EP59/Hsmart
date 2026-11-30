import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  BedDouble,
  Bell,
  Building2,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Pill,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Wifi,
  WifiOff,
  X,
  AlertTriangle,
  Edit3,
  Stethoscope,
  BarChart3,
  CalendarDays,
  ReceiptText,
  Settings,
} from 'lucide-react';
import type { Admission, Bed, BedStatus, Patient, User } from '@hsmart/contracts';
import { BED_LABELS, ROLE_LABELS } from '@hsmart/contracts';
import { api } from './api';
import { Brand, Empty, ErrorNotice, Skeleton, Spinner, Success } from './components';
import {
  AdmissionForm,
  BedAction,
  DischargeForm,
  PatientForm,
  Patients,
  ReserveForm,
} from './forms';
import { ClinicalRecord, TriageQueue } from './clinical';
import { PharmacySection } from './labpharmacy';
import { DiagnosticsSection } from './radiology';
import { ACCESS, AlertsModal, Home } from './home';
import type { View } from './home';
import { Agenda } from './agenda';
import { Billing } from './billing';
import { Admin, PasswordButton, Reports } from './management';
import { useHospital } from './useHospital';

type Dialog =
  | { kind: 'patient'; patient?: Patient }
  | { kind: 'admission'; patient?: Patient; admission?: Admission }
  | { kind: 'bed'; bed: Bed; action: 'assign' | 'start' | 'complete' }
  | { kind: 'discharge'; admission: Admission }
  | { kind: 'record'; patientId: string; patientName: string }
  | { kind: 'reserve'; bed: Bed }
  | { kind: 'alerts' }
  | null;
const time = (value: string) =>
  new Date(value).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
const record = (value: number) => String(value).padStart(6, '0');

export function App() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [demo, setDemo] = useState(false),
    [sessionMessage, setSessionMessage] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('hsmart-theme') || 'light');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('hsmart-theme', theme);
  }, [theme]);
  useEffect(() => {
    void api<{ demo: boolean }>('/config')
      .then((c) => setDemo(c.demo))
      .catch(() => {});
    void api<User>('/auth/me')
      .then(setUser)
      .catch(() => {})
      .finally(() => setLoading(false));
    const expired = () => {
      setUser(null);
      setSessionMessage('Tu sesión terminó. Inicia sesión para continuar.');
    };
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, []);
  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
      setUser(null);
      setSessionMessage('Sesión cerrada correctamente.');
    } catch {
      setSessionMessage('No se pudo cerrar la sesión. Revisa tu conexión y vuelve a intentarlo.');
    }
  }
  if (loading)
    return (
      <div className="boot-screen">
        <Brand />
        <Spinner />
        <p>Preparando tu espacio de trabajo…</p>
      </div>
    );
  if (!user)
    return (
      <Login
        demo={demo}
        message={sessionMessage}
        onLogin={(u) => {
          setUser(u);
          setSessionMessage('');
        }}
      />
    );
  return (
    <Workspace
      user={user}
      demo={demo}
      theme={theme}
      onTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
      onLogout={logout}
      sessionMessage={sessionMessage}
    />
  );
}
function Login({
  demo,
  message,
  onLogin,
}: {
  demo: boolean;
  message: string;
  onLogin: (user: User) => void;
}) {
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (demo) {
      setUsername('admin');
      setPassword('DemoHsmart2026!');
    }
  }, [demo]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onLogin(
        await api<User>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <section className="login-story">
        <div className="login-logo" aria-label="Hsmart">
          <Brand />
          <span className="eyebrow">CONECTADOS PARA CUIDAR</span>
        </div>
        <span className="login-footer">
          <ShieldCheck size={21} />
          Coordinación hospitalaria · Hsmart
        </span>
        <div className="story-art" aria-hidden="true">
          <Activity />
        </div>
      </section>
      <section className="login-side">
        <div className="login-card">
          <span className="eyebrow">BIENVENIDO A HSMART</span>
          <h1>Comienza tu jornada</h1>
          <p>Accede con tu cuenta del hospital.</p>
          {message && (
            <div className="info-notice" role="status">
              {message}
            </div>
          )}
          {demo && (
            <div className="demo-login">
              <strong>Entorno de demostración</strong>
              <p>Elige un rol para explorar sus permisos.</p>
              <label>
                Perfil de prueba
                <select value={username} onChange={(e) => setUsername(e.target.value)}>
                  <option value="admin">Administración · Acceso completo</option>
                  <option value="doctor">
                    Dr. Ramírez · Médico (Historia clínica, triage, órdenes)
                  </option>
                  <option value="enfermeria">Sofía · Enfermería (Signos vitales, camas)</option>
                  <option value="admision">
                    Emilio · Admisión (Registro de pacientes y camas)
                  </option>
                  <option value="laboratorio">
                    Lab. Torres · Laboratorio (Órdenes y resultados)
                  </option>
                  <option value="farmacia">Farm. Ríos · Farmacia (Dispensación)</option>
                  <option value="imagenologia">
                    Téc. Vera · Imagenología (Estudios de imagen)
                  </option>
                  <option value="facturacion">Marta · Facturación (Cuentas y aseguradoras)</option>
                  <option value="direccion">Dra. Salas · Dirección (Indicadores)</option>
                  <option value="sistemas">
                    Óscar · Sistemas (Usuarios, bitácora y respaldos)
                  </option>
                  <option value="limpieza">Luis · Limpieza (Preparación de camas)</option>
                </select>
              </label>
            </div>
          )}
          <form onSubmit={submit}>
            <label>
              Usuario
              <input
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </label>
            <label>
              Contraseña
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && <ErrorNotice message={error} />}
            <button className="button primary login-submit" disabled={busy}>
              {busy ? <Spinner /> : <ArrowRight size={20} />}{' '}
              {busy ? 'Verificando acceso…' : 'Entrar al hospital'}
            </button>
          </form>
          <p className="login-note">
            <ShieldCheck size={18} />
            Tu acceso está limitado a las funciones de tu rol.
          </p>
        </div>
      </section>
    </main>
  );
}
function Workspace({
  user,
  demo,
  theme,
  onTheme,
  onLogout,
  sessionMessage,
}: {
  user: User;
  demo: boolean;
  theme: string;
  onTheme: () => void;
  onLogout: () => void;
  sessionMessage: string;
}) {
  const hospital = useHospital();
  const { data, error, loading, refreshing, online, connected, refresh } = hospital;
  const [view, setView] = useState<View>('overview'),
    [menu, setMenu] = useState(false),
    [filter, setFilter] = useState<BedStatus | 'all'>('all'),
    [area, setArea] = useState('all'),
    [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null),
    [toast, setToast] = useState(''),
    [pendingBed, setPendingBed] = useState<string | null>(null);
  const [patientRevision, setPatientRevision] = useState(0);
  const menuWasOpen = useRef(false);
  useEffect(() => {
    if (menu) document.getElementById('close-menu')?.focus();
    else if (menuWasOpen.current) document.getElementById('open-menu')?.focus();
    menuWasOpen.current = menu;
  }, [menu]);
  const canRegister = ['admin', 'admission', 'doctor', 'nursing'].includes(user.role),
    canAssign = ['admin', 'admission', 'nursing', 'doctor'].includes(user.role),
    canClean = ['admin', 'nursing', 'cleaning'].includes(user.role),
    canDischarge = ['admin', 'nursing', 'doctor', 'admission'].includes(user.role);
  const actionable = !loading;
  const beds = data?.beds || [],
    admissions = data?.admissions || [];
  const critical = admissions.filter((a) => a.critical);
  const counts = {
    all: beds.length,
    available: beds.filter((b) => b.status === 'available').length,
    occupied: beds.filter((b) => b.status === 'occupied').length,
    cleaning: beds.filter((b) => b.status === 'cleaning').length,
    reserved: beds.filter((b) => b.status === 'reserved').length,
  };
  const occupancy = counts.all ? Math.round((counts.occupied / counts.all) * 100) : 0;
  const areas = [...new Set(beds.map((b) => b.area))];
  const filtered = beds
    .filter(
      (b) =>
        (filter === 'all' || b.status === filter) &&
        (area === 'all' || b.area === area) &&
        `${b.code} ${b.patientName || ''}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
    )
    .sort((a, b) => Number(b.critical) - Number(a.critical) || a.code.localeCompare(b.code));
  const can = (v: View) => ACCESS[v].includes(user.role);
  const groups: { label: string; items: { id: View; label: string; Icon: typeof Users }[] }[] = [
    { label: '', items: [{ id: 'overview' as View, label: 'Inicio', Icon: LayoutDashboard }] },
    {
      label: 'ATENCIÓN',
      items: [
        { id: 'patients' as View, label: 'Pacientes', Icon: Users },
        { id: 'agenda' as View, label: 'Agenda', Icon: CalendarDays },
        { id: 'triage' as View, label: 'Urgencias', Icon: Activity },
        { id: 'beds' as View, label: 'Camas', Icon: BedDouble },
      ],
    },
    {
      label: 'SERVICIOS',
      items: [
        { id: 'lab' as View, label: 'Estudios', Icon: FlaskConical },
        { id: 'pharmacy' as View, label: 'Farmacia', Icon: Pill },
      ],
    },
    {
      label: 'GESTIÓN',
      items: [
        { id: 'billing' as View, label: 'Facturación', Icon: ReceiptText },
        { id: 'reports' as View, label: 'Indicadores', Icon: BarChart3 },
        { id: 'admin' as View, label: 'Administración', Icon: Settings },
      ],
    },
  ]
    .map((g) => ({ ...g, items: g.items.filter((i) => can(i.id)) }))
    .filter((g) => g.items.length);
  const nav = groups.flatMap((g) => g.items);
  const alerts = data?.alerts || [];
  const openRecord = (patientId: string, patientName: string) =>
    setDialog({ kind: 'record', patientId, patientName });
  const titles: Record<View, [string, string]> = {
    overview: [`Hola, ${user.name.split(' · ')[0]}`, 'Elige una tarea para comenzar.'],
    beds: ['Camas', 'Disponibilidad en tiempo real.'],
    patients: ['Pacientes', 'Busca un paciente para abrir su expediente o registrar su ingreso.'],
    agenda: ['Agenda', 'Programa y da seguimiento a las citas.'],
    triage: ['Urgencias', 'Pacientes en espera, del más urgente al menos urgente.'],
    lab: ['Estudios', 'Solicitudes y resultados.'],
    pharmacy: ['Farmacia', 'Recetas por entregar y existencias.'],
    billing: ['Facturación', 'Los cargos se agregan solos al atender al paciente.'],
    reports: ['Indicadores', 'Información para la toma de decisiones.'],
    admin: ['Administración', 'Usuarios, bitácora y respaldos.'],
  };
  const syncLabel = !online
    ? 'Sin conexión'
    : error
      ? 'Datos sin confirmar'
      : !data
        ? 'Conectando…'
        : refreshing
          ? 'Actualizando…'
          : connected
            ? 'Sincronizado'
            : 'Reconectando';
  async function saved(message: string) {
    setDialog(null);
    setToast(message);
    await refresh();
  }
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  const go = (next: View) => {
    setView(next);
    setMenu(false);
  };
  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link" tabIndex={menu ? -1 : undefined}>
        Saltar al contenido
      </a>
      {menu && (
        <button
          className="sidebar-overlay"
          aria-label="Cerrar menú"
          tabIndex={-1}
          onClick={() => setMenu(false)}
        />
      )}
      <aside
        className={`sidebar ${menu ? 'is-open' : ''}`}
        aria-label="Navegación principal"
        role={menu ? 'dialog' : undefined}
        aria-modal={menu ? true : undefined}
        onKeyDown={(event) => {
          if (!menu) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            setMenu(false);
          }
          if (event.key === 'Tab') {
            const controls = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
            ].filter((el) => el.getClientRects().length > 0);
            const first = controls[0],
              last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <div className="sidebar-brand">
          <Brand />
          <button
            className="icon-button mobile-only"
            id="close-menu"
            aria-label="Cerrar menú"
            onClick={() => setMenu(false)}
          >
            <X />
          </button>
        </div>
        <div className="hospital-picker">
          <span className="hospital-icon">
            <Building2 size={21} />
          </span>
          <div>
            <strong>Hospital general</strong>
            <span>Centro de operaciones</span>
          </div>
        </div>
        {groups.map((group) => (
          <div key={group.label} className="nav-group">
            {group.label && <p className="nav-label">{group.label}</p>}
            <nav aria-label={group.label || 'Inicio'}>
              {group.items.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  className={`nav-item ${view === id ? 'active' : ''}`}
                  aria-current={view === id ? 'page' : undefined}
                  onClick={() => go(id)}
                >
                  <Icon size={21} />
                  {label}
                  {view === id && <span className="nav-current" />}
                </button>
              ))}
            </nav>
          </div>
        ))}
        <div className="sidebar-bottom">
          <PasswordButton />
          <button className="nav-item" onClick={onTheme}>
            {theme === 'light' ? <Moon size={21} /> : <Sun size={21} />}Modo{' '}
            {theme === 'light' ? 'nocturno' : 'claro'}
          </button>
          <div className="user-block">
            <span className="avatar">{user.name.slice(0, 1)}</span>
            <div>
              <strong>{user.name.split(' · ')[0]}</strong>
              <span>{ROLE_LABELS[user.role]}</span>
            </div>
            <button className="icon-button" aria-label="Cerrar sesión" onClick={onLogout}>
              <LogOut size={20} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace" inert={menu}>
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-only"
              id="open-menu"
              aria-label="Abrir menú"
              aria-expanded={menu}
              onClick={() => setMenu(true)}
            >
              <Menu />
            </button>
            <span className="breadcrumb-home">Operación hospitalaria</span>
            <ChevronRight size={16} />
            <strong>{nav.find((n) => n.id === view)?.label}</strong>
          </div>
          <div className="topbar-right">
            <span
              className={`sync-status ${online && connected && !error && data ? 'live' : 'stale'}`}
              role="status"
            >
              {online && connected && !error ? <Wifi size={17} /> : <WifiOff size={17} />}
              <span>{syncLabel}</span>
            </span>
            {can('triage') && (
              <button
                className="icon-button"
                aria-label={`Ver alertas clínicas: ${alerts.length} pendientes`}
                onClick={() => setDialog({ kind: 'alerts' })}
              >
                <Bell size={21} />
                {alerts.length > 0 && <span className="notification-dot" />}
              </button>
            )}
          </div>
        </header>
        <main id="main-content" className="main-content" tabIndex={-1}>
          {demo && (
            <div className="demo-strip">
              <span className="demo-dot" />
              <span>Demostración · Datos ficticios</span>
            </div>
          )}
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                {new Date().toLocaleDateString('es-MX', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              </span>
              <h1>{titles[view][0]}</h1>
              <p>{titles[view][1]}</p>
            </div>
          </div>
          {sessionMessage && <ErrorNotice message={sessionMessage} />}
          {toast && (
            <div className="toast">
              <Success>{toast}</Success>
              <button
                className="icon-button"
                aria-label="Cerrar confirmación"
                onClick={() => setToast('')}
              >
                <X size={18} />
              </button>
            </div>
          )}
          {(!online || error) && (
            <div className="stale-banner" role="status">
              <WifiOff size={21} />
              <span>
                {!online
                  ? 'Sin conexión. Los datos mostrados pueden estar desactualizados. Las operaciones requieren conexión.'
                  : 'No se pudo confirmar el estado actual. Conservamos la última consulta; actualiza antes de realizar cambios.'}
              </span>
            </div>
          )}
          {error && <ErrorNotice message={error} retry={() => void refresh()} />}
          {view === 'patients' ? (
            <>
              <Patients
                key={patientRevision}
                admissions={admissions}
                canCreate={canRegister && actionable}
                onCreate={() => setDialog({ kind: 'patient' })}
                onEdit={(patient) => setDialog({ kind: 'patient', patient })}
                onSelect={(patient) => setDialog({ kind: 'admission', patient })}
                onOpenRecord={(patientId, patientName) =>
                  setDialog({ kind: 'record', patientId, patientName })
                }
              />
              <Admissions
                admissions={admissions}
                loading={loading}
                canDischarge={canDischarge && actionable}
                onEdit={
                  canRegister && actionable
                    ? (admission) => setDialog({ kind: 'admission', admission })
                    : undefined
                }
                onDischarge={(admission) => setDialog({ kind: 'discharge', admission })}
                onOpenRecord={(patientId, patientName) =>
                  setDialog({ kind: 'record', patientId, patientName })
                }
              />
            </>
          ) : view === 'overview' ? (
            <Home
              role={user.role}
              data={data}
              onGo={go}
              onNewPatient={() => setDialog({ kind: 'patient' })}
              onOpenRecord={openRecord}
              onChanged={() => void refresh()}
            />
          ) : view === 'agenda' ? (
            <Agenda canAttend={['admin', 'doctor'].includes(user.role)} onOpenRecord={openRecord} />
          ) : view === 'billing' ? (
            <Billing />
          ) : view === 'reports' ? (
            <Reports />
          ) : view === 'admin' ? (
            <Admin role={user.role} userId={user.id} />
          ) : view === 'triage' ? (
            <TriageQueue
              canWrite={['admin', 'doctor', 'nursing'].includes(user.role)}
              onOpenRecord={(patientId, patientName) =>
                setDialog({ kind: 'record', patientId, patientName })
              }
            />
          ) : view === 'lab' ? (
            <DiagnosticsSection
              canOrder={['admin', 'doctor'].includes(user.role)}
              canResult={['admin', 'lab', 'imaging'].includes(user.role)}
              only={user.role === 'imaging' ? 'radiology' : undefined}
            />
          ) : view === 'pharmacy' ? (
            <PharmacySection
              canPrescribe={['admin', 'doctor'].includes(user.role)}
              canDispense={['admin', 'pharmacy'].includes(user.role)}
            />
          ) : (
            <>
              {critical.length > 0 && (
                <section
                  id="priority-alert"
                  className="priority-alert"
                  aria-label="Ingresos con prioridad crítica"
                >
                  <span className="priority-icon">
                    <AlertTriangle size={23} />
                  </span>
                  <div>
                    <strong>
                      {critical.length === 1
                        ? '1 ingreso con prioridad crítica'
                        : `${critical.length} ingresos con prioridad crítica`}
                    </strong>
                    <p>
                      {critical
                        .map((a) => `${a.patientName} · ${a.bedCode || 'Pendiente de cama'}`)
                        .join(' / ')}
                    </p>
                  </div>
                  <span className="priority-label">Atención prioritaria</span>
                </section>
              )}
              <section className="stats-grid" aria-label="Resumen de camas">
                {[
                  {
                    label: 'Camas disponibles',
                    value: counts.available,
                    status: 'available' as const,
                    Icon: BedDouble,
                    note: 'Preparadas para recibir',
                    color: 'green',
                  },
                  {
                    label: 'Camas ocupadas',
                    value: counts.occupied,
                    status: 'occupied' as const,
                    Icon: Users,
                    note: 'Pacientes hospitalizados',
                    color: 'blue',
                  },
                  {
                    label: 'En limpieza',
                    value: counts.cleaning,
                    status: 'cleaning' as const,
                    Icon: Sparkles,
                    note: 'En preparación',
                    color: 'amber',
                  },
                  {
                    label: 'Ocupación actual',
                    value: `${occupancy}%`,
                    status: 'all' as const,
                    Icon: Activity,
                    note: `${counts.occupied} de ${counts.all} camas`,
                    color: 'neutral',
                  },
                ].map((stat) => (
                  <button
                    className={`stat-card ${stat.color}`}
                    key={stat.label}
                    onClick={() => {
                      setFilter(stat.status);
                      go('beds');
                    }}
                    aria-label={`${stat.label}: ${loading ? 'cargando' : stat.value}. Filtrar camas.`}
                  >
                    <div className="stat-top">
                      <span>{stat.label}</span>
                      <span className="stat-icon">
                        <stat.Icon size={21} />
                      </span>
                    </div>
                    <strong className="stat-value">{loading ? '—' : stat.value}</strong>
                    <span className="stat-note">
                      {stat.status === 'available' ? (
                        <CheckCircle2 size={16} />
                      ) : stat.status === 'cleaning' ? (
                        <Clock3 size={16} />
                      ) : (
                        <ArrowDownRight size={16} />
                      )}{' '}
                      {stat.note}
                    </span>
                  </button>
                ))}
              </section>
              <section className="panel bed-panel">
                <div className="section-title">
                  <div>
                    <div className="title-with-tag">
                      <h2>Estado de camas</h2>
                      <span className="neutral-badge">{counts.all} camas</span>
                    </div>
                    <p>Una vista compartida para coordinar mejor.</p>
                  </div>
                  <div className="update-tools">
                    <span>
                      {data ? `Última consulta ${time(data.updatedAt)}` : 'Esperando información'}
                    </span>
                    <button
                      className="icon-button"
                      disabled={refreshing || !online}
                      aria-label="Actualizar camas"
                      onClick={() => void refresh()}
                    >
                      <RefreshCw size={19} className={refreshing ? 'spin' : ''} />
                    </button>
                  </div>
                </div>
                <div className="bed-toolbar">
                  <div className="filter-tabs" role="group" aria-label="Filtrar camas por estado">
                    {(['all', 'available', 'occupied', 'cleaning', 'reserved'] as const).map(
                      (status) => (
                        <button
                          key={status}
                          aria-pressed={filter === status}
                          className={filter === status ? 'selected' : ''}
                          onClick={() => setFilter(status)}
                        >
                          {status === 'all'
                            ? 'Todas'
                            : status === 'available'
                              ? 'Disponibles'
                              : BED_LABELS[status]}
                          <span>{counts[status]}</span>
                        </button>
                      ),
                    )}
                  </div>
                  <label className="area-select">
                    <Building2 size={18} />
                    <select
                      aria-label="Filtrar por servicio"
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                    >
                      <option value="all">Todos los servicios</option>
                      {areas.map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="search-box bed-search">
                  <Search size={19} />
                  <input
                    aria-label="Buscar cama o paciente"
                    placeholder="Buscar cama o paciente…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                {loading ? (
                  <Skeleton />
                ) : !beds.length ? (
                  <Empty title="Sin camas registradas aún">
                    Solicita a administración configurar el catálogo de camas.
                  </Empty>
                ) : !filtered.length ? (
                  <Empty title="No hay camas con estos filtros">
                    Prueba otro servicio o estado.
                    <button
                      className="button secondary"
                      onClick={() => {
                        setFilter('all');
                        setArea('all');
                        setSearch('');
                      }}
                    >
                      Restablecer filtros
                    </button>
                  </Empty>
                ) : (
                  <div className="bed-grid">
                    {filtered.map((bed) => (
                      <BedCard
                        key={bed.id}
                        bed={bed}
                        pending={pendingBed === bed.id}
                        canAssign={canAssign && actionable}
                        canClean={canClean && actionable}
                        canDischarge={canDischarge && actionable}
                        onReserve={() => setDialog({ kind: 'reserve', bed })}
                        onAction={(action) => setDialog({ kind: 'bed', bed, action })}
                        onDischarge={() => {
                          const admission = admissions.find((a) => a.id === bed.admissionId);
                          if (admission) setDialog({ kind: 'discharge', admission });
                        }}
                        onOpenRecord={
                          bed.status === 'occupied' && bed.admissionId
                            ? () => {
                                const admission = admissions.find((a) => a.id === bed.admissionId);
                                if (admission) {
                                  setDialog({
                                    kind: 'record',
                                    patientId: admission.patientId,
                                    patientName: admission.patientName,
                                  });
                                }
                              }
                            : undefined
                        }
                      />
                    ))}
                  </div>
                )}
                <div className="bed-legend">
                  <span>
                    <span className="legend-dot green" />
                    Disponible
                  </span>
                  <span>
                    <span className="legend-dot blue" />
                    Ocupación normal
                  </span>
                  <span>
                    <span className="legend-dot amber" />
                    En preparación
                  </span>
                  <span>
                    <span className="legend-dot red" />
                    Prioridad crítica
                  </span>
                </div>
              </section>
            </>
          )}
          <footer className="page-footer">
            <span>Hsmart · Información que conecta el cuidado</span>
            <span>
              <ShieldCheck size={16} />
              Acceso por rol
            </span>
          </footer>
        </main>
      </div>
      {dialog?.kind === 'patient' && (
        <PatientForm
          patient={dialog.patient}
          onClose={() => setDialog(null)}
          onSaved={(patient) => {
            setPatientRevision((v) => v + 1);
            void refresh();
            if (dialog.patient) {
              setToast('Datos del paciente actualizados correctamente.');
              setDialog(null);
            } else {
              setToast('Paciente registrado correctamente.');
              setDialog({ kind: 'admission', patient });
            }
          }}
        />
      )}
      {dialog?.kind === 'admission' && (
        <AdmissionForm
          patient={dialog.patient}
          admission={dialog.admission}
          onClose={() => setDialog(null)}
          onSaved={() =>
            saved(
              dialog.admission
                ? 'Ingreso actualizado correctamente.'
                : 'Ingreso registrado correctamente. Puedes asignar una cama disponible.',
            )
          }
        />
      )}
      {dialog?.kind === 'bed' && data && (
        <BedAction
          bed={dialog.bed}
          action={dialog.action}
          data={data}
          onClose={() => setDialog(null)}
          onSaved={() =>
            saved(
              dialog.action === 'assign'
                ? 'Cama asignada correctamente.'
                : dialog.action === 'start'
                  ? 'Inicio de limpieza registrado.'
                  : 'Preparación confirmada. La cama está disponible.',
            )
          }
          onPending={(pending) => setPendingBed(pending ? dialog.bed.id : null)}
        />
      )}
      {dialog?.kind === 'discharge' && (
        <DischargeForm
          admission={dialog.admission}
          onClose={() => setDialog(null)}
          onSaved={() => saved('Alta registrada correctamente.')}
        />
      )}
      {dialog?.kind === 'record' && (
        <ClinicalRecord
          patientId={dialog.patientId}
          patientName={dialog.patientName}
          canWrite={['admin', 'doctor', 'nursing', 'admission'].includes(user.role)}
          role={user.role}
          onClose={() => {
            setDialog(null);
            void refresh();
          }}
        />
      )}
      {dialog?.kind === 'reserve' && (
        <ReserveForm
          bed={dialog.bed}
          onClose={() => setDialog(null)}
          onSaved={() =>
            saved(dialog.bed.status === 'reserved' ? 'Reserva liberada.' : 'Cama reservada.')
          }
        />
      )}
      {dialog?.kind === 'alerts' && (
        <AlertsModal
          alerts={alerts}
          onOpenRecord={openRecord}
          onChanged={() => void refresh()}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
function BedCard({
  bed,
  pending,
  canAssign,
  canClean,
  canDischarge,
  onAction,
  onReserve,
  onDischarge,
  onOpenRecord,
}: {
  onReserve: () => void;
  bed: Bed;
  pending: boolean;
  canAssign: boolean;
  canClean: boolean;
  canDischarge: boolean;
  onAction: (action: 'assign' | 'start' | 'complete') => void;
  onDischarge: () => void;
  onOpenRecord?: () => void;
}) {
  const style = bed.critical ? 'critical' : bed.status;
  return (
    <article
      className={`bed-card ${style} ${pending ? 'pending' : ''}`}
      aria-label={`Cama ${bed.code}, ${BED_LABELS[bed.status]}`}
    >
      <div className="bed-card-top">
        <span className="bed-number">
          <BedDouble size={24} />
          <strong>{bed.code}</strong>
        </span>
        <span className={`status-pill ${style}`}>
          {bed.critical ? (
            <AlertTriangle size={15} />
          ) : bed.status === 'available' ? (
            <CheckCircle2 size={15} />
          ) : bed.status === 'cleaning' ? (
            <Sparkles size={15} />
          ) : (
            <span className="status-dot" />
          )}
          {bed.critical ? 'Crítica' : BED_LABELS[bed.status]}
        </span>
      </div>
      <p className="bed-area">
        {bed.area} <span>· {bed.floor === 0 ? 'PB' : `Piso ${bed.floor}`}</span>
      </p>
      <div className="bed-body">
        {bed.status === 'occupied' ? (
          <>
            <strong className="patient-name">{bed.patientName || 'Cama ocupada'}</strong>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                flexWrap: 'wrap',
                marginTop: 2,
              }}
            >
              <span>
                {bed.recordNumber
                  ? `Expediente ${record(bed.recordNumber)}`
                  : 'Información clínica restringida'}
              </span>
              {onOpenRecord && (
                <button
                  type="button"
                  className="button secondary"
                  style={{ padding: '2px 8px', fontSize: '0.78rem', minHeight: 28, gap: 4 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenRecord();
                  }}
                >
                  <Stethoscope size={13} />
                  Expediente
                </button>
              )}
            </div>
          </>
        ) : bed.status === 'available' ? (
          <>
            <strong>Lista para recibir</strong>
            <span>Limpieza y preparación completas</span>
          </>
        ) : bed.status === 'reserved' ? (
          <>
            <strong>{bed.reservedForName || 'Cama reservada'}</strong>
            <span>Reservada para su ingreso</span>
          </>
        ) : (
          <>
            <strong>{bed.cleaningStartedAt ? 'Limpieza en curso' : 'Pendiente de limpieza'}</strong>
            <span>
              {bed.cleaningStartedAt
                ? `Iniciada a las ${time(bed.cleaningStartedAt)}`
                : 'En espera del equipo de limpieza'}
            </span>
          </>
        )}
      </div>
      <div className="bed-card-footer">
        {pending ? (
          <span className="pending-label" role="status">
            <Spinner />
            Pendiente de confirmación
          </span>
        ) : bed.status === 'available' && canAssign ? (
          <>
            <button className="bed-action" onClick={() => onAction('assign')}>
              Asignar cama
              <Plus size={18} />
            </button>
            <button className="text-button" onClick={onReserve}>
              Reservar
            </button>
          </>
        ) : bed.status === 'reserved' && canAssign ? (
          <>
            <button className="bed-action" onClick={() => onAction('assign')}>
              Ingresar paciente
              <ArrowRight size={18} />
            </button>
            <button className="text-button" onClick={onReserve}>
              Liberar
            </button>
          </>
        ) : bed.status === 'cleaning' && canClean ? (
          <button
            className="bed-action"
            onClick={() => onAction(bed.cleaningStartedAt ? 'complete' : 'start')}
          >
            {bed.cleaningStartedAt ? 'Confirmar preparación' : 'Iniciar limpieza'}
            <ArrowRight size={18} />
          </button>
        ) : bed.status === 'occupied' && canDischarge ? (
          <button className="bed-action" onClick={onDischarge}>
            Registrar alta
            <ArrowRight size={18} />
          </button>
        ) : (
          <span className="bed-readonly">
            <Clock3 size={16} />
            Actualizada {time(bed.updatedAt)}
          </span>
        )}
      </div>
    </article>
  );
}
function Admissions({
  admissions,
  loading,
  canDischarge,
  onEdit,
  onDischarge,
  onOpenRecord,
}: {
  admissions: Admission[];
  loading: boolean;
  canDischarge: boolean;
  onEdit?: (admission: Admission) => void;
  onDischarge: (admission: Admission) => void;
  onOpenRecord?: (patientId: string, patientName: string) => void;
}) {
  return (
    <section className="panel admissions-panel">
      <div className="section-title">
        <div>
          <h2>Ingresos activos</h2>
          <p>Pacientes con atención en curso.</p>
        </div>
        <ClipboardList size={23} />
      </div>
      {loading ? (
        <div className="loading-line">
          <Spinner />
          Cargando ingresos…
        </div>
      ) : !admissions.length ? (
        <Empty title="Sin ingresos activos">Busca un paciente para registrar su ingreso.</Empty>
      ) : (
        <div className="admission-list">
          {admissions.map((a) => (
            <article className="admission-row" key={a.id}>
              <div>
                <strong>{a.patientName}</strong>
                <span>
                  Exp. {record(a.recordNumber)} · {a.service}
                </span>
              </div>
              <span
                className={`status-pill ${a.critical ? 'critical' : a.bedCode ? 'occupied' : 'cleaning'}`}
              >
                {a.critical && <AlertTriangle size={16} />}{' '}
                {a.bedCode || (a.type === 'outpatient' ? 'Consulta externa' : 'Pendiente de cama')}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                {onEdit && (
                  <button className="button secondary" style={{ gap: 6 }} onClick={() => onEdit(a)}>
                    <Edit3 size={16} />
                    Editar
                  </button>
                )}
                {onOpenRecord && (
                  <button
                    className="button secondary"
                    style={{ gap: 6 }}
                    onClick={() => onOpenRecord(a.patientId, a.patientName)}
                  >
                    <Stethoscope size={16} />
                    Expediente
                  </button>
                )}
                {canDischarge && (
                  <button className="button secondary" onClick={() => onDischarge(a)}>
                    Registrar alta<span className="sr-only"> de {a.patientName}</span>
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
