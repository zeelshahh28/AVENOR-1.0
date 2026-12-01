-- AVENOR individual account workspace isolation.
-- Additive and safe to run more than once. Existing workspace rows are preserved.
BEGIN;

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

ALTER TABLE avenor_workspaces
  ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES avenor_users(id),
  ADD COLUMN IF NOT EXISTS organization_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS avenor_workspaces_owner_unique
  ON avenor_workspaces(owner_user_id)
  WHERE owner_user_id IS NOT NULL AND organization_id IS NULL;
CREATE INDEX IF NOT EXISTS avenor_workspaces_org_idx
  ON avenor_workspaces(organization_id);

ALTER TABLE avenor_users ENABLE ROW LEVEL SECURITY;

COMMIT;
