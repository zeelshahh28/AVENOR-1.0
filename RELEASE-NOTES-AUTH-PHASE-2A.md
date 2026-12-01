# AVENOR Authentication Phase 2A — Supabase Auth integration

## Implemented in this package
- Supabase Auth email/password registration endpoint (`/api/auth/register`).
- Signup redirect to the local `/auth/confirm` callback.
- Server-side verification of the Supabase email token hash before creating an AVENOR session.
- Supabase email/password login when `AUTH_MODE=supabase`.
- Server-side Supabase sign-out on AVENOR logout.
- Login page registration form, shown only when Supabase mode is enabled.
- Legacy single-user login remains the default (`AUTH_MODE=legacy`) and continues to work when the mode is unchanged.
- Supabase calls are made from the Node.js server. The publishable key is not embedded in browser JavaScript.

## Configure locally
1. Back up the working AVENOR folder.
2. Merge this package into the project, preserving `.env`, `database/prod-ca-2021.crt`, `.avenor-sessions.json`, and `.avenor-integrations.enc`.
3. Confirm `.env` contains the base project URL (no `/rest/v1` suffix) and `SUPABASE_PUBLISHABLE_KEY`.
4. Confirm Supabase Auth Site URL is `http://localhost:3000` and both `http://localhost:3000/auth/confirm` and `http://127.0.0.1:3000/auth/confirm` are allowed redirect URLs.
5. Keep `AUTH_MODE=legacy` for the first startup check. Start AVENOR and verify the existing administrator login still works.
6. Then set `AUTH_MODE=supabase`, restart AVENOR, and test registration with an email address permitted by Supabase's default email sender.
7. Use a new test account first. Do not remove the existing administrator credentials until the new flow is confirmed.

## Important limitations / not yet implemented
- Supabase's default email sender has restrictive testing limits; public email delivery is not configured.
- One active session per email is not yet enforced atomically.
- Existing workspace JSONB data is not yet migrated to user IDs.
- Organization creation, roles, exact-email invitations, case assignment and case-level password checks are not yet implemented.
- Database row-level authorization policies and production deployment review remain required before public access.

Keep `HOST=127.0.0.1`. Do not expose AVENOR publicly. Do not put a Supabase secret key in the browser or `.env` shared with others.
