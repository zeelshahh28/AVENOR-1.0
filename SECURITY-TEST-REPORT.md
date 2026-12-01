> **Historical audit note:** This document describes an earlier project snapshot and is not the current implementation inventory. See `CURRENT-STATUS.md` and `PHASE-8-COMPLETION-NOTES.md` for the newer Phase 7–10 code baseline. Older statements about local-file sessions, missing organizations/case access, and missing per-user integration storage are superseded by later migrations and server code. Live testing and production blockers listed in the current status remain unresolved.

# AVENOR Security Test Report — Local Single-User Build

## Scope
Static review of the supplied `AVENOR-Security-Tested-v2.zip` source and the combined hardening changes in this release. No live provider credentials, local AI runtimes, or installed npm dependencies were available in the audit environment.

## Checks completed

| Check | Result | Evidence / limitation |
|---|---|---|
| JavaScript syntax | PASS | `node --check` on server, setup script, frontend scripts and data scripts |
| HTML parsing | PASS | Python HTMLParser on all top-level HTML pages |
| `.env` excluded from supplied archive | PASS | No `.env` file present in extracted project |
| `.env` ignored by Git | PASS | `.gitignore` includes `.env` |
| Localhost-only bind guard | PASS | Server rejects non-loopback HOST values |
| Login session rotation | PASS | Login handler calls `req.session.regenerate` |
| API authentication middleware | PASS (static) | API routes are gated by `requireAuth`, with auth status/login/logout exceptions |
| Login rate limiter | PASS (static) | Login endpoint has a dedicated 8-attempt/15-minute limiter, plus global API limiter |
| No-store API responses | PASS (static) | API middleware sets `Cache-Control: no-store` |
| Redirect rejection | PASS (static) | Shared provider fetch helper sets `redirect: 'error'` |
| Custom endpoint DNS pinning | PASS (static) | Each custom request resolves all addresses, rejects any private/reserved answer, pins the HTTPS socket to a validated address, rejects redirects and caps response bodies at 1 MB. Live DNS-rebinding tests were not run. |
| Persistent sessions | PASS (static) | A restrictive-permission JSON file store preserves sessions across local server restarts until cookie expiry. It is single-process only and not suitable for clustered/public deployment. |
| API-key secrecy | PARTIAL | Provider keys are read server-side; custom integration serializers omit `secret`. Live browser/network inspection was not possible |
| Login/logout and unauthenticated route tests | NOT RUN | npm dependencies are absent; no server could be started |
| Brute-force behavior | NOT RUN | Requires live HTTP testing; limiter is in-memory and process-local |
| API integration functionality | NOT RUN | Requires dependencies, credentials and external network access |

## Issue found and fixed in this pass

The previous `express.static(ROOT)` served arbitrary files from the project root before the authentication catch-all. This could expose source and operational files such as `server.js`, `.env.example`, setup scripts, package metadata and audit documentation to unauthenticated local HTTP requests. Static hosting is now restricted to the browser-facing `css`, `js`, and `images` directories. Protected HTML pages continue to pass through the authentication guard.

## Remaining high-priority work

1. Run live HTTP tests for login, logout, session persistence after restart, rate limiting, same-origin rejection, and unauthenticated page/API access.
2. Run controlled DNS-rebinding and private-address test cases against custom endpoint configuration and request execution.
3. Replace the local file session store with a maintained database-backed store before multi-process or public deployment.
4. Add response-size limits to native provider responses as well as custom endpoints.
5. Hide password entry in the setup-admin terminal helper.
6. Review local AI endpoint binding and custom API request headers/bodies for deployment-specific resource limits.

## Combined hardening changes in this release

- Custom AI/API requests now use a DNS-pinned HTTPS request helper. It rejects IP-literal/local hostnames, rejects DNS answers that include private or reserved addresses, pins the TLS connection to a validated address, rejects redirects and limits the response body to 1 MB.
- express-session now uses a local file-backed store at `.avenor-sessions.json`, written with restrictive permissions and ignored by Git. Sessions survive a local server restart until expiry. The store is intended for one local process only.

## Deployment status

This remains a local, single-user development build. Static checks are not a penetration test and do not establish production readiness. Live HTTP, DNS-rebinding and credential tests remain to be run on the user's machine.
