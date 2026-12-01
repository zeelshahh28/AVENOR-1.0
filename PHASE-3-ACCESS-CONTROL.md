# AVENOR Phase 3 — Access control and session hardening

## Included
- Database-backed single-active-session registry for Supabase accounts. A new login replaces the previous account session; subsequent requests from the old session are rejected.
- Logout removes the active session registry entry.
- Organization member role changes (Owner/Admin authorization; Owner cannot be demoted through this endpoint; Admin cannot change another Admin).
- Server-side organization case listing and creation with membership and role checks.
- Case-specific password hashing with Node `crypto.scrypt`, timing-safe verification, a rate-limited unlock endpoint, and a 15-minute session unlock window.
- Explicit case access grants for team members. Organization membership alone does not grant access to Analyst/Viewer cases; Owner/Admin can manage cases.
- Audit entries for role changes, case creation, case access grants and case password changes.
- Organization page controls for role updates, case creation, and unlocking cases.

## Install
1. Back up your current project folder.
2. Extract this ZIP over a copy of your current AVENOR project. Do not replace your `.env` file.
3. In Supabase SQL Editor, run `database/migrations/004-access-control-and-sessions.sql` after migrations 001, 002 and 003. It is additive and idempotent.
4. Restart AVENOR and sign out/sign in on each account. Older sessions are intentionally rejected because they do not have a matching active-session registry row.

## Role model
- Owner: full organization control; can invite/manage members and cases.
- Admin: organization administration and case management; cannot modify/remove another Admin or Owner.
- Analyst: can create cases and access cases explicitly granted to them.
- Viewer: read-only organization membership; can access only cases explicitly granted to them.
- Every team case requires both organization membership and a case-password unlock. Case unlock expires after 15 minutes or when the session ends.

## Verification status
- `node --check server.js` and `node --check js/organization.js` pass in the build environment.
- This package has not been run against your live Supabase database, and no two-account authorization test has been executed from this environment.
- The existing individual `/api/workspace` remains private to the authenticated individual account. Team case APIs are separate; existing investigation history is not automatically migrated into organization cases.
- PostgreSQL RLS is enabled as defense in depth, but the backend uses a private database connection. Backend authorization is the enforcement boundary.
- The Express session store remains a local file store. The DB registry enforces one active account session on a single app instance, but multi-instance/production deployment still needs a shared managed session store.

## Not production-ready yet
- Shared session storage for multi-instance deployment.
- CSRF protection beyond same-origin checks, and deployment-specific proxy/cookie configuration.
- Full automated integration tests against a staging Supabase project.
- End-to-end UI for granting/revoking individual case access to specific members and full case report CRUD.
- SMTP, branded email templates, production domain/HTTPS, backups/monitoring, and independent penetration testing.

## Case-level member access management update

The organization workspace now includes manager-only controls to list active case grants, grant a case to an active organization member, and revoke a grant. Grant/revoke operations are checked on the server against current organization membership and owner/admin role, and are written to the audit log. Revoking a grant blocks subsequent case reads/unlocks even if a member previously unlocked the case in their session. The case password remains a separate required factor.

No new database migration is required; these controls use the `avenor_case_access` and `avenor_audit_logs` tables created by migration 004.
