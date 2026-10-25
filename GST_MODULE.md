# GST Management implementation

Implemented in the existing Invozio React/Vite/Express application, 25 October 2026. This is a local preparation and reconciliation module. It does not submit returns, generate an IRN, verify an ARN with GSTN, or make an automatic legal eligibility determination.

## Start and use

Run `npm install`, then `npm run dev` from this project. Open http://127.0.0.1:3000 and sign in as an administrator or manager. For the production bundle run `npm run build`, then `npm start`. Node must support `node:sqlite` (the same runtime requirement as the existing application).

1. Open **GST Management → GST Overview → GST profile**. Enter a checksum-valid GSTIN, monthly/QRMP filing scheme, and documented Rule 86B assessment. Add another profile for another GSTIN. Invoices default to `primary`; assign another registration in the invoice form or GST review.
2. Choose financial year and quarter/month. Existing approved/sent invoices, purchase invoices (`purchase_order`) and linked credit notes are read directly. Draft/review/cancelled documents and detected duplicates do not add liability. Missing or inconsistent source values appear as validation issues; original records are preserved.
3. Open **Purchase Invoice Upload** (or **Sales GST Summary** for external sales). Upload an original, wait for extraction, and select **Review extraction**. Compare every field with the private original; edit incorrect values. A reviewed invoice enters the existing register as an unpaid draft. Submit/approve it through the existing invoice workflow before GST inclusion. Select an existing invoice instead to attach an original without reimporting or changing values.
4. For external credit/debit notes choose the document type and a posted original. Reviewed notes become linked GST adjustments; they do not create an invoice with the wrong sign. Credits cannot exceed original values. Use the existing Credit notes & returns feature when stock/customer balance corrections are required; do not record the same note in both workflows.
5. In **GSTR-2B Reconciliation**, import supported GSTN JSON or normalized CSV/XLSX, confirm recipient/statement period and review comparisons. Reconciliation never changes original invoice amounts or automatically grants ITC. Explain accepted discrepancies; correct source records or add a linked adjustment when necessary.
6. Open a purchase's **GST review** and explicitly confirm the eligibility checks, GSTR-2B confirmation (or documented import/RCM/ISD exception), claim date, evidence and reason. Reverse-charge credit also requires payment confirmation. A debit note needs its own review. Credit notes reduce verified purchase credit; they never create new ITC.
7. Use **GST Overview → Record tax adjustment or payment** for opening credits, reversals, RCM, signed liability adjustments, amendments, advances or actual challan payments. Entries retain references and reasons. Reverse an incorrect entry rather than deleting it. Opening credit is used only at the selected period start; carry-forward is not silently invented. An advance must have a linked reviewed liability adjustment before approval.
8. Preview **Quarterly GSTR-1** or **GSTR-3B Working**. Prepare a snapshot before downloading Excel/CSV/PDF. Monthly taxpayers may preview a quarter as a working schedule; approval/final filing requires a period matching the configured scheme. QRMP IFF-furnished registered documents have their own month/reference and are excluded from duplicate quarterly B2B/note inclusion.
9. In **GST Filing History**, refresh Draft/Under Review snapshots after corrections, then move Draft → Under Review → Approved. Exporting an approved report records Exported. To record Filed, explicitly confirm actual external filing and supply a filing date after the tax period and a 15-character ARN. Downloads never record Filed. Filed snapshots protect source values and related entries. Create an amendment revision to retain history; overlapping protected filings cannot be prepared as unrelated returns.

## Screens and API routes

The eight native pages are GST Overview, Purchase Invoice Upload, Sales GST Summary, GSTR-2B Reconciliation, GST Calculator, Quarterly GSTR-1, GSTR-3B Working and GST Filing History. The dashboard has eight requested metrics, four separate tax heads, excess credit/cash, activity chart, period/GSTIN filters, source register, explanations and validation results. Screens use existing cards, dialogs, table/button styles, typography and navigation; the page and dialogs adapt to mobile.

