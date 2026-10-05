import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BedDouble,
  CheckCircle2,
  LoaderCircle,
  SearchX,
  X,
} from 'lucide-react';

export function Spinner() {
  return <LoaderCircle size={20} className="spin" aria-hidden="true" />;
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <SearchX size={34} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="error-notice" role="alert">
      <AlertCircle size={22} aria-hidden="true" />
      <div>
        <strong>No pudimos completar la solicitud</strong>
        <p>{message}</p>
      </div>
      {retry && (
        <button className="button secondary" onClick={retry}>
          Reintentar
        </button>
      )}
    </div>
  );
}
export function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando estado de camas" className="bed-grid">
      {Array.from({ length: 6 }, (_, i) => (
        <div className="bed-card skeleton" key={i}>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
export function Modal({
  title,
  description,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      aria-describedby={description ? 'dialog-description' : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-heading">
        <div>
          <span className="eyebrow">HSMART · OPERACIÓN</span>
          <h2 id="dialog-title">{title}</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Cerrar ventana"
          disabled={busy}
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      {description && (
        <p id="dialog-description" className="dialog-description">
          {description}
        </p>
      )}
      {children}
    </dialog>
  );
}
export function Success({ children }: { children: ReactNode }) {
  return (
    <div className="success-message" role="status">
      <CheckCircle2 size={20} aria-hidden="true" />
      {children}
    </div>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        ✚
      </span>
      <span>
        hsmart<span className="brand-dot">.</span>
      </span>
    </div>
  );
}
export function FieldError({ name, errors }: { name: string; errors: Record<string, string> }) {
  return errors[name] ? (
    <span id={`${name}-error`} className="field-error">
      {errors[name]}
    </span>
  ) : null;
}
export function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button className="button primary" type="submit" disabled={busy}>
      {busy ? <Spinner /> : <ArrowRight size={19} aria-hidden="true" />}
      {busy ? 'Confirmando…' : children}
    </button>
  );
}
export function MiniBed() {
  return <BedDouble size={23} aria-hidden="true" />;
}
