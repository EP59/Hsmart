-- Radiología e imagenología: estudios solicitados por ingreso, con informe.
CREATE TABLE IF NOT EXISTS radiology_orders (
  id UUID PRIMARY KEY,
  admission_id UUID NOT NULL REFERENCES admissions(id),
  ordered_by UUID NOT NULL REFERENCES users(id),
  ordered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  modality TEXT NOT NULL CHECK (modality IN ('xray','ct','mri','ultrasound','mammography','fluoroscopy','other')),
  study TEXT NOT NULL,
  body_region TEXT,
  priority TEXT NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine','urgent','stat')),
  clinical_indication TEXT,
  contrast BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed','cancelled')),
  findings TEXT,
  impression TEXT,
  reported_by UUID REFERENCES users(id),
  reported_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS radiology_orders_admission ON radiology_orders(admission_id, ordered_at DESC);
CREATE INDEX IF NOT EXISTS radiology_orders_status ON radiology_orders(status, ordered_at DESC);

-- Las imágenes de un estudio se guardan como adjuntos de tipo 'radiology_study'.
ALTER TABLE media_attachments DROP CONSTRAINT IF EXISTS media_attachments_entity_type_check;
ALTER TABLE media_attachments ADD CONSTRAINT media_attachments_entity_type_check
  CHECK (entity_type IN ('clinical_note','lab_result','patient','radiology_study'));
