// Parts of the clinical record: background, treatment and consents.
import { useState } from 'react';
import { AlertTriangle, Plus, ShieldCheck } from 'lucide-react';
import type { HealthKind, MediaAttachment, PatientRecord, Prescription } from '@hsmart/contracts';
import { HEALTH_LABELS, PRESCRIPTION_STATUS_LABELS } from '@hsmart/contracts';
import { newKey, post, put } from './api';
import { Empty, ErrorNotice } from './components';
import { NewPrescriptionForm } from './labpharmacy';
import { FormModal, dateTime, useAction } from './ui';

/** Always visible at the top of the record: unknown is never shown as "no allergies". */
export function AllergyBanner({ data }: { data: PatientRecord }) {
  const allergies = data.health.filter((h) => h.kind === 'allergy' && h.active);
  if (allergies.length)
    return (
      <div className="allergy-banner danger" role="note">
        <AlertTriangle size={19} />
        <span>
          <strong>Alergias: </strong>
          {allergies
            .map(
              (a) =>
                a.description + (a.detail ? ` (${a.detail})` : '') + (a.severe ? ' — GRAVE' : ''),
            )
            .join(' · ')}
        </span>
      </div>
    );
  return (
    <div
      className={`allergy-banner ${data.patient.noKnownAllergies ? 'ok' : 'unknown'}`}
      role="note"
    >
      {data.patient.noKnownAllergies ? <ShieldCheck size={19} /> : <AlertTriangle size={19} />}
      <span>
        {data.patient.noKnownAllergies
          ? 'Sin alergias conocidas (confirmado con el paciente).'
          : 'Alergias sin registrar: pregunta al paciente antes de medicar.'}
      </span>
    </div>
  );
}