All routes below sit under `/api/gst`, require the existing authenticated session and manager/admin access, and scope every record to the user's business.

| Method | Route                                                                | Purpose                                                                                     |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| GET    | `/bootstrap?registrationId=primary`                                  | Scoped profiles, source register, uploads, runs, entries, return summaries and audit events |
| GET    | `/overview?registrationId=primary&fy=2026-27&kind=quarter&quarter=2` | Backend calculation and source/section breakdown                                            |
| PUT    | `/registrations/:id`                                                 | Validate/review a profile                                                                   |
| POST   | `/calculator`                                                        | Decimal inclusive/exclusive GST and ad-valorem cess                                         |
| PUT    | `/invoices/:id/meta`                                                 | Source-specific classification, IFF and explicit ITC review                                 |
| POST   | `/uploads`                                                           | Queue a private original for local extraction                                               |
| GET    | `/uploads/:id`                                                       | Extraction status and editable suggestions                                                  |
| GET    | `/uploads/:id/original`                                              | Authenticated attachment download                                                           |
| POST   | `/uploads/:id/retry`                                                 | Retry an interrupted/failed extraction                                                      |
| POST   | `/uploads/:id/commit`                                                | Save reviewed invoice drafts, linked notes or an existing-record link                       |
| POST   | `/reconciliations`                                                   | Compare reviewed statement with purchase records                                            |
| GET    | `/reconciliations/:id`                                               | Immutable imported values/current review decisions                                          |
| POST   | `/reconciliations/:id/review`                                        | Append a documented review decision/audit event                                             |
| POST   | `/entries`                                                           | Reference/reason-controlled, retry-safe adjustment                                          |
| POST   | `/entries/:id/reverse`                                               | Preserve entry and record its reversal                                                      |
| POST   | `/returns`                                                           | Create/reuse a versioned Draft snapshot                                                     |
| GET    | `/returns/:id`                                                       | Frozen calculation and status/export history                                                |
| POST   | `/returns/:id/refresh`                                               | Refresh an editable snapshot, retain prior source hash                                      |
| POST   | `/returns/:id/transition`                                            | Enforce review/approval/manual filing/amendment transitions                                 |
| GET    | `/returns/:id/export?format=xlsx`                                    | CSV/XLSX/PDF working report, logged with SHA-256; JSON returns 409                          |

## Database and record safety

The existing `records` SQLite table and transactional `WorkspaceStorage` are reused. Migration `gst-v1` adds collection records only: `gst_registrations`, `gst_invoice_meta`, `gst_uploads`, `gst_reconciliations`, `gst_entries`, `gst_returns`, `gst_events`, `gst_migrations`. It is idempotent and included in rollback restoration. A consistent SQLite backup is taken before the first migration. There is no replacement invoice table and no reimport of existing invoices.

Optional invoice fields are `gstRegistrationId`, derived `gstIssuerGSTIN`, `gstSupplyType`, `supplierInvoiceNo`, `reverseCharge`, `cessTotal`; line items support `cess`. Prior invoices remain valid without these fields. New issuer GSTIN snapshots reach the shared document renderer. Financial edits/deletions are rejected for filed sources; ordinary payment tracking can continue. Notes retain their own metadata rather than inheriting an original's IFF/positive ITC approval.

Verification against the live pre-migration backup found **309/309 pre-existing records unchanged, zero removed** immediately after migration. Source calculation and automated integration tests use isolated temporary databases; real user data is not seeded with test invoices. Browser QA uses a disposable demo tenant.

Original files are immutable, UUID-named files in `<INVOZIO_DATA_DIR or .data>/gst-documents`. Metadata stores hash, owner, purpose, extraction status, reviewer and links. They are outside public assets, excluded from Vite, denied by the HTTP static fallback, and downloadable only through authenticated scoped IDs with attachment/nosniff/sandbox headers. **Back up this originals folder together with the database**: existing automatic SQLite backups alone do not contain uploaded files. Apply appropriate filesystem ACLs/encryption on a hosted Windows installation.

