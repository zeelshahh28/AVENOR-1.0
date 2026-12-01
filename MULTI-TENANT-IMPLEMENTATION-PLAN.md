# AVENOR Multi-Tenant Foundation — Phase 1

This is an additive database foundation for the agreed access model:

- Individual accounts own private workspaces.
- Team organizations have email-bound invitations and memberships.
- Roles: owner, admin, analyst, viewer.
- Case access can be assigned to named members.
- Each case can have a separate password hash.
- One active session row per user account.
- Audit events can be recorded for security-sensitive actions.

## Apply the migration

1. Back up the Supabase project first.
2. Open Supabase → SQL Editor → New query.
3. Paste and run `database/migrations/001-multitenant-foundation.sql`.
4. Confirm the new `avenor_*` tables appear in Table Editor.
5. Do not enable public Data API grants for these tables.

The migration is additive. It does not drop or rewrite the existing `avenor_workspaces` table or its JSONB data.

## Important implementation boundary

This phase creates schema only. It does NOT yet turn on public registration, invitations, team switching, case-password checks, or single-session login. Those require server-side routes, verified-email delivery, session middleware, authorization checks on every case/report endpoint, and migration of existing workspace data to user IDs. Keep the current private login active until those are implemented and tested.

The current Node backend uses a private PostgreSQL connection. RLS is enabled as defense-in-depth, but because a privileged backend connection can bypass RLS, the application must enforce user/organization/case authorization itself. Never put the database URL, service-role key, password hashes, or session secrets in browser code.

## Required behavior for the next implementation phase

- Registration: verify email before account activation.
- Invitations: bind each invitation to a normalized email; accept only after that exact email is verified. Store only a hash of a random invitation token; expire and revoke invitations.
- Sessions: atomically replace the user's active session on login. Validate it on every authenticated request. Revoke the previous session even under concurrent login attempts.
- Individual workspace: owner_user_id only; no organization membership grants access.
- Team workspace: require active membership AND explicit case assignment AND successful case-password verification.
- Case passwords: hash with scrypt/Argon2id, never store plaintext; rate-limit attempts and log events. Do not place the password in URL, localStorage, or logs.
- Recovery: provide a secure case-password reset workflow for authorized owners/admins.
