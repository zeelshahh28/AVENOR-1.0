# AVENOR 1.0 — Source Audit and Handoff

**Audit basis:** `AVENOR-Phase-8-Complete-Update 2.zip` supplied in this conversation.  
**Audit type:** Source review, archive hygiene review, JavaScript syntax check and repository regression tests.  
**Decision:** Suitable for controlled local testing and continued development. **Not approved for public deployment or real customer evidence.**

## Work completed in this pass

1. Inspected the project archive and its source/documentation inventory.
2. Confirmed that the archive contained an actual project source tree, not only a handoff prompt.
3. Kept the supplied source architecture; no rewrite or destructive database change was made.
4. Added a 2 MB streamed response limit to native provider JSON requests. Oversized responses are cancelled and invalid JSON is rejected.
5. Added regression checks for response limits, Git exclusions and protected static hosting.
6. Rewrote the main README to reflect the current Phase 8–10 feature set and clearly state deployment boundaries.
7. Updated the current project status note and reran automated checks.
8. Prepared a clean source archive without `node_modules`, macOS metadata files or environment-specific security result output.

## Implemented capabilities found in the supplied code

- Supabase email/password authentication and email verification flow.
- PostgreSQL-backed Express sessions and a one-active-session-per-account registry.
- Individual workspaces, organizations, invitations and Owner/Admin/Analyst/Viewer roles.
- Investigation cases, status/severity/assignment, case password unlock and explicit case access grants.
- Case evidence records, timeline events, reports and saved-investigation snapshot links.
- Private evidence upload/download/delete with file type/signature checks, a 10 MB size limit and SHA-256 integrity verification.
- Optional private Supabase Storage support for evidence files.
- Per-user encrypted custom AI/API integrations.
- Eight native threat-intelligence provider adapters.
- Local AI adapters for Ollama, LM Studio and llama.cpp.
- Network Intelligence Lab utilities including subnet calculation, DNS lookup, restricted TCP diagnostics, packet analysis and learning explorers.

These are code-presence findings. They do not prove every workflow works against a live Supabase project.

## Validation run in this environment

| Check | Result | Meaning |
|---|---|---|
| `npm test` | PASS — 8 tests | Repository static regression tests passed |
| `npm run syntax-check` | PASS | Configured JavaScript files parsed successfully by Node |
| Archive scan | PASS with hygiene notes | No actual `.env` file found; `.env.example` only |
| Live Supabase test | NOT RUN | Private credentials and user project access were not supplied |
| Migration execution | NOT RUN | No database changes were made |
| Browser end-to-end test | NOT RUN | No authenticated browser session or live database was available |
| Multi-account isolation test | NOT RUN | Requires at least two live verified accounts |
| Penetration test | NOT RUN | Requires a scoped security test |

## Changes made

- `server.js`: native provider JSON responses now have a 2 MB streamed size limit and reject invalid JSON.
- `tests/phase8-regression.test.js`: three additional static regression checks.
- `README.md`: rewritten feature, setup and security documentation.
- `CURRENT-STATUS.md`: updated test count and audit note.
- `package.json`: description aligned with current product positioning.

## Release blockers

1. Verify migrations 001–010 against the actual Supabase migration history. Apply only missing migrations, after a database backup.
2. Confirm the private evidence bucket and server-side service-role configuration in the user's local environment. Do not share the service-role key.
3. Test evidence upload, download, deletion and hash verification against the live private bucket.
4. Test account registration, email verification, login/logout, session replacement and expiry.
5. Test Owner/Admin/Analyst/Viewer permissions, case grants and password expiry using multiple accounts and separate organizations.
6. Add malware scanning and define retention, backup and restore procedures for evidence.
7. Configure transactional email, domain/DNS, HTTPS, hosting secrets, monitoring and incident response.
8. Complete independent security testing and deployment review.

## Archive hygiene

- No real `.env` file was present in the supplied ZIP; only `.env.example` was present.
- The database CA certificate is a public trust certificate, not a private key. It is retained unchanged in the clean archive because the Supabase TLS configuration references it. Do not confuse it with a private certificate/key.
- `node_modules` is excluded; install dependencies with `npm ci`.
- `.DS_Store` and `__MACOSX` metadata are excluded.
- `SECURITY-READINESS-RESULTS.json` is excluded from the clean archive because it is environment-specific and can reveal local configuration state.
- `.gitignore` excludes `.env`, `node_modules`, private evidence, session files and local security results.

## Important operational boundary

The server is deliberately localhost-only. Do not remove the host guard or set a public host. This package is not a production deployment and does not claim certification, independent security validation or production readiness.

## Login visibility correction (December 1, 2026)

The `/login.html` route intentionally redirects an already-authenticated session to `/index.html`. This is expected session behavior, not deletion of the login page. The dashboard navigation now has a clearly styled Sign out control. It calls the existing `POST /api/auth/logout` endpoint and redirects to `/login.html` only after the server confirms logout. If logout fails, the control is restored and an error is shown instead of silently redirecting back into the authenticated dashboard.

Regression coverage was added for the authenticated sign-out control. Current local checks: 9 tests passed; JavaScript syntax check passed. These checks do not verify a live PostgreSQL/Supabase session.
