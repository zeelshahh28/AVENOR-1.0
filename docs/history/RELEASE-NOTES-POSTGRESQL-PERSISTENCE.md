# AVENOR PostgreSQL Workspace Persistence

## Included
- Optional PostgreSQL persistence for saved investigation history and analyst cases.
- Workspace records scoped to the currently authenticated single-user account.
- Automatic table creation and a standalone SQL schema.
- First-connection migration from browser-local records when the database workspace is empty.
- Browser-local fallback when PostgreSQL is not configured or unavailable.
- A visible storage status on the Intelligence page.
- Server-side payload size and record-count limits.

## Setup
Add `DATABASE_URL` to the existing private `.env` file. Set `PGSSL=true` only if the database provider requires TLS with a trusted certificate. Run `npm install`, then restart with `npm start`. See README.md for migration behaviour and deployment limitations.

## Scope and limitations
AVENOR remains a private, single-user local application. This change does not create user registration, tenant isolation, cloud deployment, database-backed sessions, backup automation, or production SaaS readiness. Browser-local data remains available as a fallback; a database write failure is surfaced in the storage status and console.

## Checks
JavaScript syntax checks and archive-content checks are performed for this package. A live PostgreSQL connection and browser end-to-end test were not available in this build environment.
