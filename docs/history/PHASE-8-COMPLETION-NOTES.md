# AVENOR Phase 8 — Case workflow and private evidence storage

## Changes in this build
- Added case deletion for organization owners/admins. Case deletion cascades relational case data and removes its stored evidence objects first.
- Added evidence-item deletion with creator/manager authorization and audit/timeline records.
- Added persisted investigation report create, list, edit and delete APIs, plus a simple report editor in each case workspace.
- Added explicit linking of a user's own saved investigation-history snapshots into an organization case, with unlink controls and audit timeline events.
- Added evidence-file deletion controls to the organization workspace UI (the protected DELETE endpoint already existed).
- Added optional private Supabase Storage support for evidence uploads, downloads and deletion using server-side service-role credentials only.
- Added migrations 008–010 to track local-vs-Supabase storage backend and object location. Existing files remain marked local; this release does not automatically migrate existing local file bytes.
- Updated the security readiness checker to recognize migrations 008–010 and report whether cloud evidence storage is configured.

## Required setup for Supabase Storage
1. Create a **private** bucket in Supabase Storage (suggested name: `avenor-private-evidence`). Do not enable public access.
2. Apply migrations 001–010 in order if not already applied; do not rerun migrations already applied. Migrations 008–010 are additive.
3. Set `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_PRIVATE_EVIDENCE_BUCKET` in the server environment. The service-role key must never be sent to the browser or committed.
4. Restart AVENOR and upload/download/delete a test file with two different authorized accounts. Confirm the object is not accessible through a public URL.
5. Existing local files remain on disk until separately migrated. Use `npm run migrate-evidence` for a dry run and `npm run migrate-evidence -- --apply` to upload verified files and update their metadata. The script retains local copies. Back up `private-evidence/` before migration or cleanup.

## Storage behavior
- When the three cloud settings (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_PRIVATE_EVIDENCE_BUCKET`) are present, new uploads use the configured Supabase Storage bucket.
- Without cloud storage configuration, local development continues using private local disk.
- In `NODE_ENV=production`, uploads fail closed unless cloud storage is configured.
- No signed download URLs are exposed; the authenticated Node API streams the file after checking membership, case grant and case-password unlock.

## Not claimed as complete
- Existing local files are not migrated automatically; the migration script is provided but must be run with your private credentials and verified against your project.
- No malware scanner is included. Signature checks are not malware detection.
- Supabase bucket policies, live upload/download/delete behavior, cross-tenant authorization, backups and restore behavior require testing against the user's Supabase project.
- The application remains localhost-only. Do not remove the host guard or expose the server publicly based on these code changes.
- Independent penetration testing and production operations remain external release blockers.
