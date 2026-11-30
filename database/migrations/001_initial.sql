CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','admission','nursing','cleaning','doctor','lab','pharmacy','director','billing','imaging','it')),
  password_hash TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY, record_number BIGSERIAL UNIQUE NOT NULL,
  given_name TEXT NOT NULL, family_name TEXT NOT NULL DEFAULT '',
  birth_date DATE, provisional BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS admissions (
  id UUID PRIMARY KEY, patient_id UUID NOT NULL REFERENCES patients(id),
  type TEXT NOT NULL CHECK (type IN ('hospitalization','emergency','outpatient')),
  service TEXT NOT NULL, critical BOOLEAN NOT NULL DEFAULT FALSE,
  admitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), discharged_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS admission_active_patient ON admissions(patient_id) WHERE discharged_at IS NULL;
CREATE TABLE IF NOT EXISTS beds (
  id UUID PRIMARY KEY, code TEXT NOT NULL UNIQUE, area TEXT NOT NULL,
  floor INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available','occupied','cleaning')),
  version INTEGER NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS assignments (
  id UUID PRIMARY KEY, bed_id UUID NOT NULL REFERENCES beds(id),
  admission_id UUID NOT NULL REFERENCES admissions(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), ended_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS assignment_active_bed ON assignments(bed_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS assignment_active_admission ON assignments(admission_id) WHERE ended_at IS NULL;
CREATE TABLE IF NOT EXISTS cleaning_tasks (
  id UUID PRIMARY KEY, bed_id UUID NOT NULL REFERENCES beds(id),
  started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
  started_by UUID REFERENCES users(id), completed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS cleaning_active_bed ON cleaning_tasks(bed_id) WHERE completed_at IS NULL;
CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY, actor_id UUID NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, entity_id UUID NOT NULL, request_id UUID NOT NULL,
  details JSONB NOT NULL DEFAULT '{}', occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS outbox (
  id UUID PRIMARY KEY, type TEXT NOT NULL, entity_id UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), published_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS idempotency (
  key UUID PRIMARY KEY, actor_id UUID NOT NULL REFERENCES users(id),
  request_hash TEXT NOT NULL, response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox(occurred_at) WHERE published_at IS NULL;
