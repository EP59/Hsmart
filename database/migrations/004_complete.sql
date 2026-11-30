-- Completa la propuesta: datos del paciente, antecedentes, alertas, agenda, reservas,
-- inventario, administración de medicamentos, consentimientos y facturación.
ALTER TABLE patients ADD COLUMN IF NOT EXISTS sex TEXT CHECK (sex IN ('female','male','other'));
ALTER TABLE patients ADD COLUMN IF NOT EXISTS blood_type TEXT CHECK (blood_type IN ('O+','O-','A+','A-','B+','B-','AB+','AB-'));
ALTER TABLE patients ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS emergency_contact TEXT;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS insurer TEXT;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS policy_number TEXT;
-- TRUE solo cuando alguien preguntó y el paciente negó alergias. FALSE es "sin registrar".
ALTER TABLE patients ADD COLUMN IF NOT EXISTS no_known_allergies BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE beds DROP CONSTRAINT IF EXISTS beds_status_check;
ALTER TABLE beds ADD CONSTRAINT beds_status_check CHECK (status IN ('available','occupied','cleaning','reserved'));
ALTER TABLE beds ADD COLUMN IF NOT EXISTS reserved_for UUID REFERENCES patients(id);

CREATE TABLE IF NOT EXISTS health_items (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  kind TEXT NOT NULL CHECK (kind IN ('allergy','medication','condition','surgery','family')),
  description TEXT NOT NULL,
  detail TEXT,
  severe BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS health_items_patient ON health_items(patient_id);

CREATE TABLE IF NOT EXISTS clinical_alerts (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  source_id UUID NOT NULL UNIQUE,
  critical BOOLEAN NOT NULL DEFAULT FALSE,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ack_by UUID REFERENCES users(id),
  ack_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS clinical_alerts_open ON clinical_alerts(created_at) WHERE ack_at IS NULL;

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  doctor_id UUID NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('consult','followup','surgery')),
  specialty TEXT NOT NULL,
  room TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','arrived','done','cancelled','no_show')),
  reason TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS appointments_start ON appointments(starts_at);

CREATE TABLE IF NOT EXISTS medications (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  presentation TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 0,
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  expires_on DATE
);
CREATE UNIQUE INDEX IF NOT EXISTS medications_name ON medications(lower(name),lower(presentation));
CREATE TABLE IF NOT EXISTS stock_moves (
  id UUID PRIMARY KEY,
  medication_id UUID NOT NULL REFERENCES medications(id),
  quantity INTEGER NOT NULL,
  reason TEXT NOT NULL,
  actor_id UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS override_reason TEXT;
CREATE TABLE IF NOT EXISTS administrations (
  id UUID PRIMARY KEY,
  prescription_item_id UUID NOT NULL REFERENCES prescription_items(id),
  status TEXT NOT NULL CHECK (status IN ('given','refused','held')),
  notes TEXT,
  given_by UUID NOT NULL REFERENCES users(id),
  given_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS administrations_item ON administrations(prescription_item_id, given_at DESC);

CREATE TABLE IF NOT EXISTS consents (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  title TEXT NOT NULL,
  signed_by TEXT NOT NULL,
  relationship TEXT,
  media_id UUID REFERENCES media_attachments(id),
  recorded_by UUID NOT NULL REFERENCES users(id),
  signed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_prices (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0)
);
INSERT INTO service_prices(code,name,price) VALUES
  ('CONSULTA','Consulta médica',600),
  ('CIRUGIA','Procedimiento quirúrgico',15000),
  ('CAMA','Día de hospitalización',1800),
  ('LAB','Estudio de laboratorio',180),
  ('IMAGEN','Estudio de imagen',950)
  ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS charges (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  code TEXT NOT NULL,
  concept TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL,
  source_id UUID UNIQUE,
  voided BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS charges_patient ON charges(patient_id);
CREATE TABLE IF NOT EXISTS claims (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  insurer TEXT NOT NULL,
  policy_number TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','authorized','rejected','paid')),
  authorization_code TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY,
  patient_id UUID NOT NULL REFERENCES patients(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('cash','card','transfer','insurer')),
  claim_id UUID UNIQUE REFERENCES claims(id),
  received_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payments_patient ON payments(patient_id);
CREATE INDEX IF NOT EXISTS audit_recent ON audit_log(occurred_at DESC);
