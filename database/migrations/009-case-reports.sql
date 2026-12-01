-- Persist editable investigation reports within authorized cases.
-- Apply after migration 008.
BEGIN;
CREATE TABLE IF NOT EXISTS avenor_case_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES avenor_cases(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 100000),
  created_by UUID NOT NULL REFERENCES avenor_users(id),
  updated_by UUID NOT NULL REFERENCES avenor_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_case_reports_case_updated_idx ON avenor_case_reports(case_id,updated_at DESC);
ALTER TABLE avenor_case_reports ENABLE ROW LEVEL SECURITY;
COMMIT;
