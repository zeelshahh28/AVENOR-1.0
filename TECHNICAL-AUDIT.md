> **Historical audit note:** This document describes an earlier project snapshot and is not the current implementation inventory. See `CURRENT-STATUS.md` and `PHASE-8-COMPLETION-NOTES.md` for the newer Phase 7–10 code baseline. Older statements about local-file sessions, missing organizations/case access, and missing per-user integration storage are superseded by later migrations and server code. Live testing and production blockers listed in the current status remain unresolved.

# AVENOR Technical Audit

Audit basis: the supplied `AVENOR-Homepage-Professional-Refinement.zip` project snapshot. This is a source-code/static review plus syntax and HTML parsing checks; it is not a penetration test, live provider test, or production certification.

## Changes applied in this refinement

1. **Integration Centre desktop layout** — expanded the content container to a 1,520px maximum on large screens, increased usable card width and padding, improved form control sizing, reduced excessive vertical gaps, and retained single-column mobile/tablet behaviour.
2. **Custom AI investigation bug** — the custom AI path referenced `prompt` before it was declared (the declaration was inside the native-provider branch). Prompt construction now occurs before provider selection, so custom AI receives the same indicator, question and source evidence context.
3. **Local server exposure** — Express previously called `listen(PORT)` without a host, which can bind to all interfaces. It now defaults to `127.0.0.1`; an explicit `HOST` override is available for intentional deployments.
4. **Outbound redirects** — the shared fetch helper now rejects redirects. This reduces the risk of a custom endpoint redirecting requests to a different destination and avoids forwarding credentials through redirects.
5. **Custom auth header validation** — custom HTTP header names are now validated before storage/use.
6. **Documentation alignment** — README now lists the eight native investigation sources and describes the separate Cloudflare DNS utility, local-only default bind, and remaining production requirements.

## Confirmed project capabilities in this snapshot

- Eight native investigation sources are wired in `server.js`: VirusTotal, AbuseIPDB, URLhaus, AlienVault OTX, Shodan, ThreatFox, MalwareBazaar and RIPEstat.
- Intelligence UI exposes all eight source checkboxes.
- Cloudflare DNS is a separate Network Lab feature.
- AI runtimes: Ollama, LM Studio and llama.cpp; each requires its own local server/model to be running.
- Custom AI and custom JSON API credentials are encrypted at rest using AES-256-GCM when `AVENOR_ENCRYPTION_KEY` is configured.
- Helmet security headers, a JSON body limit and a global API rate limit are present.
- Investigation history/analytics are browser-local, not server-synchronised.

## Remaining risks / recommended before any public deployment

### High priority

- **No user authentication or session boundary.** This is acceptable only for a trusted local single-user setup bound to loopback. Do not expose the service to a LAN or public network without authentication and authorization.
- **Custom endpoint DNS rebinding / TOCTOU.** The app resolves a hostname and checks its addresses before the later `fetch`; the fetch performs its own resolution. Redirects are now rejected, but DNS pinning/controlled egress is still needed for robust SSRF protection.
- **State-changing routes lack CSRF protection.** Add CSRF protection and origin checks if browser access is ever allowed from untrusted origins or if authentication is introduced.

### Medium priority

- **Response size limits.** Provider responses are parsed as JSON without an explicit streamed response-size cap. Add bounded response reading before production use.
- **Persistent storage lifecycle.** Custom integrations are stored in one encrypted local file. Add backup/restore, rotation and recovery procedures; losing `AVENOR_ENCRYPTION_KEY` makes stored credentials unreadable.
- **Provider-specific semantics and quotas.** Confirm each API's current terms, supported indicator types, rate limits and response schema against live accounts. A configured key does not guarantee entitlement or successful lookup.
- **Logging and audit trail.** Add structured, redacted operational logs and per-investigation audit records if multiple analysts will use the application.
- **Automated tests.** Add unit tests for indicator validation, provider mapping, custom endpoint validation, error handling and analytics calculations; add mocked integration tests so API credentials are not needed in CI.

### Operational notes

- Use `.env.example` as the template and keep the real `.env` out of source control.
- Generate a unique random `AVENOR_ENCRYPTION_KEY` of at least 32 characters before saving custom credentials.
- The default server host is now `127.0.0.1`. Only change `HOST` deliberately and only after adding suitable access controls.
- Provider results and AI summaries are investigative assistance, not a definitive verdict. A missing result is not proof of safety.

## Validation performed for this package

- `node --check server.js` passed.
- `node --check` passed for all files under `js/` and `data/`.
- Python's HTML parser successfully parsed each top-level HTML page.
- Browser rendering, npm dependency installation, live API calls and real-key credential tests were not performed in this environment.

## Authentication update (single-user local mode)

Implemented a single administrator login flow with scrypt password hashing, login rate limiting, session regeneration on successful sign-in, HTTP-only SameSite=Strict cookies, an eight-hour expiry, protected application pages and protected `/api` routes. Account creation is intentionally disabled; use `npm run setup-admin` to configure the sole account in the local `.env` file.

Deployment limitation: this build uses express-session's default in-memory store. It is appropriate only for a private local development/demo instance; sessions are cleared when the process restarts and it is not a production persistent session store. Before public deployment, use HTTPS, a persistent session store, CSRF protection for state-changing requests, stronger operational controls, and a security review. Do not expose this server directly to the public internet.
