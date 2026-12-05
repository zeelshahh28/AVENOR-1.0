-- AVENOR private single-user workspace persistence schema.
-- Apply this before migrations 001–010. Runtime application startup only validates schema presence.
CREATE TABLE IF NOT EXISTS avenor_workspaces (
  user_email TEXT PRIMARY KEY,
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  cases JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
