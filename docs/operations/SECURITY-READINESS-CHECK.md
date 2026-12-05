# AVENOR security readiness checker

Run:

```bash
npm run security-check
```

The read-only checker inspects local runtime configuration, migrations 001–010, PostgreSQL connectivity, required AVENOR tables, row-level-security flags, session expiry index, integration owner index, orphaned integration rows, private evidence storage configuration and selected static route/UI safeguards. It writes `SECURITY-READINESS-RESULTS.json` with restrictive file permissions.

## Important limitations

- This is a configuration/schema smoke check plus static source checks, not a penetration test or proof of tenant isolation.
- RLS being enabled does not prove that the Node server's database role is least-privileged. The application must continue enforcing authorization in every server route.
- It does not create or modify tables, alter data, test real user login, upload files, or test cross-account/cross-organization access.
- If `DATABASE_URL` is absent, database checks are skipped and the command exits non-zero. Configure the private server `.env` before running it.
- The cloud evidence configuration check will fail when Supabase Storage is not configured; local private disk is for local development only.
- Do not share `.env`, database URLs, service-role keys, session cookies, encryption keys, or a result file if it contains environment-specific error details.

Use `npm test` for the separate static regression suite and `npm run syntax-check` for JavaScript syntax checks. Neither replaces live authorization tests or independent security review.
