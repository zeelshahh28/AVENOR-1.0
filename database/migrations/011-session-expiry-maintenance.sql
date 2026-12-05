-- Remove legacy session payloads that stored Supabase bearer tokens in plaintext.
-- This intentionally signs users out once after upgrade; they can sign in again safely.
-- Add indexes used by periodic expiry cleanup for both session registries.
BEGIN;
DELETE FROM avenor_http_sessions
WHERE sess ? 'supabaseAccessToken' OR sess ? 'supabaseRefreshToken';
DELETE FROM avenor_sessions WHERE expires_at <= NOW();
CREATE INDEX IF NOT EXISTS avenor_http_sessions_expire_idx
  ON avenor_http_sessions(expire);
CREATE INDEX IF NOT EXISTS avenor_sessions_expires_at_idx
  ON avenor_sessions(expires_at);
COMMIT;
