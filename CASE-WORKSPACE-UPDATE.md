# AVENOR Case Workspace Update

## Included
- Case status, severity, and optional assigned analyst fields.
- Private case evidence records for URL, domain, IP address, file hash, and investigator notes.
- Case timeline entries with timestamps and actor IDs.
- Organization case workspace UI for adding evidence, recording timeline updates, and changing case metadata.
- Print-friendly investigation report. Use **Print / Save as PDF** in the report page to save a PDF.
- Server-side authorization checks on every workspace, evidence, timeline, metadata, and report request. The user must be an active organization member, have case-manager rights or an explicit case-access grant, and have an active case-password unlock.

## Database update required
Run `database/migrations/005-case-workspace-evidence-timeline.sql` once in the Supabase SQL Editor, after migrations 001–004. It is additive and idempotent. Do not rerun migrations 001–004.

## Install
1. Back up your current project folder.
2. Extract this ZIP over your project, preserving your existing `.env` and any local certificates.
3. Run the migration above.
4. Restart the Node server.
5. Open an organization case, choose **Unlock**, enter the case password, and use the workspace panel.

## Important limitations
- Evidence is currently structured text/indicator data; binary screenshot/file uploads are not included in this update. Do not upload sensitive files into a public folder.
- The report is a print-friendly HTML report that the browser can save as PDF; it is not a server-generated PDF file.
- Syntax and package integrity checks do not replace live Supabase integration tests or an independent security review.
