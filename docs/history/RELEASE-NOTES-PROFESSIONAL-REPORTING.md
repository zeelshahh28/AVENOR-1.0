# AVENOR — Professional Investigation Reporting

## Included
- Replaced the plain-text export with a standalone, print-ready HTML investigation report.
- Added executive assessment, corroboration, assessment facts, evidence, analyst notes, defensive recommendations, provider provenance, timestamps, raw returned provider data, optional AI analysis, and limitations.
- Added safe HTML escaping for provider data and AI output before embedding it in the report.
- Added print styles and a **Print / Save as PDF** action inside the exported report.
- Clarified in the Intelligence page and README how to export HTML and create a PDF.

## Use
1. Run an investigation.
2. Select **Export report (HTML)** in the results panel.
3. Open the downloaded HTML file in a browser.
4. Select **Print / Save as PDF** to save a PDF copy.

## Scope and limitations
- The export uses the investigation record already returned to the browser; it does not rerun providers.
- The report is a browser-generated HTML document, not a digitally signed or independently verified PDF.
- Provider data may contain sensitive information. Review it before sharing.
- This change does not make browser-local history or cases server-synchronised.
