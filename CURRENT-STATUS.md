# AVENOR — Current project status

Status based on the Phase 7 ZIP supplied on 29 November 2026 and the code changes in this update. This is a static source review; live Supabase behavior has not been verified here.

## Implemented in the current codebase

- Supabase email/password authentication foundation and verified-account checks.
- PostgreSQL-backed Express sessions plus the per-account active-session registry.
- Individual workspace ownership, organizations, invitations and Owner/Admin/Analyst/Viewer roles.
- Explicit case grants and 15-minute case-password unlock checks on case-content endpoints.
- Case status, severity and analyst assignment.
- Case evidence records, investigation timeline and HTML/print-to-PDF report export.
- Private evidence upload/list/download/delete endpoints with type signatures, size limit, SHA-256 metadata and audit events.
- Per-user encrypted custom integrations.
- Phase 8–10 additions in this update: case deletion, evidence-item deletion, persisted report CRUD, saved-investigation snapshot linking, optional private Supabase Storage backend, existing-file migration utility and static regression tests.

## New database migrations

Apply only if not already applied, in order after the previous migration: 008, 009, 010. Back up the database first.

- `008-private-supabase-storage.sql` — storage backend and object metadata.
- `009-case-reports.sql` — persisted editable case reports.
- `010-case-investigation-links.sql` — snapshot links from a user's own saved investigation history into an authorized case.

Do not rerun previously applied migrations unnecessarily.

## Verification performed in this update

- `npm test` — 8 static regression tests passed in this audit pass.
- `npm run syntax-check` — passed for the server, organization UI, intelligence UI, network lab, login/auth UI and maintenance scripts.
- No Supabase database connection, browser end-to-end test, provider integration test, object-storage test or penetration test was run.

The tests are static regression checks, not proof of access-control correctness.

## Still required before production

1. Apply migrations 008–010 in the actual Supabase project after confirming the status of earlier migrations.
2. Create/verify a private Supabase Storage bucket and set the service-role key only in the server environment.
3. Test upload, download, delete and integrity verification with separate accounts and organizations.
4. If local evidence already exists, back it up and run `npm run migrate-evidence` (dry run), then `npm run migrate-evidence -- --apply`; local copies are retained. Verify each file before cleanup.
5. Test authentication, invitation, role boundaries, case grants/passwords, session replacement, report CRUD and investigation linking with multiple real accounts.
6. Add malware scanning; file signature checks do not detect malware.
7. Configure transactional email, domain, DNS, hosting, TLS, secrets management, backups, restore drills, monitoring and incident response.
8. Perform independent security/penetration testing and a deployment review.

**Safety boundary:** `server.js` remains localhost-only. Do not change `HOST` to a public interface or remove the host guard. This update does not make AVENOR production-ready.


## Additional AVENOR 1.0 audit pass

- Added a 2 MB streamed response cap and invalid-JSON rejection to native provider HTTP responses.
- Expanded static regression coverage for provider response bounds, private runtime file exclusions and protected static-page hosting.
- Reworked the README to describe the current investigation workspace and its actual release limitations.
- Re-ran `npm test`: 8 tests passed.
- Re-ran `npm run syntax-check`: passed.

This audit was performed against the supplied source archive. It did not use the user's private `.env`, connect to Supabase, execute migrations, or perform live browser/API/security testing.