export function HealthCard({
  data,
  canWrite,
  canEdit,
  onChanged,
}: {
  data: PatientRecord;
  canWrite: boolean;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const action = useAction(onChanged);
  const active = data.health.filter((h) => h.active);
  return (
    <div className="panel summary-card span-full">
      <div className="section-title">
        <h3>Alergias, medicación y antecedentes</h3>
        <div className="row-actions">
          {canEdit &&
            !data.patient.noKnownAllergies &&
            !active.some((h) => h.kind === 'allergy') && (
              <button
                className="button secondary"
                disabled={action.busy}
                onClick={() =>
                  void action.run(() =>
                    post(`/patients/${data.patient.id}/no-allergies`, {}, newKey()),
                  )
                }
              >
                Niega alergias
              </button>
            )}
          {canWrite && (
            <button className="button secondary" onClick={() => setAdding(true)}>
              <Plus size={16} /> Agregar
            </button>
          )}
        </div>
      </div>
      {action.error && <ErrorNotice message={action.error} />}
      {!data.health.length ? (
        <p className="muted-text">Sin antecedentes registrados.</p>
      ) : (
        <div className="row-list">
          {data.health.map((h) => (
            <div className={`data-row ${h.active ? '' : 'inactive'}`} key={h.id}>
              <span
                className={`status-pill ${h.kind === 'allergy' && h.active ? 'critical' : 'occupied'}`}
              >
                {HEALTH_LABELS[h.kind]}
              </span>
              <div className="row-main">
                <strong>
                  {h.description}
                  {h.severe ? ' · Grave' : ''}
                </strong>
                <span>
                  {h.detail ? `${h.detail} · ` : ''}
                  {h.recordedByName}
                  {h.active ? '' : ' · Inactivo'}
                </span>
              </div>
              {canEdit && (
                <button
                  className="button secondary"
                  disabled={action.busy}
                  onClick={() =>
                    (!h.active ||
                      h.kind !== 'allergy' ||
                      confirm(
                        `¿Desactivar la alergia a ${h.description}? Dejará de generar avisos.`,
                      )) &&
                    void action.run(() => put(`/health/${h.id}`, { active: !h.active }))
                  }
                >
                  {h.active ? 'Desactivar' : 'Reactivar'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {adding && (
        <FormModal
          title="Agregar antecedente"
          submit="Guardar"
          onClose={() => setAdding(false)}
          fields={[
            {
              name: 'kind',
              label: 'Tipo',
              type: 'select',
              options: (Object.keys(HEALTH_LABELS) as HealthKind[]).map((value) => ({
                value,
                label: HEALTH_LABELS[value],
              })),
            },
            {
              name: 'description',
              label: 'Nombre',
              required: true,
              placeholder: 'Penicilina, diabetes…',
            },
            { name: 'detail', label: 'Reacción, dosis o detalle', full: true },
            { name: 'severe', label: 'Es grave', type: 'checkbox' },
          ]}
          onSubmit={async (v) => {
            await post(`/patients/${data.patient.id}/health`, v, newKey());
            setAdding(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

const GIVEN = { given: 'Administrado', refused: 'Rechazado', held: 'Omitido' };
export function TreatmentTab({
  data,
  targetId,
  canPrescribe,
  canAdminister,
  onChanged,
}: {
  data: PatientRecord;
  targetId: string;
  canPrescribe: boolean;
  canAdminister: boolean;
  onChanged: () => void;
}) {
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'skip'; itemId: string } | null>(
    null,
  );
  const action = useAction(onChanged);
  const done = () => {
    setDialog(null);
    onChanged();
  };
  const administer = (itemId: string, body: object) =>
    post(`/prescription-items/${itemId}/administrations`, body, newKey());
  const setStatus = (rx: Prescription, status: string) =>
    void action.run(() => put(`/pharmacy/prescriptions/${rx.id}/status`, { status }));
  return (
    <div>
      {canPrescribe && (
        <button
          className="button primary"
          style={{ marginBottom: 20 }}
          onClick={() => setDialog({ kind: 'new' })}
        >
          <Plus size={18} /> Recetar medicamento
        </button>
      )}
      {action.error && <ErrorNotice message={action.error} />}
      {!data.prescriptions.length && (
        <Empty title="Sin tratamiento registrado">Las recetas del paciente aparecerán aquí.</Empty>
      )}
      <div className="rx-list">
        {data.prescriptions.map((rx) => (
          <div className="panel rx-card" key={rx.id}>
            <div className="rx-header">
              <div className="rx-info">
                <span
                  className={`status-pill ${rx.status === 'dispensed' ? 'available' : 'occupied'}`}
                >
                  {PRESCRIPTION_STATUS_LABELS[rx.status]}
                </span>
                <span className="muted-text">
                  {dateTime(rx.prescribedAt)} · {rx.prescribedByName}
                </span>
              </div>
              {canPrescribe && (rx.status === 'active' || rx.status === 'suspended') && (
                <div className="row-actions">
                  <button
                    className="button secondary"
                    disabled={action.busy}
                    onClick={() => setStatus(rx, rx.status === 'active' ? 'suspended' : 'active')}
                  >
                    {rx.status === 'active' ? 'Suspender' : 'Reactivar'}
                  </button>
                  <button
                    className="button secondary"
                    disabled={action.busy}
                    onClick={() => confirm('¿Cancelar esta receta?') && setStatus(rx, 'cancelled')}
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
            {rx.overrideReason && (
              <p className="allergy-banner danger">
                <AlertTriangle size={17} /> Alergia justificada: {rx.overrideReason}
              </p>
            )}
            <div className="rx-items">
              {rx.items.map((i) => {
                const log = data.administrations.filter((a) => a.prescriptionItemId === i.id);
                return (
                  <div className="rx-item" key={i.id}>
                    <strong>
                      {i.drugName} {i.concentration}
                    </strong>
                    <div className="rx-dose">
                      <span>{i.dose}</span>
                      <span>{i.route}</span>
                      <span>{i.frequency}</span>
                      {i.durationDays && <span>{i.durationDays} días</span>}
                    </div>
                    {i.instructions && <p className="muted-text">{i.instructions}</p>}
                    {canAdminister && rx.status === 'dispensed' && (
                      <div className="row-actions">
                        <button
                          className="button primary"
                          disabled={action.busy}
                          onClick={() =>
                            confirm(`¿Confirmas que administraste ${i.drugName} ${i.dose}?`) &&
                            void action.run(() => administer(i.id, { status: 'given' }))
                          }
                        >
                          Administrado
                        </button>
                        <button
                          className="button secondary"
                          onClick={() => setDialog({ kind: 'skip', itemId: i.id })}
                        >
                          No se administró
                        </button>
                      </div>
                    )}
                    {canAdminister && rx.status === 'active' && (
                      <p className="muted-text">Pendiente de entrega por farmacia.</p>
                    )}
                    {log.slice(0, 5).map((a) => (
                      <p className="muted-text" key={a.id}>
                        {GIVEN[a.status]} · {dateTime(a.givenAt)} · {a.givenByName}
                        {a.notes ? ` · ${a.notes}` : ''}
                      </p>
                    ))}
                    {log.length > 5 && (
                      <p className="muted-text">y {log.length - 5} registros más</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {dialog?.kind === 'new' && (
        <NewPrescriptionForm initialId={targetId} onClose={() => setDialog(null)} onSaved={done} />
      )}
      {dialog?.kind === 'skip' && (
        <FormModal
          title="Medicamento no administrado"
          submit="Guardar"
          onClose={() => setDialog(null)}
          fields={[
            {
              name: 'status',
              label: 'Motivo',
              type: 'select',
              options: [
                { value: 'refused', label: 'El paciente lo rechazó' },
                { value: 'held', label: 'Se omitió por indicación' },
              ],
            },
            { name: 'notes', label: 'Explicación', required: true, full: true },
          ]}
          onSubmit={async (v) => {
            await administer(dialog.itemId, v);
            done();
          }}
        />
      )}
    </div>
  );
}

export function ConsentsTab({
  data,
  canWrite,
  onChanged,
}: {
  data: PatientRecord;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  async function save(v: Record<string, any>) {
    let mediaId: string | null = null;
    if (file) {
      if (file.size > 8 * 1024 * 1024) throw new Error('El archivo excede 8 MB.');
      const dataUrl = await new Promise<string>((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(r.result as string);
        r.onerror = () => fail(new Error('No se pudo leer el archivo.'));
        r.readAsDataURL(file);
      });
      const media = await post<MediaAttachment>(
        `/media/patient/${data.patient.id}`,
        {
          filename: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          dataUrl,
          description: `Consentimiento: ${v.title}`,
        },
        newKey(),
      );
      mediaId = media.id;
    }
    await post(`/patients/${data.patient.id}/consents`, { ...v, mediaId }, newKey());
    setAdding(false);
    onChanged();
  }
  return (
    <div>
      {canWrite && (
        <button
          className="button primary"
          style={{ marginBottom: 20 }}
          onClick={() => {
            setFile(null);
            setAdding(true);
          }}
        >
          <Plus size={18} /> Registrar consentimiento
        </button>
      )}
      {!data.consents.length ? (
        <Empty title="Sin consentimientos">Registra los consentimientos informados firmados.</Empty>
      ) : (
        <div className="row-list">
          {data.consents.map((c) => (
            <div className="data-row" key={c.id}>
              <div className="row-main">
                <strong>{c.title}</strong>
                <span>
                  Firmó: {c.signedBy}
                  {c.relationship ? ` (${c.relationship})` : ''} · {dateTime(c.signedAt)} ·{' '}
                  {c.recordedByName}
                </span>
              </div>
              <span className={`status-pill ${c.mediaId ? 'available' : 'cleaning'}`}>
                {c.mediaId ? 'Documento en Archivos' : 'Sin documento'}
              </span>
            </div>
          ))}
        </div>
      )}
      {adding && (
        <FormModal
          title="Registrar consentimiento"
          submit="Guardar consentimiento"
          onClose={() => setAdding(false)}
          fields={[
            { name: 'title', label: 'Procedimiento', required: true, full: true },
            { name: 'signedBy', label: 'Nombre de quien firmó', required: true },
            { name: 'relationship', label: 'Parentesco', placeholder: 'Paciente, madre, tutor…' },
          ]}
          onSubmit={save}
        >
          <label>
            Documento firmado (PDF o imagen)
            <input
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>
        </FormModal>
      )}
    </div>
  );
}
