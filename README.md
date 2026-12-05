# AVENOR

**Explore. Understand. Build.**

AVENOR is a cybersecurity intelligence and digital investigation workspace. It is being developed to connect threat-intelligence lookups, network analysis, investigation casework, digital evidence and reporting in one workflow.

> **Project status:** Development / controlled testing. This repository is not a production-ready hosted service. Do not use it to store real customer evidence until live access-control testing, storage verification and an independent security review are complete.

## What is in this build

### Cybersecurity intelligence
- Investigate IP addresses, domains, URLs and file hashes.
- Query supported sources: VirusTotal, AbuseIPDB, URLhaus, AlienVault OTX, Shodan, ThreatFox, MalwareBazaar and RIPEstat.
- Select external API, AI-assisted or combined investigation modes.
- Use local AI runtimes: Ollama, LM Studio and llama.cpp. Each requires a compatible local model server to be running.
- Configure personal custom AI and JSON API integrations. Credentials are encrypted server-side with AES-256-GCM and are not returned by the integration-list API.
- Provider errors and unavailable sources are shown as unavailable; missing results are not treated as proof that an indicator is safe.

### Network Intelligence Lab
- IPv4 subnet calculator.
- Public DNS record lookup through Cloudflare DNS-over-HTTPS.
- Optional, rate-limited TCP connectivity checks against public hostnames on ports 80 and 443. This endpoint is disabled by default (`NETWORK_DIAGNOSTICS_ENABLED=false`).
- Browser-local classic PCAP analysis for supported Ethernet and raw IPv4 captures.
- TCP three-way handshake and OSI model learning tools.

The packet analysis workspace processes supported capture files in the browser; it does not upload them. PCAPNG and unsupported link types are not currently supported. Network diagnostics are intended only for systems the user owns or is authorised to assess.

### Accounts and investigation workspaces
- Supabase email/password authentication and email-verification flow.
- PostgreSQL-backed Express sessions and a one-active-session-per-account registry.
- Individual workspaces and organizations with Owner, Admin, Analyst and Viewer roles.
- Organization invitations and membership management.
- Investigation cases with status, severity and analyst assignment.
- Case password unlocks and explicit per-member case access grants.
- Case evidence records, timeline events and audit records.
- Private evidence file upload, download and deletion with file-size/type checks and SHA-256 integrity verification.
- Persisted case reports and links to a user's saved investigation-history snapshots.
- Optional private Supabase Storage for evidence objects. In production mode, evidence uploads fail closed unless cloud storage is configured.

## Architecture

- **Application:** Node.js 20+, Express 4
- **Frontend:** HTML, CSS and browser JavaScript
- **Database:** PostgreSQL (Supabase supported)
- **Authentication:** Supabase Auth
- **Sessions:** PostgreSQL-backed Express session store
- **Evidence storage:** private local disk for local development or private Supabase Storage
- **Security controls:** Helmet, request-size limits, rate limits, same-origin checks for state-changing API requests, server-side authorization, encrypted custom integration credentials, restricted outbound custom endpoints and bounded provider responses.

## Run locally

Use Node.js 20 or newer.

1. Copy this project to a local working directory.
2. Install dependencies:

   ```bash
   npm ci
   ```

3. Create your private environment file:

   ```bash
   cp .env.example .env
   ```

4. Configure the values in `.env`:
   - `AUTH_MODE=supabase`
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `DATABASE_URL`
   - `PGSSL=true`
   - `SUPABASE_CA_CERT_PATH`
   - a unique `AVENOR_SESSION_SECRET`
   - a unique `AVENOR_ENCRYPTION_KEY`
   - keep `NETWORK_DIAGNOSTICS_ENABLED=false` unless you have reviewed and intentionally enabled the restricted diagnostics feature

   Generate independent secrets; do not reuse one secret for both purposes. The encryption key must be backed up securely because losing it makes saved custom integration credentials unreadable.

