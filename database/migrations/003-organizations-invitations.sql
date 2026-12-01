-- AVENOR Organizations & Invitations — Phase 2
-- Additive migration; run in Supabase SQL Editor after migration 002.
BEGIN;
CREATE TABLE IF NOT EXISTS avenor_organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  slug TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES avenor_users(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS avenor_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES avenor_organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES avenor_users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','analyst','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id,user_id)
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
CREATE INDEX IF NOT EXISTS avenor_invitations_org_email_idx ON avenor_invitations(organization_id,lower(email));
CREATE TABLE IF NOT EXISTS avenor_audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id UUID REFERENCES avenor_users(id) ON DELETE SET NULL,
  organization_id UUID REFERENCES avenor_organizations(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL, target_type TEXT, target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_audit_logs_org_time_idx ON avenor_audit_logs(organization_id,created_at DESC);
ALTER TABLE avenor_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE avenor_audit_logs ENABLE ROW LEVEL SECURITY;
COMMIT;
