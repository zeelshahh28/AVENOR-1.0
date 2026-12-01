-- Snapshot saved personal investigations into organization cases when explicitly linked.
-- Applying a snapshot avoids exposing another user's personal workspace or live history.
BEGIN;
CREATE TABLE IF NOT EXISTS avenor_case_investigations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES avenor_cases(id) ON DELETE CASCADE,
  investigation_id TEXT NOT NULL CHECK (char_length(investigation_id) BETWEEN 1 AND 200),
  snapshot JSONB NOT NULL,
  created_by UUID NOT NULL REFERENCES avenor_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(case_id,investigation_id)
);
CREATE INDEX IF NOT EXISTS avenor_case_investigations_case_time_idx ON avenor_case_investigations(case_id,created_at DESC);
ALTER TABLE avenor_case_investigations ENABLE ROW LEVEL SECURITY;
COMMIT;
