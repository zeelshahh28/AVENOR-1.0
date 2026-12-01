-- AVENOR multi-user infrastructure: PostgreSQL sessions and account-scoped integrations.
-- Additive and idempotent. Run after migrations 001–005.
BEGIN;

-- Express session payloads are stored server-side. The browser only receives the
-- opaque, HttpOnly session identifier cookie.
CREATE TABLE IF NOT EXISTS avenor_http_sessions (
  sid TEXT PRIMARY KEY,
  sess JSONB NOT NULL,
  expire TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS avenor_http_sessions_expire_idx
  ON avenor_http_sessions(expire);

-- Custom integrations are private to one AVENOR account. Credentials and
-- configuration are AES-256-GCM encrypted by the Node application before insert.
CREATE TABLE IF NOT EXISTS avenor_custom_integrations (
  id UUID PRIMARY KEY,
  owner_user_id UUID NOT NULL REFERENCES avenor_users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ai','api')),
  config_ciphertext TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_custom_integrations_owner_idx
  ON avenor_custom_integrations(owner_user_id,kind,created_at DESC);

-- These tables are accessed by the trusted Node backend using its private
-- database connection. No direct browser policies are intentionally provided.
ALTER TABLE avenor_http_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_custom_integrations ENABLE ROW LEVEL SECURITY;

COMMIT;