## Extraction and import format

No provider account or API key is required. `pdf-parse` extracts PDF text; scanned PDFs and JPG/PNG use Tesseract with bundled local English trained data. ExcelJS reads XLSX and writes report workbooks; PDFKit creates PDF reports; decimal.js supplies decimal arithmetic. A separate child worker has a 512 MB V8 heap limit and 180-second timeout. Extraction uses no cloud OCR API. Interrupted jobs can be retried.

Limits: 8 MB original, 20 PDF pages, 8 scanned PDF pages, images up to 20 MP/12,000 pixels per side, 5,000 spreadsheet rows/100 columns, 40 MB declared XLSX expanded size/1,000 ZIP entries, bounded extraction queue. Inputs are type-checked; formulas/hyperlinks are not evaluated and spreadsheet report strings are not written as formulas.

The downloadable CSV header is:

```csv
invoiceNumber,date,partyName,supplierGSTIN,taxable,CGST,SGST,IGST,cess,total,gstRate,HSN,placeOfSupply,description,documentType,lineNumber
```

Use ISO dates or DD/MM/YYYY, two-digit state code for place of supply, and actual recorded tax amounts. `documentType` accepts invoice/credit_note/debit_note; link notes during review. For multi-rate invoices use unique `lineNumber` values for the same invoice, date and GSTIN. Explicit lines are grouped and remain editable; repeated unnumbered invoice rows remain detectable duplicates. A multi-rate line editor supports JSON objects with `description`, `hsn`, `rate`, `taxable`, `taxes` for manual PDF/OCR review. Extraction currently suggests one invoice per PDF/image; split multi-invoice PDFs or use a spreadsheet batch.

GSTR-2B JSON support covers recognized B2B/amended invoice and registered credit/debit note groups. Unsupported JSON structures fail clearly; use a normalized statement CSV/XLSX. Import-of-goods/ISD statement structures are not automatically reconciled; their statutory exceptions require separate evidence and review.

## Calculations, reports and compliance limits

Amounts come from saved documents, not hardcoded report figures. GST rates remain document-specific. The engine checks dates, GSTIN checksum, tax heads/place of supply, line/tax/total consistency, HSN and duplicate keys; invalid historical data is surfaced instead of rewritten. IGST credit is used first, CGST/SGST cross-use is prohibited, and cess credit only pays cess. RCM is cash-only. Opening credit, reversals, signed amendments/adjustments and recorded payments are separate. Debit-note credit is pending until its own review. Credit-note reversals against verified purchases are applied without granting positive credit. Negative liability, excess cash and excess ITC are shown separately rather than silently carried forward.

GSTR-1 working schedules cover B2B/B2CL/B2CS, registered/unregistered notes, exports/SEZ, nil/exempt/non-GST, split HSN, issued/cancelled documents, amendments, advances, IFF-furnished rows and e-commerce-tagged supplies. B2CL threshold selection is per invoice date, including quarters crossing August 2024. GSTR-3B has outward/zero-rated/exempt/non-GST/RCM working sections, interstate unregistered summary, ITC/reversals and utilization/cash schedules. These are preparation schedules, not complete statutory return validation.

**GST Portal JSON is deliberately disabled on both client and server.** No official, versioned, period-applicable GSTN JSON schema and complete section validator is bundled. CSV/Excel/PDF files are working reports for review with the official offline utility; they must not be presented as portal-ready return files. To enable JSON later, supply the applicable official schema, explicit section mapping, statutory validation and schema/period fixtures, then test against the official utility.

