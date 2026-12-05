# AVENOR — Current status after hardening pass

**Snapshot:** AVENOR 1.0 source supplied on 1 December 2026 and updated in this hardening working copy.

## Completed in this working copy

- Supabase access tokens retained for logout are encrypted with AES-256-GCM using a key derived from the server session secret; refresh tokens are not stored in AVENOR sessions.
- Migration `011-session-expiry-maintenance.sql` invalidates legacy sessions containing plaintext Supabase tokens and adds the expiry-cleanup index.
- Expired PostgreSQL session rows are deleted at startup and every 15 minutes.
- Network diagnostics are disabled by default, require a verified Supabase account when enabled, are rate-limited, and allow only TCP ports 80 and 443.
- IPv4 and IPv6 address filtering uses explicit CIDR checks for non-public and special-purpose ranges, including documentation and 6to4 IPv6 space.
- Evidence filename sanitization preserves numeric zeroes and removes path traversal components and NUL bytes.
- Case-report printing uses an external same-origin script rather than an inline event handler.
- Registration failures return a generic response rather than raw Supabase error details.
- Password hashing and verification use asynchronous `crypto.scrypt` calls.
- Application startup validates required database tables; runtime `CREATE TABLE` statements have been removed. Migration `001` now creates the baseline workspace table.
- JavaScript syntax checking covers all project JavaScript files outside dependencies.
- Added focused security-helper and regression tests.

## Local verification

- `npm run syntax-check`: passed.
- `npm test`: 20 tests passed.
- Tests include helper-level checks for filename sanitization, IPv4/IPv6 filtering and authenticated token encryption, plus source-level regression checks for the affected server routes.

## Not verified / remaining release blockers

- No live Supabase database was connected; migrations `001`–`011` have not been executed against the user's project.
- No real multi-account integration test was run against PostgreSQL. Cross-organization isolation, membership changes, case grants, evidence access and role boundaries still require a dedicated test database and multiple test accounts.
- Supabase registration, email verification, sign-in, logout and upstream token revocation were not exercised live.
- Private evidence Storage upload/download/delete and hash verification were not exercised against the live bucket.
- No browser end-to-end test or manual print-dialog test was performed.
- No penetration test, dependency advisory review, malware scanning, backup/restore test or independent security review was performed.
- Network diagnostics remain disabled by default. Do not enable them on a public deployment without an explicit operational need and review.
- The application still binds to localhost. It is not approved for public AWS deployment or real customer evidence.

## Decisions still needed

- Select a project license before adding a `LICENSE` file. No license has been invented or applied.
- Review the GitHub Actions CI workflow and dependency audit results after the first remote run.
- Complete live Supabase migration and multi-account verification before deployment planning resumes.
