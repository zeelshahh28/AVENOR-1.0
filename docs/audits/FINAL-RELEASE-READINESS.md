> **Historical audit note:** This document describes an earlier project snapshot and is not the current implementation inventory. See `CURRENT-STATUS.md` and `PHASE-8-COMPLETION-NOTES.md` for the newer Phase 7–10 code baseline. Older statements about local-file sessions, missing organizations/case access, and missing per-user integration storage are superseded by later migrations and server code. Live testing and production blockers listed in the current status remain unresolved.

# AVENOR — Final Release Readiness Audit

Audit date: 2026-11-29

## Release decision

**Not ready for public deployment.** This package is for local development and controlled testing only. Do not expose it publicly or remove the localhost guard until the blockers below are resolved and tested.

## Checks performed

- `node --check server.js` — passed.
- `node --check js/organization.js` — passed.
- `node --check js/login.js` — passed.
- `node --check js/auth-ui.js` — passed.
- `node --check js/intelligence.js` — passed.
- Migrations 001–004 and authentication, organization, invitation, case, workspace, integration, and investigation routes were inspected statically.
- `.env`, `.avenor-sessions.json`, and `node_modules` are excluded from this archive.

These are static checks only. They do not prove database migration success, live authorization correctness, or end-to-end security.

## Blocking items before public launch

1. **Shared session storage:** Express sessions are stored in a local JSON file. The database registry supports one active account session, but this file store is not suitable for multiple app instances or production replicas. Move sessions to a managed PostgreSQL/Redis-backed store and test concurrent logins.
2. **Localhost-only deployment guard:** `server.js` intentionally throws unless `HOST` is localhost. This is a safety guard. Do not remove it until HTTPS, proxy trust, secure cookies, shared sessions, and deployment configuration are completed.
3. **Organization case content:** Case metadata, password unlock, and access grants exist, but full investigation/report CRUD is not integrated into organization cases. Existing personal workspace history is not automatically converted into team cases.
4. **Case access administration:** A grant endpoint exists, but a complete UI/workflow to list, grant, revoke, and audit per-member case access is still required.
5. **Global integration storage:** Custom integrations are stored in a local application-wide file, not isolated by user or organization. Do not enable this build for untrusted multi-tenant users until integrations are scoped and encrypted per owner/organization.
6. **Automated security tests:** A complete staging test suite for cross-user, cross-organization, role-escalation, invitation, case-password, session-revocation, CSRF, and abuse scenarios is still needed.
7. **CSRF and deployment review:** Same-origin checks are present, but production-specific CSRF, proxy, CORS, cookie, and reverse-proxy configuration still require review.
8. **Operations:** Backups, restore drills, monitoring, alerting, database connection limits, incident response, and dependency vulnerability scanning must be configured.

## External tasks requiring your provider accounts

- Choose/configure production domain and DNS.
- Provision hosting and TLS.
- Configure transactional email/SMTP and sender-domain DNS (SPF, DKIM, DMARC).
- Configure production Supabase redirect URLs and site URL.
- Set production secrets in the hosting provider's secret manager.
- Configure database backups and monitoring.
- Run live multi-account and multi-organization acceptance tests against the actual Supabase project.
- Arrange independent penetration testing before handling real customer data.

These require account-owner actions, provider access, a domain/hosting choice, and real credentials. Do not paste private keys, service-role keys, database passwords, or `.env` contents into chat.

## Local test sequence

1. Back up the current AVENOR folder.
2. Extract this archive over a copy of the current project. Keep your `.env` and Supabase CA certificate private and unchanged.
3. Confirm migrations 001, 002, 003, and 004 have been applied successfully in order. If a migration errors, inspect the exact error before retrying.
4. Start AVENOR bound to localhost only.
5. Test with two verified accounts:
   - Owner creates an organization and invites the second verified email.
   - Invited user signs in with that exact email and accepts.
   - A non-member cannot view the organization.
   - Viewer cannot create or change organization resources.
   - Analyst can create a case but cannot manage membership.
   - Owner/Admin can manage members and cases.
   - A user without a case grant cannot unlock/read that case.
   - A wrong case password fails; a correct password unlocks only for the stated period.
   - Sign in from a second browser/device with the same account; confirm the first session is rejected.
   - One organization's data is never returned to a different organization.
6. Keep public registration and public deployment disabled until all tests pass and the blockers are resolved.

## Important implementation boundary

The backend uses a private PostgreSQL connection. Supabase RLS is defense in depth, not the primary authorization boundary. Every API must enforce user, organization, role, and case authorization in server-side code. Hiding a frontend button is not security.

## Scope status

| Area | Status |
|---|---|
| Supabase email/password auth foundation | Implemented; live regression test required |
| Email verification flow | Implemented; SMTP delivery remains provider-limited |
| Individual workspace ownership | Implemented; migration and cross-account test required |
| Organization creation/invitations | Implemented; invitation flow previously manually tested |
| Owner/Admin/Analyst/Viewer checks | Implemented in available organization endpoints; full route coverage test required |
| One active session registry | Implemented; production session store remains outstanding |
| Case password hashing/unlock | Implemented for basic case endpoints; end-to-end case workflow incomplete |
| Per-member case access | Backend grant endpoint exists; revoke/list UI incomplete |
| Team investigation/report CRUD | Not complete |
| User/org-scoped custom integrations | Not complete |
| Production deployment and email | Not configured |
| Independent security review | Not done |
