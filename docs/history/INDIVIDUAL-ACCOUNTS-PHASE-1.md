# AVENOR — Individual Accounts Phase 1

## Included
- Supabase-authenticated accounts are mapped to an internal AVENOR user record.
- Email verification is required before the server creates the AVENOR individual account record.
- Individual PostgreSQL workspaces are selected by the authenticated internal user ID, not by a browser-supplied email.
- Workspace writes are bound to the authenticated user ID and reject a conflicting existing owner.
- Existing same-email PostgreSQL workspace rows are attached to the verified account on first successful sign-in, if they are not already owned.
- Investigation history and case browser-storage keys are namespaced by the authenticated AVENOR user ID to prevent one account from reusing another account's local browser data.
- PostgreSQL is required for individual-account workspace storage; the API fails closed instead of silently falling back to shared browser-local data.

## Database
Run `database/migrations/002-individual-workspace-ownership.sql` in the Supabase SQL Editor. The migration is additive and safe to rerun. The server also performs the required additive schema checks when it initializes the workspace database.

## Important limits
This phase implements individual-account identity mapping and private workspace ownership. It does not yet implement organizations, invitations, role permissions, case-level passwords, one-active-session-per-email enforcement, or production deployment hardening. Do not expose AVENOR publicly yet.

## Verification checklist
1. Confirm the migration succeeds in Supabase.
2. Sign in with the verified account.
3. Open Intelligence and confirm PostgreSQL storage is connected.
4. Create a test investigation/case and wait for the save status.
5. Sign out, register and verify a second test account, then sign in.
6. Confirm the second account sees an empty workspace and cannot see the first account's records.
7. Sign back into the first account and confirm its records remain.

Do not use an account with important data as the second test account. Do not share `.env`, database URLs, passwords, access tokens, or service-role keys.
