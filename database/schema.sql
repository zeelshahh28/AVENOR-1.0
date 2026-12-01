-- AVENOR private single-user workspace persistence schema.
-- server.js also creates this table automatically on first authenticated use.
CREATE TABLE IF NOT EXISTS avenor_workspaces (
  user_email TEXT PRIMARY KEY,
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  cases JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
