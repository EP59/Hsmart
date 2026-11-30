// Small building blocks shared by the newer screens.
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Search } from 'lucide-react';
import type { Patient } from '@hsmart/contracts';
import { api, describeError } from './api';
import { ErrorNotice, Modal, Spinner, SubmitButton } from './components';

export const record = (n: number) => String(n).padStart(6, '0');
export const money = (n: number) =>
  n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
export const dateTime = (d: string) =>
  new Date(d).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
/** Local calendar day as YYYY-MM-DD (toISOString would use UTC and shift the day). */
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let current = true;
    api<T>(path)
      .then((d) => {
        if (!current) return;
        setData(d);
        setError('');
      })
      .catch((e) => current && setError(describeError(e)));
    return () => {
      current = false;
    };
  }, [path, rev]);
  const refresh = useCallback(() => setRev((v) => v + 1), []);
  return { data, error, refresh };
}
/** Runs button actions one at a time and keeps their error message. */
export function useAction(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      onDone();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}
export function Loading({ error, retry }: { error: string; retry: () => void }) {
  return error ? (
    <ErrorNotice message={error} retry={retry} />
  ) : (
    <div className="loading-line" role="status">
      <Spinner /> Cargando…
    </div>
  );
}
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="filter-tabs" role="group" aria-label={label} style={{ marginBottom: 20 }}>
      {items.map((i) => (
        <button
          key={i.id}
          aria-pressed={value === i.id}
          className={value === i.id ? 'selected' : ''}
          onClick={() => onChange(i.id)}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <label className="search-box">
      <Search size={20} aria-hidden="true" />
      <input
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function useDebounced(value: string) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), 250);
    return () => clearTimeout(t);
  }, [value]);
  return v;
}

export interface Field {
  name: string;
  label: string;
  type?:
    'text' | 'number' | 'date' | 'datetime-local' | 'password' | 'textarea' | 'checkbox' | 'select';
  options?: { value: string; label: string }[];
  /** Suggestions that still allow free text. */
  suggestions?: string[];
  required?: boolean;
  full?: boolean;
  min?: number | string;
  max?: number;
  step?: string;
  placeholder?: string;
}
/** A form in a dialog, described by its fields. */
export function FormModal({
  title,
  description,
  fields,
  initial = {},
  submit,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  fields: Field[];
  initial?: Record<string, any>;
  submit: string;
  onSubmit: (values: Record<string, any>) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [values, setValues] = useState<Record<string, any>>(() =>
    Object.fromEntries(
      fields.map((f) => [
        f.name,
        initial[f.name] ?? (f.type === 'checkbox' ? false : f.options?.[0]?.value || ''),
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (name: string, value: unknown) => setValues((v) => ({ ...v, [name]: value }));
  async function send(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(values);
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  }
  return (
    <Modal title={title} description={description} onClose={onClose} busy={busy}>
      <form onSubmit={send}>
        {children}
        <div className="form-grid">
          {fields.map((f) => {
            const common = {
              value: values[f.name],
              required: f.required,
              onChange: (e: { target: { value: string } }) => set(f.name, e.target.value),
            };
            if (f.type === 'checkbox')
              return (
                <label key={f.name} className="check-row span-full">
                  <input
                    type="checkbox"
                    checked={values[f.name]}
                    onChange={(e) => set(f.name, e.target.checked)}
                  />
                  <span>
                    <strong>{f.label}</strong>
                  </span>
                </label>
              );
            return (
              <label key={f.name} className={f.full ? 'span-full' : ''}>
                {f.label}
                {f.required ? ' *' : ''}
                {f.type === 'select' ? (
                  <select {...common}>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.type === 'textarea' ? (
                  <textarea rows={5} className="clinical-textarea" {...common} />
                ) : (
                  <input
                    {...common}
                    type={f.type || 'text'}
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    placeholder={f.placeholder}
                    autoComplete={f.type === 'password' ? 'new-password' : 'off'}
                    list={f.suggestions ? `list-${f.name}` : undefined}
                  />
                )}
                {f.suggestions && (
                  <datalist id={`list-${f.name}`}>
                    {f.suggestions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                )}
              </label>
            );
          })}
        </div>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>{submit}</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

export function PatientPicker({
  value,
  onChange,
}: {
  value: Patient | null;
  onChange: (p: Patient | null) => void;
}) {
  const [search, setSearch] = useState('');
  const { data, error, refresh } = useLoad<Patient[]>(
    `/patients?search=${encodeURIComponent(useDebounced(search))}`,
  );
  if (value)
    return (
      <div className="patient-identity">
        <strong>
          {value.givenName} {value.familyName}
        </strong>
        <span>
          Exp. {record(value.recordNumber)}{' '}
          <button type="button" className="text-button" onClick={() => onChange(null)}>
            Cambiar
          </button>
        </span>
      </div>
    );
  return (
    <div className="patient-picker">
      <SearchBox
        value={search}
        onChange={setSearch}
        label="Buscar paciente por nombre o expediente"
      />
      {!data ? (
        <Loading error={error} retry={refresh} />
      ) : (
        <div className="picker-results">
          {data.slice(0, 6).map((p) => (
            <button type="button" key={p.id} onClick={() => onChange(p)}>
              <strong>
                {p.givenName} {p.familyName}
              </strong>
              <span>Exp. {record(p.recordNumber)}</span>
            </button>
          ))}
          {!data.length && <span className="muted-text">Sin coincidencias.</span>}
        </div>
      )}
    </div>
  );
}