Actual filing, OTP/DSC/EVC, portal submissions, GSTN authentication and ARN verification remain external. PDF working reports currently use standard Latin fonts; configure a licensed Unicode PDF font before relying on non-Latin party names in PDF output (CSV/XLSX preserve Unicode). Special cases require professional review: ITC apportionment/Rule 42/43 and Rule 86A restrictions, statutory time/payment conditions, interest/late fees, all Rule 86B exceptions (including period-specific goods/cumulative-payment exceptions), import/ISD adjustments, special section 3.2 recipient classes, complete amendment/original-period mapping, e-commerce/TCS/9(5) section mapping, and other scheme-specific treatments. Rule 86B applies only from January 2021 in the engine; profile exemption evidence is a user assessment, not an automatic determination. Current source documents, GSTIN configuration and the chosen filing scheme must be correct before approval.

Primary references consulted:

- [GSTN GSTR-1 manual](https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm) and [offline utility instructions](https://tutorial.gst.gov.in/downloads/invoiceuploadofflineutility.pdf)
- [GSTN IFF FAQ](https://tutorial.gst.gov.in/userguide/returns/FAQs_IFF.htm)
- [GSTN GSTR-2B FAQ](https://tutorial.gst.gov.in/userguide/returns/FAQ_gstr2b.htm) and [GSTR-3B FAQ](https://tutorial.gst.gov.in/userguide/returns/GSTR3B.htm)
- [Rule 88A utilization circular 98/17/2019](https://gstcouncil.gov.in/sites/default/files/2024-06/circular-98-17-2019-gst.pdf)
- [Rule 86B introduction, notification 94/2020](https://gstcouncil.gov.in/node/4285) and [GST Council December 2025 newsletter on subsequent exceptions](https://www.gstcouncil.gov.in/sites/default/files/2026-01/monthly_newsletter_december_2025_1_0.pdf)
- [GSTN HSN advisory](https://tutorial.gst.gov.in/downloads/news/advisoryonhsnandgstr1.pdf)

## Files and validation

New code: `shared/gst.ts`, `api/gst/router.ts`, `api/gst/extraction.ts`, `api/gst/worker.ts`, `api/gst/reports.ts`, `src/components/GSTWorkspace.tsx`, `src/gst.css`, `tests/gst.test.ts`, `scripts/gst-production-smoke.mjs`.

Existing integration: `api/workspace.ts`, `api/commerce.ts`, `server.ts`, `src/App.tsx`, `src/components/InvoiceFormView.tsx`, `src/types.ts`, `src/utils/helpers.ts`, `src/utils/invoiceDocument.ts`, `src/utils/invoiceBusiness.ts`, `src/utils/invoiceReference.ts`, `src/utils/compactInvoice.ts`, `package.json`, `package-lock.json`, `tsconfig.json`, plus README/status documentation. Type-check scope excludes generated bundles/test artifacts. Production build includes `dist/gst-worker.cjs` as well as the existing server/client build.

Automated validation: **85 tests passed** with `npm test`: the original 47 regression tests plus 38 GST unit/HTTP/SQLite/PDF/OCR integration tests. Coverage includes decimal splitting and cess, period/FY/leap boundaries, posted/draft/cancelled/duplicate sources, ITC attestation, blocked credit, utilization, RCM/opening/reversals/payments, notes/amendments, IFF isolation, seven reconciliation statuses, secure originals, upload review/replay/duplicates, real English OCR and PDF extraction, Excel parsing, CSV formula protection, XLSX/PDF exports, JSON refusal, stale snapshot approval checks, tenant access and filed-source protection. `npm run lint` and `npm run build` verify types and production assets. The compiled production smoke check can be repeated with `node scripts/gst-production-smoke.mjs` after a build; it uses a new temporary SQLite database and produces synthetic report fixtures. Desktop/mobile screenshots are saved under ignored `test-results/`.

The dependency audit still reports 18 advisories in the existing application dependency tree, including two critical advisories. The new ExcelJS UUID dependency is overridden to a patched compatible version. No `audit fix --force` or unrelated major dependency replacement was applied; existing dependency remediation remains a separate deployment task.