5. Back up the database, then apply the migrations in `database/migrations/` in numeric order (`001` through `011`), but **only those that have not already been applied**. Migration `001` creates the baseline workspace table; the app validates the migrated schema at startup and does not create application tables at runtime. Migration `011` invalidates old sessions that stored plaintext Supabase tokens, so users must sign in again after applying it.

6. Start the application:

   ```bash
   npm start
   ```

7. Open `http://127.0.0.1:3000`.

The server intentionally binds to localhost. Do not change `HOST` or remove the host guard to expose the application to a LAN or the public internet. The Supabase access token retained for upstream logout is encrypted using a key derived from `AVENOR_SESSION_SECRET`; refresh tokens are not persisted in AVENOR sessions. Expired session rows are periodically removed.

## Optional intelligence provider credentials

Add only the provider keys you are authorised to use to the private server `.env` file.

| Provider | Supported indicators | Environment variable |
|---|---|---|
| VirusTotal | IP, domain, URL, hash | `VIRUSTOTAL_API_KEY` |
| AbuseIPDB | IP | `ABUSEIPDB_API_KEY` |
| URLhaus | URL | `URLHAUS_AUTH_KEY` |
| AlienVault OTX | IP, domain, URL, hash | `OTX_API_KEY` |
| Shodan | IP | `SHODAN_API_KEY` |
| ThreatFox | IOC search | `ABUSE_CH_AUTH_KEY` |
| MalwareBazaar | MD5, SHA-1, SHA-256 | `ABUSE_CH_AUTH_KEY` |
| RIPEstat | IP and domains resolved to IP | No key for public queries |

Access, quotas, pricing and permitted use depend on each provider's current account plan and terms. A configured key does not guarantee access to every endpoint.

### Local AI runtimes

- **Ollama:** default `http://127.0.0.1:11434`
- **LM Studio:** default `http://127.0.0.1:1234`
- **llama.cpp:** default `http://127.0.0.1:8080`

These are local model runtimes, not hosted AI services. Install and run a compatible model separately, then configure the matching `*_BASE_URL` and `*_MODEL` settings if you use non-default values.

## Useful commands

```bash
npm test
npm run syntax-check
npm run security-check
```

- `npm test` runs the repository's automated regression tests.
- `npm run syntax-check` checks the JavaScript source for syntax errors.
- `npm run security-check` performs a configuration/schema smoke check. It requires the private runtime configuration and database to be available. `npm audit --omit=dev` checks production dependency advisories.

Passing these checks does not prove tenant isolation, live Supabase behavior, end-to-end correctness or production security.

## Release and security limitations

Before any public deployment or handling of real customer evidence:

1. Apply and verify all required migrations in the intended Supabase project.
2. Verify private bucket configuration and test evidence upload, download, deletion and integrity with separate accounts.
3. Test authentication, email verification, invitation acceptance, session replacement and session expiry.
4. Test Owner/Admin/Analyst/Viewer permissions, case grants, case-password expiry and cross-organization isolation using multiple real accounts.
5. Add malware scanning and define evidence retention, deletion, backup and restore procedures.
6. Configure transactional email, domain/DNS, HTTPS, production secrets management, monitoring and incident response.
7. Perform independent security testing, including authorization, CSRF, SSRF/egress, rate-limit and dependency reviews.
8. Replace the localhost-only development boundary only as part of a reviewed production deployment design.

The supplied Supabase CA certificate path defaults to `database/prod-ca-2021.crt`; if you use another certificate, download the project CA certificate from Supabase Database SSL settings and set `SUPABASE_CA_CERT_PATH` to its local path. Do not disable certificate verification.

AVENOR's AI summaries and threat-intelligence results are investigative assistance, not a definitive verdict. A missing provider record is not proof that an indicator is safe. Use AVENOR only for lawful, authorised defensive research.

## Project documentation

- [Current implementation status](CURRENT-STATUS.md)
- [Source audits](docs/audits/)
- [Historical phase and release notes](docs/history/)
- [Operational and evidence-storage notes](docs/operations/)
