-- AVENOR private evidence-file metadata. File bytes are stored outside public static
-- directories by the Node service. Apply after migrations 001–006.
BEGIN;
CREATE TABLE IF NOT EXISTS avenor_case_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES avenor_cases(id) ON DELETE CASCADE,
  storage_name TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 120),
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg','image/webp','text/plain','text/csv')),
  byte_size BIGINT NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 CHAR(64) NOT NULL,
  created_by UUID NOT NULL REFERENCES avenor_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS avenor_case_files_case_time_idx ON avenor_case_files(case_id,created_at DESC);
ALTER TABLE avenor_case_files ENABLE ROW LEVEL SECURITY;
COMMIT;
