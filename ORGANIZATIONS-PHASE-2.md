# AVENOR Organizations & Invitations — Phase 2

## Included
- Organization creation by verified Supabase accounts.
- Organization membership with Owner, Admin, Analyst and Viewer roles.
- Invite creation for a specific email, one-time random token stored only as SHA-256 hash, seven-day expiry, revocation and acceptance.
- Invitation acceptance requires a signed-in, verified AVENOR account whose email exactly matches the invited address. Forwarding the URL does not transfer access.
- Server-side membership and role checks for organization management.
- Audit events for organization creation, invitation lifecycle and member removal.
- Organization management page at `/organization.html`.

## Install
1. In Supabase SQL Editor, run `database/migrations/003-organizations-invitations.sql` after Phase 1 migration 002.
2. Replace the project files with this package. Preserve your local `.env`, CA certificate and runtime session/integration files; they are not included.
3. Run `npm start` and open `http://localhost:3000/organization.html`.

## Invitation delivery limitation
This build does not send outbound email. It creates a single-use invitation URL for the organization admin to copy and send manually. The link expires in seven days and acceptance is bound to the exact verified email stored on the invitation. Configure a trusted email provider before enabling automatic delivery.

## Security and scope notes
- PostgreSQL backend credentials remain server-only. RLS is enabled as defense-in-depth; Node routes enforce authorization.
- Owner and Admin can invite. Admin cannot remove Owner or another Admin. Owner cannot be removed through this endpoint.
- This phase does not yet implement organization-scoped case/workspace data routing, full role-based access to every existing AVENOR feature, case passwords, or one-active-session-per-email. Do not expose publicly until those phases and security tests are complete.
- The existing personal workspace API remains individual-only. Organization workspace segregation is a separate next phase.
