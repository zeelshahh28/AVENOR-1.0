-- AVENOR case workspace: additive and idempotent. Run after migration 004.
BEGIN;
ALTER TABLE avenor_cases ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Open';
ALTER TABLE avenor_cases ADD COLUMN IF NOT EXISTS severity TEXT NOT NULL DEFAULT 'Medium';
ALTER TABLE avenor_cases ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES avenor_users(id) ON DELETE SET NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='avenor_cases_status_check') THEN
    ALTER TABLE avenor_cases ADD CONSTRAINT avenor_cases_status_check CHECK (status IN ('Open','Under Investigation','Resolved'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='avenor_cases_severity_check') THEN
    ALTER TABLE avenor_cases ADD CONSTRAINT avenor_cases_severity_check CHECK (severity IN ('Low','Medium','High','Critical'));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS avenor_case_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES avenor_cases(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('url','domain','ip','hash','note')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  value TEXT NOT NULL CHECK (char_length(value) BETWEEN 1 AND 2000),
  notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes)<=2000),
  created_by UUID NOT NULL REFERENCES avenor_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_case_evidence_case_time_idx ON avenor_case_evidence(case_id,created_at DESC);
CREATE TABLE IF NOT EXISTS avenor_case_timeline (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES avenor_cases(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 80),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  actor_user_id UUID REFERENCES avenor_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_case_timeline_case_time_idx ON avenor_case_timeline(case_id,created_at DESC);
ALTER TABLE avenor_case_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_case_timeline ENABLE ROW LEVEL SECURITY;
COMMIT;
