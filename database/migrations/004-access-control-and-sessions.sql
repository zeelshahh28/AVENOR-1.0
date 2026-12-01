-- AVENOR Phase 3: access-control/session hardening.
-- Additive and idempotent. Run after migrations 001–003 in Supabase SQL Editor.
BEGIN;

-- One current server session per AVENOR account. The Node backend stores only
-- a SHA-256 fingerprint of the opaque express-session ID in this table.
CREATE TABLE IF NOT EXISTS avenor_sessions (
  user_id UUID PRIMARY KEY REFERENCES avenor_users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_sessions_expiry_idx ON avenor_sessions(expires_at);

-- Explicit access grants are required for non-manager team members.
CREATE TABLE IF NOT EXISTS avenor_case_access (
  case_id UUID NOT NULL REFERENCES avenor_cases(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES avenor_users(id) ON DELETE CASCADE,
  granted_by UUID NOT NULL REFERENCES avenor_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (case_id,user_id)
);
CREATE INDEX IF NOT EXISTS avenor_case_access_user_idx ON avenor_case_access(user_id,case_id);

CREATE TABLE IF NOT EXISTS avenor_case_passwords (
  case_id UUID PRIMARY KEY REFERENCES avenor_cases(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  changed_by UUID NOT NULL REFERENCES avenor_users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS avenor_cases_org_updated_idx ON avenor_cases(organization_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS avenor_memberships_org_status_role_idx ON avenor_memberships(organization_id,status,role);

-- RLS is defense in depth. The Node server connects with a private DB credential,
-- so every API must continue to enforce membership and case authorization itself.
ALTER TABLE avenor_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_case_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_case_passwords ENABLE ROW LEVEL SECURITY;

COMMIT;
