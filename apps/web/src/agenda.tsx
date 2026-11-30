import { useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Appointment, AppointmentStatus, Patient } from '@hsmart/contracts';
import { APPOINTMENT_KIND_LABELS, APPOINTMENT_STATUS_LABELS } from '@hsmart/contracts';
import { newKey, post, put } from './api';
import { Empty, ErrorNotice, Modal } from './components';
import { FormModal, Loading, PatientPicker, localDay, record, useAction, useLoad } from './ui';

const PILL: Record<AppointmentStatus, string> = {
  scheduled: 'occupied',
  arrived: 'cleaning',
  done: 'available',
  cancelled: 'no-admission',
  no_show: 'critical',
};
export function Agenda({
  canAttend,
  onOpenRecord,
}: {
  canAttend: boolean;
  onOpenRecord: (patientId: string, name: string) => void;
}) {
  const [day, setDay] = useState(localDay());
  const start = new Date(`${day}T00:00:00`);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const { data, error, refresh } = useLoad<Appointment[]>(
    `/appointments?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`,
  );
  const [creating, setCreating] = useState(false);
  const action = useAction(refresh);
  const shift = (days: number) => {
    const d = new Date(start);
    d.setDate(d.getDate() + days);
    setDay(localDay(d));
  };
  const setStatus = (a: Appointment, status: AppointmentStatus) =>
    void action.run(() => put(`/appointments/${a.id}/status`, { status }));
  return (
    <section className="panel">
      <div className="section-title">
        <div>
          <h2>
            {start.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          <p>Consultas, seguimientos y cirugías del día.</p>
        </div>
        <button className="button primary" onClick={() => setCreating(true)}>
          <Plus size={18} /> Nueva cita
        </button>
      </div>
      <div className="day-nav">
        <button className="icon-button" aria-label="Día anterior" onClick={() => shift(-1)}>
          <ChevronLeft />
        </button>
        <input
          type="date"
          aria-label="Fecha"
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
        />
        <button className="icon-button" aria-label="Día siguiente" onClick={() => shift(1)}>
          <ChevronRight />
        </button>
        <button className="button secondary" onClick={() => setDay(localDay())}>
          Hoy
        </button>
      </div>
      {action.error && <ErrorNotice message={action.error} />}
      {!data ? (
        <Loading error={error} retry={refresh} />
      ) : error ? (
        <ErrorNotice message={error} retry={refresh} />
      ) : !data.length ? (
        <Empty title="Sin citas este día">Usa “Nueva cita” para programar una.</Empty>
      ) : (
        <div className="row-list">
          {data.map((a) => (
            <article className="data-row" key={a.id}>
              <strong className="row-time">
                {new Date(a.startsAt).toLocaleTimeString('es-MX', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </strong>
              <div className="row-main">
                <strong>{a.patientName}</strong>
                <span>
                  {APPOINTMENT_KIND_LABELS[a.kind]} · {a.specialty} · {a.room} · {a.durationMin} min
                </span>
                <span>
                  {a.doctorName}
                  {a.reason ? ` · ${a.reason}` : ''}
                </span>
              </div>
              <span className={`status-pill ${PILL[a.status]}`}>
                {APPOINTMENT_STATUS_LABELS[a.status]}
              </span>
              <div className="row-actions">
                <button
                  className="button secondary"
                  onClick={() => onOpenRecord(a.patientId, a.patientName)}
                >
                  Expediente
                </button>
                {a.status === 'scheduled' && (
                  <button
                    className="button primary"
                    disabled={action.busy}
                    onClick={() => setStatus(a, 'arrived')}
                  >
                    Ya llegó
                  </button>
                )}
                {a.status === 'arrived' && canAttend && (
                  <button
                    className="button primary"
                    disabled={action.busy}
                    onClick={() => setStatus(a, 'done')}
                  >
                    Atendida
                  </button>
                )}
                {a.status === 'scheduled' && (
                  <button
                    className="button secondary"
                    disabled={action.busy}
                    onClick={() => setStatus(a, 'no_show')}
                  >
                    No asistió
                  </button>
                )}
                {(a.status === 'scheduled' || a.status === 'arrived') && (
                  <button
                    className="button secondary"
                    disabled={action.busy}
                    onClick={() =>
                      confirm(`¿Cancelar la cita de ${a.patientName}?`) && setStatus(a, 'cancelled')
                    }
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {creating && (
        <AppointmentForm
          day={day}
          onClose={() => setCreating(false)}
          onSaved={(d) => {
            setCreating(false);
            setDay(d);
            refresh();
          }}
        />
      )}
    </section>
  );
}

export function useDoctors() {
  const { data } = useLoad<{ id: string; name: string }[]>('/doctors');
  return data?.map((d) => ({ value: d.id, label: d.name }));
}
export const ROOMS = [
  'Consultorio 1',
  'Consultorio 2',
  'Consultorio 3',
  'Quirófano 1',
  'Quirófano 2',
];

function AppointmentForm({
  day,
  onClose,
  onSaved,
}: {
  day: string;
  onClose: () => void;
  onSaved: (day: string) => void;
}) {
  const [patient, setPatient] = useState<Patient | null>(null);
  const doctors = useDoctors();
  if (!patient || !doctors)
    return (
      <Modal title="Nueva cita" description="Paso 1 de 2: elige al paciente." onClose={onClose}>
        <PatientPicker value={null} onChange={setPatient} />
      </Modal>
    );
  return (
    <FormModal
      title="Nueva cita"
      description={`Paso 2 de 2 · ${patient.givenName} ${patient.familyName} · Exp. ${record(patient.recordNumber)}`}
      submit="Programar cita"
      onClose={onClose}
      initial={{ startsAt: `${day}T09:00`, durationMin: 30, specialty: 'Medicina interna' }}
      fields={[
        {
          name: 'kind',
          label: 'Tipo',
          type: 'select',
          options: Object.entries(APPOINTMENT_KIND_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
        },
        { name: 'doctorId', label: 'Médico', type: 'select', options: doctors, required: true },
        { name: 'startsAt', label: 'Fecha y hora', type: 'datetime-local', required: true },
        {
          name: 'durationMin',
          label: 'Duración (min)',
          type: 'number',
          min: 5,
          max: 720,
          required: true,
        },
        {
          name: 'specialty',
          label: 'Especialidad',
          required: true,
          suggestions: ['Medicina interna', 'Cirugía general', 'Pediatría', 'Urgencias'],
        },
        { name: 'room', label: 'Consultorio o quirófano', required: true, suggestions: ROOMS },
        { name: 'reason', label: 'Motivo', full: true },
      ]}
      onSubmit={async (v) => {
        await post(
          '/appointments',
          { ...v, patientId: patient.id, startsAt: new Date(v.startsAt).toISOString() },
          newKey(),
        );
        onSaved(v.startsAt.slice(0, 10));
      }}
    />
  );
}
