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
- Restricted TCP connectivity checks against public hostnames and a limited set of common ports.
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

   Generate independent secrets; do not reuse one secret for both purposes. The encryption key must be backed up securely because losing it makes saved custom integration credentials unreadable.

5. Apply the database migrations in order, but **only those that have not already been applied**. Back up the database first. The migration files are in `database/migrations/` and are numbered `001` through `010`.

6. Start the application:

   ```bash
   npm start
   ```

7. Open `http://127.0.0.1:3000`.

The server intentionally binds to localhost. Do not change `HOST` or remove the host guard to expose the application to a LAN or the public internet.

## Private evidence storage

For local development, AVENOR can store evidence files in a private directory outside the static asset folders. For production mode, configure a **private** Supabase Storage bucket and set these server-side environment variables:

```env
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_PRIVATE_EVIDENCE_BUCKET=avenor-private-evidence
```

The service-role key must never be placed in browser code, committed to Git, or shared in chat. Do not enable public bucket access.

Existing local evidence files are not automatically moved to Supabase Storage. Back them up, run the migration utility in dry-run mode, inspect its output, and only then run the explicit apply mode:

```bash
npm run migrate-evidence
npm run migrate-evidence -- --apply
```

Keep the local backup until every migrated file has been verified. File signature checks and SHA-256 integrity checks are not malware scanning.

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
- `npm run security-check` performs a configuration/schema smoke check. It requires the private runtime configuration and database to be available.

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

AVENOR's AI summaries and threat-intelligence results are investigative assistance, not a definitive verdict. A missing provider record is not proof that an indicator is safe. Use AVENOR only for lawful, authorised defensive research.
