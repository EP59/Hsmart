-- Ampliar roles de usuarios
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin','admission','nursing','cleaning','doctor','lab','pharmacy','director','billing','imaging','it'));

-- Historia clínica: notas por ingreso
CREATE TABLE IF NOT EXISTS clinical_notes (
  id UUID PRIMARY KEY,
  admission_id UUID NOT NULL REFERENCES admissions(id),
  author_id UUID NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('anamnesis','physical_exam','evolution','discharge_summary','emergency_note','procedure')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS clinical_notes_admission ON clinical_notes(admission_id, created_at DESC);

-- Signos vitales
CREATE TABLE IF NOT EXISTS vital_signs (
  id UUID PRIMARY KEY,
  admission_id UUID NOT NULL REFERENCES admissions(id),
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  temperature NUMERIC(4,1),
  heart_rate INTEGER,
  systolic_bp INTEGER,
  diastolic_bp INTEGER,
  respiratory_rate INTEGER,
  oxygen_saturation NUMERIC(4,1),
  weight NUMERIC(6,2),
  height NUMERIC(5,1),
  notes TEXT
);
CREATE INDEX IF NOT EXISTS vital_signs_admission ON vital_signs(admission_id, recorded_at DESC);

-- Archivos adjuntos (imágenes, estudios, documentos) - almacenados como data URL en local
CREATE TABLE IF NOT EXISTS media_attachments (
  id UUID PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('clinical_note','lab_result','patient')),
  entity_id UUID NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data_url TEXT NOT NULL, -- base64 data URL completo para almacenamiento local
  description TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS media_entity ON media_attachments(entity_type, entity_id);

-- Triage (escala de Manchester simplificada)
CREATE TABLE IF NOT EXISTS triage_records (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  admission_id UUID REFERENCES admissions(id),
  assessed_by UUID NOT NULL REFERENCES users(id),
  assessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 5),
  chief_complaint TEXT NOT NULL,
  discriminator TEXT NOT NULL,
  temperature NUMERIC(4,1),
  heart_rate INTEGER,
  systolic_bp INTEGER,
  oxygen_saturation NUMERIC(4,1),
  consciousness TEXT CHECK (consciousness IN ('alert','voice','pain','unresponsive')),
  notes TEXT,
  reassessed_at TIMESTAMPTZ,
  reassessed_by UUID REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS triage_patient ON triage_records(patient_id, assessed_at DESC);
CREATE INDEX IF NOT EXISTS triage_level ON triage_records(level, assessed_at DESC) WHERE reassessed_at IS NULL;

-- Órdenes de laboratorio
CREATE TABLE IF NOT EXISTS lab_orders (
  id UUID PRIMARY KEY,
  admission_id UUID NOT NULL REFERENCES admissions(id),
  ordered_by UUID NOT NULL REFERENCES users(id),
  ordered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  priority TEXT NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine','urgent','stat')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','completed','cancelled')),
  notes TEXT,
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS lab_orders_admission ON lab_orders(admission_id, ordered_at DESC);
CREATE INDEX IF NOT EXISTS lab_orders_status ON lab_orders(status, ordered_at DESC);

-- Items de una orden de laboratorio
CREATE TABLE IF NOT EXISTS lab_order_items (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
  test_name TEXT NOT NULL,
  test_code TEXT,
  sample_type TEXT,
  result_value TEXT,
  result_unit TEXT,
  reference_range TEXT,
  is_abnormal BOOLEAN,
  resulted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS lab_items_order ON lab_order_items(order_id);

-- Prescripciones médicas
CREATE TABLE IF NOT EXISTS prescriptions (
  id UUID PRIMARY KEY,
  admission_id UUID NOT NULL REFERENCES admissions(id),
  prescribed_by UUID NOT NULL REFERENCES users(id),
  prescribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','dispensed','cancelled','suspended')),
  notes TEXT,
  dispensed_at TIMESTAMPTZ,
  dispensed_by UUID REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS prescriptions_admission ON prescriptions(admission_id, prescribed_at DESC);
CREATE INDEX IF NOT EXISTS prescriptions_status ON prescriptions(status, prescribed_at DESC);

-- Items de una prescripción
CREATE TABLE IF NOT EXISTS prescription_items (
  id UUID PRIMARY KEY,
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  drug_name TEXT NOT NULL,
  concentration TEXT,
  dose TEXT NOT NULL,
  route TEXT NOT NULL,
  frequency TEXT NOT NULL,
  duration_days INTEGER,
  instructions TEXT,
  quantity_dispensed INTEGER,
  dispensed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS prescription_items_rx ON prescription_items(prescription_id);

-- Diagnósticos por ingreso (CIE-10 simplificado)
CREATE TABLE IF NOT EXISTS diagnoses (
  id UUID PRIMARY KEY,
  admission_id UUID NOT NULL REFERENCES admissions(id),
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  code TEXT,
  description TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'working' CHECK (type IN ('working','confirmed','differential','discharge')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS diagnoses_admission ON diagnoses(admission_id);
