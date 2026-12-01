# Private case evidence files (Phases 7–8)

## What is included
- Authenticated upload/list/download/delete endpoints for case files.
- Every endpoint rechecks organization membership, explicit case access and the 15-minute case-password unlock.
- Uploads are limited to 10 MB and PDF, PNG, JPEG, WebP, TXT and CSV.
- Content signatures are checked for PDF and image formats; text files containing NUL bytes are rejected.
- Files receive random storage names and SHA-256 metadata; downloads verify both size and SHA-256 before returning bytes.
- File metadata records whether bytes are stored on private local disk or in a private Supabase Storage bucket.
- The Supabase service-role key is read only by the server and is never sent to browser code.
- The private local evidence directory is not among Express static asset directories.

## Database migrations

Apply migrations 001–007 in their original order if not already applied. The additional migrations are:

- `008-private-supabase-storage.sql` — adds storage backend, bucket and object-path metadata. Existing rows are marked local and receive their existing filename as storage path.
- `009-case-reports.sql` — adds editable case reports.
- `010-case-investigation-links.sql` — adds snapshot links for saved investigations.

Back up the project and database first. Do not rerun earlier migrations that have already been applied.

## Private Supabase Storage setup

1. Set `SUPABASE_SERVICE_ROLE_KEY` in the server's private `.env` or secret manager. Never put it in browser JavaScript or commit it.
2. Set `SUPABASE_PRIVATE_EVIDENCE_BUCKET=avenor-private-evidence` (or another bucket name).
3. The migration utility can create the bucket as private when it is absent. Existing buckets must be confirmed private.
4. Existing local files can be migrated with `npm run migrate-evidence` (dry run), then `npm run migrate-evidence -- --apply`. The script verifies file size and SHA-256 and retains the local copy.
5. Test upload, download, delete and hash verification with multiple accounts. Confirm the bucket has no public access.

When cloud configuration is absent, local development uses the private local directory. In `NODE_ENV=production`, new evidence uploads fail closed unless private Supabase Storage is configured.

## Security limitations

- File signature checks are not malware scanning. Add malware scanning before accepting untrusted uploads in production.
- Backups, retention policies and restore tests must cover both PostgreSQL metadata and the private Storage bucket.
- No signed public download URLs are created. The authenticated Node API streams files after checking membership, case grant and case-password unlock.
- Supabase Storage behavior has not been live-tested against the user's project in this environment.
