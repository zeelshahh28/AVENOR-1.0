-- AVENOR multi-tenant foundation migration
-- Safe, additive migration. Existing avenor_workspaces rows are preserved.
-- Run this in Supabase SQL Editor while signed in as the project owner.
BEGIN;

-- Ensure the base private workspace table exists before later migrations add ownership.
CREATE TABLE IF NOT EXISTS avenor_workspaces (
  user_email TEXT PRIMARY KEY,
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  cases JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS avenor_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  email_verified_at TIMESTAMPTZ,
  account_type TEXT NOT NULL DEFAULT 'individual'
    CHECK (account_type IN ('individual','team')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','suspended','pending')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS avenor_organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  slug TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES avenor_users(id),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS avenor_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES avenor_organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES avenor_users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','analyst','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);
CREATE INDEX IF NOT EXISTS avenor_memberships_user_idx ON avenor_memberships(user_id);

CREATE TABLE IF NOT EXISTS avenor_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES avenor_organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','analyst','viewer')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by UUID NOT NULL REFERENCES avenor_users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_invitations_org_email_idx
  ON avenor_invitations(organization_id, lower(email));

-- One active server-side session per account. A new login replaces the prior row.
CREATE TABLE IF NOT EXISTS avenor_sessions (
  user_id UUID PRIMARY KEY REFERENCES avenor_users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Individual workspaces have owner_user_id and no organization_id.
-- Team workspaces have organization_id and are accessible only through membership
-- plus per-case assignment and case-password verification.
ALTER TABLE avenor_workspaces
  ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES avenor_users(id),
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES avenor_organizations(id);

CREATE INDEX IF NOT EXISTS avenor_workspaces_owner_idx ON avenor_workspaces(owner_user_id);
CREATE INDEX IF NOT EXISTS avenor_workspaces_org_idx ON avenor_workspaces(organization_id);

CREATE TABLE IF NOT EXISTS avenor_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_user_email TEXT,
  owner_user_id UUID REFERENCES avenor_users(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES avenor_organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  report_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID NOT NULL REFERENCES avenor_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((owner_user_id IS NOT NULL AND organization_id IS NULL)
      OR (owner_user_id IS NULL AND organization_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS avenor_cases_owner_idx ON avenor_cases(owner_user_id);
CREATE INDEX IF NOT EXISTS avenor_cases_org_idx ON avenor_cases(organization_id);

CREATE TABLE IF NOT EXISTS avenor_case_access (
  case_id UUID NOT NULL REFERENCES avenor_cases(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES avenor_users(id) ON DELETE CASCADE,
  granted_by UUID NOT NULL REFERENCES avenor_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (case_id, user_id)
);

-- Store only a strong password hash (never the case password itself).
-- Password validation and rate limiting must happen in the server before returning case data.
CREATE TABLE IF NOT EXISTS avenor_case_passwords (
  case_id UUID PRIMARY KEY REFERENCES avenor_cases(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  changed_by UUID NOT NULL REFERENCES avenor_users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS avenor_audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id UUID REFERENCES avenor_users(id) ON DELETE SET NULL,
  organization_id UUID REFERENCES avenor_organizations(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_audit_logs_org_time_idx
  ON avenor_audit_logs(organization_id, created_at DESC);

-- RLS is enabled as defense-in-depth. The current Node backend connects with its
-- private database credential and must enforce authorization in server code.
-- Do not expose these tables through the Supabase Data API or grant anon access.
ALTER TABLE avenor_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_case_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_case_passwords ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_audit_logs ENABLE ROW LEVEL SECURITY;

COMMIT;
