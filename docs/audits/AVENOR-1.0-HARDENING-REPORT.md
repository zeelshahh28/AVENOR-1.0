# AVENOR 1.0 — Hardening report

**Review date:** 1 December 2026  
**Source:** Latest user-supplied `AVENOR-1.0-Final(1).zip` (without `.env`)  
**Scope:** Static source review, targeted code changes, helper tests, regression tests and JavaScript syntax validation.

## Changes made

| Area | Change |
|---|---|
| Supabase session credentials | Store only an AES-256-GCM encrypted access token for upstream logout; do not persist the refresh token. The encryption key is derived from `AVENOR_SESSION_SECRET` using HKDF. |
| Legacy session cleanup | Migration 011 deletes old Express sessions containing plaintext Supabase token fields, requiring affected users to sign in again. |
| Session expiry | Clean expired rows in `avenor_http_sessions` and `avenor_sessions` at startup and every 15 minutes. |
| Network diagnostics | Disabled unless `NETWORK_DIAGNOSTICS_ENABLED=true`; requires a verified Supabase account, limits use to five requests per 15 minutes and permits TCP ports 80/443 only. |
| IP validation | CIDR-based IPv4/IPv6 allow/deny checks reject non-global and selected special-purpose ranges, including documentation and 6to4 ranges. |
| Evidence filenames | Preserve numeric zeroes, remove path traversal components and NUL bytes. |
| Print controls | Replace inline print event handlers with event listeners; case-report route loads a same-origin script compatible with the current CSP. |
| Registration errors | Return a generic service error instead of forwarding raw Supabase error details. |
| Password hashing | Use asynchronous `crypto.scrypt` for admin password checks and case password hash/verification. |
| Database schema | Application startup validates all required tables; runtime table creation was removed. Migration 001 now creates the baseline workspace table. |
| Source validation | Expand syntax checking to every project JavaScript file outside dependencies. |
| Repository hygiene | Move historical notes into `docs/`, update README and add GitHub Actions CI for Node 20/22, tests, syntax checks and production dependency audit. |

## Local checks

- `npm run syntax-check` — passed.
- `npm test` — 20 passed, 0 failed.
- `git diff --check` — passed.
- Conflict-marker scan — no markers found in source files.
- `.env` scan — no `.env` file found in the supplied archive or working copy.
- Git object path scan — no `.env` file path found in the included Git history.

## Checks not completed

- `npm audit --omit=dev --audit-level=high` could not reach `registry.npmjs.org` because DNS/network access was unavailable. Dependency advisories remain unverified.
- No live Supabase connection was available. Migrations 001–011 were not executed against the user's database.
- No live registration, email verification, sign-in, sign-out or session replacement test was run.
- No real multi-account PostgreSQL integration test was run. The included authorization tests are source-level regression checks, not proof of tenant isolation at runtime.
- No private Supabase Storage upload/download/delete test was run.
- No browser end-to-end or print-dialog test was run.
- No penetration test, malware scanning, backup/restore test or independent security assessment was performed.

## Deployment decision

**Not approved for public deployment or real customer evidence.** The application retains its localhost-only host guard. Complete the live migration, authentication, multi-account authorization, evidence-storage and operational checks before preparing an AWS deployment.

## Outstanding user decisions

- Choose a license (for example, MIT or Apache-2.0) before adding a `LICENSE` file. No license was selected on the user's behalf.
- Supply or approve genuine application screenshots/demo media before adding visual material to the README.
