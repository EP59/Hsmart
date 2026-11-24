import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import type { MediaAttachment } from '@hsmart/contracts';
import { describeError, newKey, post } from './api';
import { ErrorNotice, Modal, SubmitButton } from './components';

// Shared image/document viewer and uploader, used by the clinical record and radiology.

export function ImageViewer({
  attachment,
  onClose,
}: {
  attachment: MediaAttachment;
  onClose: () => void;
}) {
  return (
    <div className="image-viewer-overlay" onClick={onClose}>
      <div className="image-viewer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="image-viewer-header">
          <strong>{attachment.filename}</strong>
          {attachment.description && (
            <span className="muted-text"> · {attachment.description}</span>
          )}
          <button className="icon-button" onClick={onClose}>
            <X />
          </button>
        </div>
        {attachment.mimeType.startsWith('image/') ? (
          <img src={attachment.dataUrl} alt={attachment.filename} className="image-viewer-img" />
        ) : (
          <div className="file-viewer">
            <FileText size={64} />
            <p>{attachment.filename}</p>
            <a href={attachment.dataUrl} download={attachment.filename} className="button primary">
              Descargar archivo
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Subida de imágenes ────────────────────────────────────────────────────────
export function ImageUpload({
  entityType,
  entityId,
  onClose,
  onSaved,
}: {
  entityType: string;
  entityId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  function onFileChange(f: File | null) {
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) {
      setError('El archivo excede 8 MB.');
      return;
    }
    setFile(f);
    setError('');
    const reader = new FileReader();
    reader.onload = (e) => setPreview(e.target?.result as string);
    reader.readAsDataURL(f);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || !preview) {
      setError('Selecciona un archivo.');
      return;
    }
    setBusy(true);
    try {
      await post(
        `/media/${entityType}/${entityId}`,
        {
          filename: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          dataUrl: preview,
          description: description || null,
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
      title="Subir imagen o documento"
      description="Máximo 8 MB. Soporta imágenes, PDF y documentos."
      onClose={onClose}
      busy={busy}
    >
      <form onSubmit={submit}>
        <div
          className="upload-area"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            onFileChange(e.dataTransfer.files[0]);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*,application/pdf,.doc,.docx"
            className="sr-only"
            onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
          />
          {preview && file?.type.startsWith('image/') ? (
            <img src={preview} alt="Vista previa" className="upload-preview" />
          ) : file ? (
            <div className="file-thumb">
              <FileText size={48} />
              <span>{file.name}</span>
            </div>
          ) : (
            <>
              <Upload size={40} />
              <p>Arrastra un archivo aquí o haz clic para seleccionar</p>
              <span className="muted-text">Imágenes, PDF, documentos · Máx. 8 MB</span>
            </>
          )}
        </div>
        <label style={{ marginTop: 16 }}>
          Descripción (opcional)
          <input
            placeholder="Radiografía de tórax, resultado de laboratorio…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <SubmitButton busy={busy}>Subir archivo</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
