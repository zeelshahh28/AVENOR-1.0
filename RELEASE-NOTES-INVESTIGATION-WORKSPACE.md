# AVENOR Investigation Workspace Upgrade

## Included in this release

### Investigation evidence and reliability
- Provider results include a provider identifier where available and an AVENOR query timestamp (`checkedAt`).
- The Intelligence view displays provider query times beside returned evidence.
- The assessment includes a corroboration summary based on fields currently interpreted from VirusTotal, AbuseIPDB and URLhaus.
- A single-provider signal is labelled as an investigative lead, not a confirmed verdict. Multiple provider signals still require validation that they refer to the same indicator and are current.
- AI prompts are limited to supplied evidence and explicitly prohibit invented provider findings, relationships, dates or external lookups. The same prompt is used for configured custom AI providers.
- Provider calls remain independent: a failed provider is marked unavailable while successful responses are retained.

### Case management and evidence map
- Create and delete cases; attach and unlink saved investigations.
- View provider provenance per indicator in a case evidence map.
- Export a case and its locally available reports as JSON.
- Case data is stored in browser localStorage and is not synchronized to a server.

### Network Intelligence Lab
- Added quick SPF TXT and DMARC TXT lookups through the existing DNS-over-HTTPS backend.
- DMARC lookups query `_dmarc.<domain>` and validate the base public domain.
- Existing subnet analysis, DNS lookup, server-side TCP diagnostics and local classic-PCAP analysis remain available.

## Important boundaries

- The evidence map visualizes indicator-to-provider provenance only. It does not claim that two indicators are related, share infrastructure, or belong to the same threat actor.
- The current browser-local case store is single-browser and single-user. It is not a secure multi-user database or SaaS tenant boundary.
- This release does not add public registration, tenant isolation, organization roles, database-backed cases, server-side audit history, cloud deployment, billing, or production operations.
- The PCAP workspace remains a local browser parser for supported classic PCAP link types; it is not a full protocol dissector or PCAPNG analyzer.
- SPF and DMARC buttons retrieve TXT records. They do not perform complete policy validation, alignment tests, mail-flow tests, or deliverability assessment.
- Provider timestamps are AVENOR query times, not necessarily the provider record's original observation or publication time.
- Corroboration is not a calibrated probability or formal confidence score. It counts positive signals in the subset of provider fields AVENOR currently understands.

## Production SaaS work still required

1. Choose a persistent database and migration strategy (for example PostgreSQL).
2. Move cases, investigations, evidence and notes from localStorage to authenticated server APIs.
3. Implement tenant-scoped authorization on every object read/write, with automated cross-tenant access tests.
4. Use a persistent session store, secure password reset and account lifecycle flows, MFA option, CSRF protection and HTTPS-only cookies.
5. Add audit events, retention/deletion controls, encrypted backups, restore tests and operational monitoring.
6. Add provider licensing/quota controls, request budgets, abuse detection and tenant-level API key isolation.
7. Perform dependency, static, dynamic, SSRF/DNS-rebinding, authorization and deployment security reviews.
8. Deploy behind a managed TLS reverse proxy with secrets management and documented incident response.

## Verification performed

- `node --check server.js`
- `node --check js/intelligence.js`
- `node --check js/network-lab.js`

These are syntax checks only. They do not replace live provider tests, browser end-to-end tests, penetration testing or production security review.

### Visual evidence graph
- Added a graph view for each case showing the case, linked indicators and recorded provider response states.
- Graph edges represent saved case membership and provider provenance only; no threat-actor, shared-infrastructure or causal relationships are inferred.
- The graph uses local browser data and is limited to six displayed providers per indicator for readability.
