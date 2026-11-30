import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Edit3, Search, Stethoscope } from 'lucide-react';
import type { Admission, Bed, Patient, Snapshot } from '@hsmart/contracts';
import { api, newKey, post, put, RequestError } from './api';
import { ROOMS, useDoctors } from './agenda';
import { PatientPicker } from './ui';
import { Empty, ErrorNotice, FieldError, Modal, Spinner, SubmitButton } from './components';

function useMutation() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const attempt = useRef({ signature: '', key: '' });
  async function run<T>(
    path: string,
    body: unknown,
    onSuccess: (result: T) => void | Promise<void>,
    method: 'POST' | 'PUT' = 'POST',
  ) {
    if (busy) return;
    const signature = JSON.stringify({ method, path, body });
    if (attempt.current.signature !== signature) attempt.current = { signature, key: newKey() };
    setBusy(true);
    setError('');
    try {
      const result =
        method === 'PUT'
          ? await put<T>(path, body, attempt.current.key)
          : await post<T>(path, body, attempt.current.key);
      await onSuccess(result);
    } catch (e) {
      const err = e as RequestError;
      setError(
        err.message +
          (err.status === 0
            ? ' Si el envío alcanzó el servidor, reintentar esta misma solicitud no lo duplicará.'
            : ''),
      );
      if (err.details?.fields) setFields(err.details.fields);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, fields, setFields, run };
}
export function PatientForm({
  patient,
  onClose,
  onSaved,
}: {
  patient?: Patient;
  onClose: () => void;
  onSaved: (p: Patient) => void;
}) {
  const [form, setForm] = useState({
    givenName: patient?.givenName || '',
    familyName: patient?.familyName || '',
    birthDate: patient?.birthDate || '',
    provisional: patient?.provisional || false,
    sex: patient?.sex || '',
    bloodType: patient?.bloodType || '',
    phone: patient?.phone || '',
    emergencyContact: patient?.emergencyContact || '',
    insurer: patient?.insurer || '',
    policyNumber: patient?.policyNumber || '',
  });
  const mutation = useMutation();
  const validate = (name: string) => {
    let message = '';
    if (name === 'givenName' && !form.givenName.trim())
      message = 'Escribe el nombre o un identificador provisional.';
    if (name === 'familyName' && !form.provisional && !form.familyName.trim())
      message = 'Escribe los apellidos.';
    if (
      name === 'birthDate' &&
      form.birthDate &&
      (form.birthDate > new Date().toISOString().slice(0, 10) || form.birthDate < '1880-01-01')
    )
      message = 'Revisa la fecha de nacimiento.';
    return message;
  };
  const blur = (name: string) => mutation.setFields((old) => ({ ...old, [name]: validate(name) }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errors = Object.fromEntries(
      ['givenName', 'familyName', 'birthDate'].map((name) => [name, validate(name)]),
    );
    mutation.setFields(errors);
    if (Object.values(errors).some(Boolean)) {
      document.getElementById(Object.keys(errors).find((k) => errors[k])!)?.focus();
      return;
    }
    void mutation.run<Patient>(
      patient ? `/patients/${patient.id}` : '/patients',
      Object.assign({}, form, {
        birthDate: form.birthDate || null,
        sex: form.sex || null,
        bloodType: form.bloodType || null,
      }),
      onSaved,
      patient ? 'PUT' : 'POST',
    );
  };
  return (
    <Modal
      title={patient ? 'Modificar paciente' : 'Registrar paciente'}
      description={
        patient
          ? 'Actualiza los datos personales del expediente.'
          : 'Crea un expediente. Después podrás registrar su ingreso.'
      }
      onClose={onClose}
      busy={mutation.busy}
    >
      <form onSubmit={submit} noValidate>
        <label className="check-row">
          <input
            type="checkbox"
            checked={form.provisional}
            onChange={(e) => {
              setForm({ ...form, provisional: e.target.checked });
              mutation.setFields({});
            }}
          />
          <span>
            <strong>Identidad provisional</strong>
            <span>Para pacientes que aún no pueden identificarse.</span>
          </span>
        </label>
        <div className="form-grid">
          {(['givenName', 'familyName', 'birthDate'] as const).map((name) => (
            <label key={name} className={name === 'birthDate' ? 'span-full' : ''} htmlFor={name}>
              {name === 'givenName'
                ? form.provisional
                  ? 'Identificador provisional *'
                  : 'Nombre(s) *'
                : name === 'familyName'
                  ? `Apellidos${form.provisional ? ' (opcional)' : ' *'}`
                  : 'Fecha de nacimiento (opcional)'}
              <input
                id={name}
                type={name === 'birthDate' ? 'date' : 'text'}
                maxLength={100}
                max={name === 'birthDate' ? new Date().toISOString().slice(0, 10) : undefined}
                value={form[name]}
                autoComplete={
                  name === 'givenName'
                    ? 'given-name'
                    : name === 'familyName'
                      ? 'family-name'
                      : 'bday'
                }
                onChange={(e) => setForm({ ...form, [name]: e.target.value })}
                onBlur={() => blur(name)}
                aria-invalid={!!mutation.fields[name]}
                aria-describedby={mutation.fields[name] ? `${name}-error` : undefined}
              />
              <FieldError name={name} errors={mutation.fields} />
            </label>
          ))}
        </div>
        <details className="more-fields" open={!!patient}>
          <summary>Más datos: contacto, sangre y seguro (opcional)</summary>
          <div className="form-grid">
            <label>
              Sexo
              <select
                value={form.sex}
                onChange={(e) => setForm({ ...form, sex: e.target.value as typeof form.sex })}
              >
                <option value="">Sin registrar</option>
                <option value="female">Femenino</option>
                <option value="male">Masculino</option>
                <option value="other">Otro</option>
              </select>
            </label>
            <label>
              Tipo de sangre
              <select
                value={form.bloodType}
                onChange={(e) => setForm({ ...form, bloodType: e.target.value })}
              >
                <option value="">Sin registrar</option>
                {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {(
              [
                ['phone', 'Teléfono', 40],
                ['emergencyContact', 'Contacto de emergencia', 200],
                ['insurer', 'Aseguradora', 120],
                ['policyNumber', 'Número de póliza', 80],
              ] as const
            ).map(([name, label, max]) => (
              <label key={name}>
                {label}
                <input
                  value={form[name]}
                  maxLength={max}
                  onChange={(e) => setForm({ ...form, [name]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </details>
        <p className="form-hint">
          Los campos con * son obligatorios. Busca primero al paciente para evitar expedientes
          duplicados.
        </p>
        {mutation.error && <ErrorNotice message={mutation.error} />}
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            onClick={onClose}
            disabled={mutation.busy}
          >
            Cancelar
          </button>
          <SubmitButton busy={mutation.busy}>
            {patient ? 'Guardar cambios' : 'Registrar paciente'}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
export function AdmissionForm({
  patient,
  admission,
  onClose,
  onSaved,
}: {
  patient?: Patient;
  admission?: Admission;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState<string>(admission?.type || 'hospitalization'),
    [service, setService] = useState<string>(admission?.service || 'Medicina interna'),
    [critical, setCritical] = useState<boolean>(admission?.critical || false);
  const mutation = useMutation();
  const displayName = patient
    ? `${patient.givenName} ${patient.familyName}`
    : admission?.patientName || '';
  const displayRecord = patient ? patient.recordNumber : admission?.recordNumber || 0;
  return (
    <Modal
      title={admission ? 'Modificar ingreso' : 'Registrar ingreso'}
      description={
        admission
          ? 'Actualiza el tipo de atención, servicio o prioridad del ingreso activo.'
          : 'Confirma la identidad del paciente y el servicio que lo recibirá.'
      }
      onClose={onClose}
      busy={mutation.busy}
    >
      <div className="patient-identity">
        <strong>{displayName}</strong>
        <span>
          Expediente {String(displayRecord).padStart(6, '0')}
          {patient?.provisional ? ' · Identidad provisional' : ''}
        </span>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (admission) {
            void mutation.run(
              `/admissions/${admission.id}`,
              { type, service, critical },
              onSaved,
              'PUT',
            );
          } else if (patient) {
            void mutation.run(
              '/admissions',
              { patientId: patient.id, type, service, critical },
              onSaved,
            );
          }
        }}
      >
        <div className="form-grid">
          <label>
            Tipo de ingreso
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="hospitalization">Hospitalización</option>
              <option value="emergency">Urgencias</option>
              <option value="outpatient">Consulta externa</option>
            </select>
          </label>
          <label>
            Servicio
            <select value={service} onChange={(e) => setService(e.target.value)}>
              {['Medicina interna', 'Cirugía general', 'Urgencias', 'Pediatría'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={critical}
            onChange={(e) => setCritical(e.target.checked)}
          />
          <span>
            <strong>Prioridad crítica comunicada por el equipo clínico</strong>
            <span>Destaca este ingreso en el tablero. No sustituye una evaluación de triage.</span>
          </span>
        </label>
        {mutation.error && <ErrorNotice message={mutation.error} />}
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            onClick={onClose}
            disabled={mutation.busy}
          >
            Cancelar
          </button>
          <SubmitButton busy={mutation.busy}>
            {admission ? 'Guardar cambios' : 'Confirmar ingreso'}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
export function BedAction({
  bed,
  action,
  data,
  onClose,
  onSaved,
  onPending,
}: {
  bed: Bed;
  action: 'assign' | 'start' | 'complete';
  data: Snapshot;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onPending: (pending: boolean) => void;
}) {
  const [patients, setPatients] = useState<Patient[]>([]);
  useEffect(() => {
    if (action !== 'assign') return;
    api<Patient[]>('/patients')
      .then(setPatients)
      .catch(() => {});
  }, [action]);

  const unbeddedAdmissions = data.admissions.filter((a) => !a.bedCode);
  const beddedAdmissions = data.admissions.filter((a) => !!a.bedCode);
  const admittedPatientIds = new Set(data.admissions.map((a) => a.patientId));
  const extraPatients = patients.filter((p) => !admittedPatientIds.has(p.id));

  const allOptions = [
    ...unbeddedAdmissions.map((a) => ({
      id: a.id,
      label: `${a.patientName} · Exp. ${String(a.recordNumber).padStart(6, '0')} (Sin cama · ${a.service})`,
    })),
    ...extraPatients.map((p) => ({
      id: p.id,
      label: `${p.givenName} ${p.familyName} · Exp. ${String(p.recordNumber).padStart(6, '0')} (Ingreso directo)`,
    })),
    ...beddedAdmissions.map((a) => ({
      id: a.id,
      label: `${a.patientName} · Exp. ${String(a.recordNumber).padStart(6, '0')} (Trasladar desde ${a.bedCode})`,
    })),
  ];

  // A reserved bed offers only the patient it was reserved for.
  const reservedOption = data.admissions.find((a) => a.patientId === bed.reservedFor);
  const options = bed.reservedFor
    ? [{ id: reservedOption?.id || bed.reservedFor, label: bed.reservedForName || 'Paciente' }]
    : allOptions;

  const [admissionId, setAdmissionId] = useState(options[0]?.id || '');
  useEffect(() => {
    if (!admissionId && options.length > 0) {
      setAdmissionId(options[0].id);
    }
  }, [options, admissionId]);

  const mutation = useMutation();
  const labels = {
    assign: 'Asignar cama',
    start: 'Iniciar limpieza',
    complete: 'Confirmar cama preparada',
  };
  return (
    <Modal
      title={`${labels[action]} · ${bed.code}`}
      description={
        action === 'assign'
          ? 'Verifica paciente, expediente y cama antes de confirmar.'
          : 'La disponibilidad se actualizará para todas las áreas del hospital.'
      }
      onClose={onClose}
      busy={mutation.busy}
    >
      {action === 'assign' && !options.length ? (
        <Empty title="Sin pacientes registrados">
          Registra primero un paciente en el directorio de admisión.
        </Empty>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onPending(true);
            const path =
              action === 'assign' ? `/beds/${bed.id}/assign` : `/beds/${bed.id}/cleaning/${action}`;
            void mutation
              .run(
                path,
                action === 'assign'
                  ? { admissionId, version: bed.version }
                  : { version: bed.version },
                onSaved,
              )
              .finally(() => onPending(false));
          }}
        >
          <div className="patient-identity">
            <strong>{bed.code}</strong>
            <span>
              {bed.area} · {bed.floor === 0 ? 'Planta baja' : `Piso ${bed.floor}`}
            </span>
          </div>
          {action === 'assign' ? (
            <label>
              Paciente a asignar
              <select value={admissionId} onChange={(e) => setAdmissionId(e.target.value)} required>
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="form-hint">
              {action === 'complete'
                ? 'Confirma que la limpieza y preparación finalizaron. La cama quedará disponible para una nueva asignación.'
                : 'La cama permanecerá fuera de disponibilidad hasta que se confirme su preparación.'}
            </p>
          )}
          {mutation.error && <ErrorNotice message={mutation.error} />}
          <div className="dialog-actions">
            <button
              type="button"
              className="button secondary"
              disabled={mutation.busy}
              onClick={onClose}
            >
              Cancelar
            </button>
            <SubmitButton busy={mutation.busy}>{labels[action]}</SubmitButton>
          </div>
        </form>
      )}
    </Modal>
  );
}
export function DischargeForm({
  admission,
  onClose,
  onSaved,
}: {
  admission: Admission;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const mutation = useMutation();
  const doctors = useDoctors() || [];
  const [summary, setSummary] = useState('');
  const [follow, setFollow] = useState({ startsAt: '', doctorId: '', room: ROOMS[0] });
  return (
    <Modal
      title="Registrar alta"
      description="Confirma que el alta fue autorizada por el equipo responsable."
      onClose={onClose}
      busy={mutation.busy}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void mutation.run(
            `/admissions/${admission.id}/discharge`,
            {
              summary: summary.trim() || null,
              followUp: follow.startsAt
                ? {
                    ...follow,
                    doctorId: follow.doctorId || doctors[0]?.value,
                    startsAt: new Date(follow.startsAt).toISOString(),
                  }
                : null,
            },
            onSaved,
          );
        }}
      >
        <div className="patient-identity">
          <strong>{admission.patientName}</strong>
          <span>
            Expediente {String(admission.recordNumber).padStart(6, '0')} ·{' '}
            {admission.bedCode || 'Sin cama asignada'}
          </span>
        </div>
        <p>
          {admission.bedCode
            ? 'La cama pasará a limpieza y estará disponible únicamente después de confirmar su preparación.'
            : 'El ingreso se cerrará y permanecerá registrado en la base de datos.'}
        </p>
        <label>
          Resumen de alta e indicaciones (opcional)
          <textarea
            rows={4}
            className="clinical-textarea"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </label>
        <details className="more-fields">
          <summary>Programar cita de seguimiento (opcional)</summary>
          <div className="form-grid">
            <label>
              Fecha y hora
              <input
                type="datetime-local"
                value={follow.startsAt}
                onChange={(e) => setFollow({ ...follow, startsAt: e.target.value })}
              />
            </label>
            <label>
              Médico
              <select
                value={follow.doctorId || doctors[0]?.value || ''}
                onChange={(e) => setFollow({ ...follow, doctorId: e.target.value })}
              >
                {doctors.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Consultorio
              <select
                value={follow.room}
                onChange={(e) => setFollow({ ...follow, room: e.target.value })}
              >
                {ROOMS.slice(0, 3).map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
          </div>
        </details>
        {mutation.error && <ErrorNotice message={mutation.error} />}
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            disabled={mutation.busy}
            onClick={onClose}
          >
            Cancelar
          </button>
          <SubmitButton busy={mutation.busy}>Confirmar alta</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
export function ReserveForm({
  bed,
  onClose,
  onSaved,
}: {
  bed: Bed;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [patient, setPatient] = useState<Patient | null>(null);
  const mutation = useMutation();
  const release = bed.status === 'reserved';
  return (
    <Modal
      title={`${release ? 'Liberar' : 'Reservar'} cama ${bed.code}`}
      description={
        release
          ? `Está reservada para ${bed.reservedForName}.`
          : 'Solo el paciente elegido podrá ocuparla.'
      }
      onClose={onClose}
      busy={mutation.busy}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void mutation.run(
            `/beds/${bed.id}/reserve`,
            { patientId: release ? null : patient?.id },
            onSaved,
          );
        }}
      >
        {!release && <PatientPicker value={patient} onChange={setPatient} />}
        {mutation.error && <ErrorNotice message={mutation.error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose}>
            Cancelar
          </button>
          {(release || patient) && (
            <SubmitButton busy={mutation.busy}>
              {release ? 'Liberar reserva' : 'Reservar cama'}
            </SubmitButton>
          )}
        </div>
      </form>
    </Modal>
  );
}
type AdmissionFilter = 'all' | 'active' | 'inactive';
const ADMISSION_FILTERS: { id: AdmissionFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'active', label: 'Con ingreso activo' },
  { id: 'inactive', label: 'Sin ingreso activo' },
];

export function Patients({
  admissions,
  onSelect,
  onCreate,
  onEdit,
  canCreate,
  onOpenRecord,
}: {
  admissions: Admission[];
  onSelect: (patient: Patient) => void;
  onCreate: () => void;
  onEdit?: (patient: Patient) => void;
  canCreate: boolean;
  onOpenRecord?: (patientId: string, patientName: string) => void;
}) {
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState<AdmissionFilter>('all'),
    [patients, setPatients] = useState<Patient[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  // Active admissions arrive through the realtime snapshot, so the labels stay current.
  const activeByPatient = new Map(admissions.map((a) => [a.patientId, a]));
  const activeKey = admissions
    .map((a) => a.patientId)
    .sort()
    .join(',');
  // While filtering, reload when an admission starts or ends so the list stays correct.
  const reloadKey = filter === 'all' ? '' : activeKey;
  const visible = patients.filter((p) =>
    filter === 'all'
      ? true
      : filter === 'active'
        ? activeByPatient.has(p.id)
        : !activeByPatient.has(p.id),
  );
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ search });
      if (filter !== 'all') params.set('admission', filter);
      api<Patient[]>(`/patients?${params}`, {
        signal: controller.signal,
      })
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
  }, [search, filter, reloadKey, retry]);
  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h2>Directorio de pacientes</h2>
          <p>Busca antes de crear un nuevo expediente.</p>
        </div>
        {canCreate && (
          <button className="button primary" onClick={onCreate}>
            Registrar paciente
          </button>
        )}
      </div>
      <label className="search-box">
        <Search size={20} aria-hidden="true" />
        <input
          aria-label="Buscar paciente por nombre o expediente"
          placeholder="Buscar por nombre o expediente"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div
        className="filter-tabs patient-filter"
        role="group"
        aria-label="Filtrar pacientes por ingreso"
      >
        {ADMISSION_FILTERS.map((f) => (
          <button
            key={f.id}
            aria-pressed={filter === f.id}
            className={filter === f.id ? 'selected' : ''}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {loading ? (
        <div className="loading-line" role="status">
          <Spinner />
          Buscando pacientes…
        </div>
      ) : error ? (
        <ErrorNotice message={error} retry={() => setRetry(retry + 1)} />
      ) : !visible.length ? (
        <Empty
          title={
            search || filter !== 'all'
              ? 'No encontramos coincidencias'
              : 'Sin pacientes registrados'
          }
        >
          {filter === 'active'
            ? 'Ningún paciente de la búsqueda tiene un ingreso activo.'
            : filter === 'inactive'
              ? 'Todos los pacientes de la búsqueda tienen un ingreso activo.'
              : 'Prueba con otro nombre o registra un nuevo paciente.'}
        </Empty>
      ) : (
        <div className="patient-list">
          {visible.map((p) => {
            const active = activeByPatient.get(p.id);
            return (
              <div className="patient-row" key={p.id}>
                <span className="avatar" aria-hidden="true">
                  {p.givenName[0]}
                  {p.familyName[0] || ''}
                </span>
                <div className="patient-info">
                  <strong>
                    {p.givenName} {p.familyName}
                  </strong>
                  <span>
                    Exp. {String(p.recordNumber).padStart(6, '0')} ·{' '}
                    {p.provisional
                      ? 'Identidad provisional'
                      : p.birthDate
                        ? `Nacimiento: ${p.birthDate.split('-').reverse().join('/')}`
                        : 'Nacimiento sin registrar'}
                  </span>
                  {active ? (
                    <span className="status-pill occupied patient-status">
                      Ingreso activo · {active.service}
                      {active.bedCode ? ` · Cama ${active.bedCode}` : ' · Sin cama'}
                    </span>
                  ) : (
                    <span className="status-pill patient-status no-admission">
                      Sin ingreso activo
                    </span>
                  )}
                </div>
                <div className="patient-actions">
                  {canCreate && onEdit && (
                    <button
                      className="button secondary"
                      style={{ gap: 6 }}
                      onClick={() => onEdit(p)}
                    >
                      <Edit3 size={16} />
                      Editar
                    </button>
                  )}
                  {onOpenRecord && (
                    <button
                      className="button secondary"
                      style={{ gap: 6 }}
                      onClick={() => onOpenRecord(p.id, `${p.givenName} ${p.familyName}`)}
                    >
                      <Stethoscope size={16} />
                      Expediente
                    </button>
                  )}
                  {canCreate && !active && (
                    <button className="button primary" onClick={() => onSelect(p)}>
                      Registrar ingreso
                      <span className="sr-only">
                        {' '}
                        de {p.givenName} {p.familyName}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
