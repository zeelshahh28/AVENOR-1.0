# AVENOR Multi-user Infrastructure Update

## Included

- Express sessions now use PostgreSQL (`avenor_http_sessions`) instead of a local JSON session file.
- The existing `avenor_sessions` account registry remains responsible for one-active-session-per-account enforcement.
- Custom AI and API integrations are stored per AVENOR user (`owner_user_id`). A user can list, test, or delete only their own integrations.
- Integration configuration, including API credentials, is encrypted at application level with AES-256-GCM before storage.
- Custom integrations are no longer loaded from a shared `.avenor-integrations.enc` file.
- Existing localhost-only binding is preserved.

## Database

Run `database/migrations/006-postgres-sessions-and-private-integrations.sql` after migrations 001–005. The server also creates these two tables idempotently during startup as a deployment convenience; the migration remains the documented schema source.

## Required environment variables

- `DATABASE_URL`: private PostgreSQL connection string.
- `AVENOR_SESSION_SECRET`: random secret of at least 32 characters.
- `AVENOR_ENCRYPTION_KEY`: random secret of at least 32 characters. Keep it stable and backed up securely; losing it makes stored custom integration credentials unreadable.
- Existing Supabase variables and TLS CA configuration remain required as before.

Do not commit `.env` or send it with project ZIPs. Rotate credentials if they have ever been exposed.

## Scope and limitations

- Custom integrations are currently account-private, not organization-shared. Organization-wide integration sharing needs an explicit owner/admin interface and organization-level authorization rules before enabling it.
- No production network binding was enabled. `HOST` remains restricted to loopback.
- The session table is shared across app instances, but one-active-session enforcement still uses the separate `avenor_sessions` row per account.
- Run functional tests with two separate accounts before relying on isolation. This static package check is not a live Supabase or penetration test.
- Back up PostgreSQL and the encryption key together. Restoring the database without the matching encryption key will not restore the ability to decrypt credentials.
