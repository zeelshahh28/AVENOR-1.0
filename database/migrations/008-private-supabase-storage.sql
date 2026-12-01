-- Optional private Supabase Storage support for case evidence.
-- Apply after migrations 001–007. Existing rows remain local until explicitly migrated.
BEGIN;
ALTER TABLE avenor_case_files
  ADD COLUMN IF NOT EXISTS storage_backend TEXT NOT NULL DEFAULT 'local'
    CHECK (storage_backend IN ('local','supabase')),
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT,
  ADD COLUMN IF NOT EXISTS storage_path TEXT;
UPDATE avenor_case_files SET storage_path=storage_name WHERE storage_path IS NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='avenor_case_files_storage_location_check') THEN
    ALTER TABLE avenor_case_files
      ADD CONSTRAINT avenor_case_files_storage_location_check
      CHECK (
        (storage_backend='local' AND storage_bucket IS NULL AND storage_path IS NOT NULL) OR
        (storage_backend='supabase' AND storage_bucket IS NOT NULL AND storage_path IS NOT NULL)
      );
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS avenor_case_files_storage_backend_idx
  ON avenor_case_files(storage_backend,storage_bucket);
COMMIT;
