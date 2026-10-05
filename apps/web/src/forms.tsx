import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Search } from 'lucide-react';
import type { Admission, Bed, Patient, Snapshot } from '@hsmart/contracts';
import { api, post, RequestError } from './api';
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
  ) {
    if (busy) return;
    const signature = JSON.stringify({ path, body });
    if (attempt.current.signature !== signature)
      attempt.current = { signature, key: crypto.randomUUID() };
    setBusy(true);
    setError('');
    try {
      const result = await post<T>(path, body, attempt.current.key);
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
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (p: Patient) => void;
}) {
  const [form, setForm] = useState({
    givenName: '',
    familyName: '',
    birthDate: '',
    provisional: false,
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
      '/patients',
      { ...form, birthDate: form.birthDate || null },
      onSaved,
    );
  };
  return (
    <Modal
      title="Registrar paciente"
      description="Crea un expediente. Después podrás registrar su ingreso."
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
          <SubmitButton busy={mutation.busy}>Registrar paciente</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
export function AdmissionForm({
  patient,
  onClose,
  onSaved,
}: {
  patient: Patient;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState('hospitalization'),
    [service, setService] = useState('Medicina interna'),
    [critical, setCritical] = useState(false);
  const mutation = useMutation();
  return (
    <Modal
      title="Registrar ingreso"
      description="Confirma la identidad del paciente y el servicio que lo recibirá."
      onClose={onClose}
      busy={mutation.busy}
    >
      <div className="patient-identity">
        <strong>
          {patient.givenName} {patient.familyName}
        </strong>
        <span>
          Expediente {String(patient.recordNumber).padStart(6, '0')}
          {patient.provisional ? ' · Identidad provisional' : ''}
        </span>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void mutation.run(
            '/admissions',
            { patientId: patient.id, type, service, critical },
            onSaved,
          );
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
          <SubmitButton busy={mutation.busy}>Confirmar ingreso</SubmitButton>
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
  const eligible = data.admissions.filter((a) => !a.bedCode && a.type !== 'outpatient');
  const [admissionId, setAdmissionId] = useState(eligible[0]?.id || '');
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
      {action === 'assign' && !eligible.length ? (
        <Empty title="Sin ingresos pendientes de cama">
          Registra primero un ingreso de hospitalización o urgencias.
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
              Paciente con ingreso activo
              <select value={admissionId} onChange={(e) => setAdmissionId(e.target.value)} required>
                {eligible.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.patientName} · Exp. {a.recordNumber}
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
          void mutation.run(`/admissions/${admission.id}/discharge`, {}, onSaved);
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
export function Patients({
  onSelect,
  onCreate,
  canCreate,
}: {
  onSelect: (patient: Patient) => void;
  onCreate: () => void;
  canCreate: boolean;
}) {
  const [search, setSearch] = useState(''),
    [patients, setPatients] = useState<Patient[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      api<Patient[]>(`/patients?search=${encodeURIComponent(search)}`, {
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
  }, [search, retry]);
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
      {loading ? (
        <div className="loading-line" role="status">
          <Spinner />
          Buscando pacientes…
        </div>
      ) : error ? (
        <ErrorNotice message={error} retry={() => setRetry(retry + 1)} />
      ) : !patients.length ? (
        <Empty title={search ? 'No encontramos coincidencias' : 'Sin pacientes registrados'}>
          Prueba con otro nombre o registra un nuevo paciente.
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
                  Exp. {String(p.recordNumber).padStart(6, '0')} ·{' '}
                  {p.provisional
                    ? 'Identidad provisional'
                    : p.birthDate
                      ? `Nacimiento: ${p.birthDate.split('-').reverse().join('/')}`
                      : 'Nacimiento sin registrar'}
                </span>
              </div>
              {canCreate && (
                <button className="button secondary" onClick={() => onSelect(p)}>
                  Registrar ingreso
                  <span className="sr-only">
                    {' '}
                    de {p.givenName} {p.familyName}
                  </span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
