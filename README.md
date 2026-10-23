# Invozio

A React/Vite billing workspace with a persistent Node/Express API.

## Run locally

Requires Node 24 (tested on Node 24.13.0).

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Select **Explore live demo** for an isolated sample workspace, or create an account. Demo accounts have no shared password and cannot send emails or collect live payments. The demo is disabled in production.

## Implemented

- Responsive marketing site, pricing preview, working contact/privacy/service-information pages.
- Dedicated `/pricing` page with monthly/yearly comparison and a shared price catalogue: Starter ₹249 monthly or ₹2,388/year; Business ₹499 monthly or ₹4,788/year; Enterprise by quotation. Annual equivalents are ₹199/₹399 per month. Amounts exclude any applicable GST. Plan choices carry into the signup summary without activating a subscription.
- Tablet sidebar drawer, corrected sticky navigation, readable mobile metrics and horizontally scrollable tables; pricing cards adapt to desktop, tablet and mobile screens.
- Workspace navigation, keyboard search (Ctrl/Cmd+K), recent searches, real activity notifications.
- Saved onboarding progress, helpful empty states, revenue and receivables dashboards.
- Invoice register with saved views, configurable columns, filtering, sorting, pagination, selection, bulk email and CSV export.
- Invoice editor with scoped autosaved drafts, save-error handling, preview, brand colours, templates, notes and PDF export.
- Invoice activity, comments, approval transitions, estimates and conversion to invoices.
- Partial/manual payments, server-confirmed Razorpay payments, secure expiring client links.
- Individual receipt register with payment dates, methods, references, source labels and CSV export. Historical cumulative payments remain labelled as opening receipt balances.
- Manager bank-statement CSV reconciliation with date/column mapping, duplicate checks, reviewed receipt/invoice matching, reversible links and append-only payment corrections. No automatic bank feed or money transfer.
- Recurring schedules with pause/resume, month-end dates and idempotent catch-up generation.
- Configurable reminder schedules and message templates; provider acceptance/failure history.
- CSV customer/product import with column mapping, validation and duplicate preview, including SKU/barcode, categories, opening stock, cost/wholesale prices and role-controlled customer credit terms.
- Team roles, server-recorded audits, workspace exports.
- Salted password hashes, HttpOnly sessions, origin checks and server-side tenant/role checks.
- Connected inventory: SKU/barcode/category/unit, cost, standard/wholesale prices, opening counts, low-stock alerts, adjustments with reasons and movement history. Posted invoices/purchases update quantities; drafts do not.
- Quick billing desk with catalogue search, keyboard barcode entry, price tiers, line discounts, manual settlement recording and customer payment terms.
- Customer workspace with credit limits, running ledger, opening balance by period, invoice history and statement exports.
- Linked partial/full credit notes, return quantity checks, optional restocking, credit-aware balances and PDF documents. Credit notes record a liability rather than making an automatic refund.
- Business command center with net sales, cost-aware indicative margins, customer contribution, collection priorities, inventory watchlist and accountant CSV register.
- Uploaded invoice format as the default A4 layout; shared document/PDF renderer with GST columns, amount wording, payment information and signature upload.

- Local expansion: warehouses, batch/expiry and serial tracking, catalogue order requests, loyalty rewards, manual refunds, barcode labels, offline invoice drafts, Tally/Shopify file exports, and normalized purchase/GST CSV comparisons. External providers remain optional and unconnected until configured.

See [FEATURE_BENCHMARK.md](FEATURE_BENCHMARK.md) for the Swipe/myBillBook review, implemented workflows, business rules and remaining integration boundaries.

## Server configuration

Copy `.env.example` to `.env.local` and provide the services you choose. Environment changes require restarting the server. Provider secrets stay server-side.

Email uses Resend with a verified `EMAIL_FROM`. Set `APP_URL` to the publicly reachable HTTPS origin before sending secure links. Reminder scheduling runs every minute while the server is running. Missed reminder milestones do not cause a burst of messages; at most one accepted reminder per invoice per day is sent. “Accepted” means accepted by the provider, not delivered. Delivery-status webhooks are not configured in this release.

Payments use Razorpay payment links. Bind credentials to the correct workspace using `RAZORPAY_ORG_ID`, or supply `RAZORPAY_ACCOUNTS_JSON` for explicitly configured merchants. Each workspace must use its own authorized merchant configuration. Payment status is reconciled only after validating a raw-body HMAC signature for `payment_link.paid`. Enable that event for `APP_URL/api/webhooks/razorpay`. No live provider requests were made during development testing; integration tests use local fakes.

## Storage and deployment boundaries

Data is persisted in `.data/workspace.sqlite` (or `INVOZIO_DATA_DIR`) using SQLite transactions and daily consistent backups. Existing `.data/workspace.json` data migrates automatically and its original file is retained. The System & backups screen can create an additional database snapshot. Keep these private files and backups outside Git. This adapter is for one Node process: do not run concurrent server instances against it. Production hosting requires a managed database/storage adapter, backups, HTTPS, secret management, and provider-account testing. This implementation does not provision hosting, DNS/custom domains, merchant accounts, or paid SaaS subscriptions. Proposed pricing is labelled in the UI; no subscription charge or plan activation is simulated.

The application no longer reads the original unauthenticated Firestore collections. `firestore.rules` now denies browser access, but this file has not been deployed to any existing Firebase project. Old browser-only preview records remain untouched; new server workspaces start separately. Customer/product CSV migration is available in Import data.

Public privacy and service pages are marked as deployment drafts. Review legal/business details before publication. Customer testimonials have not been invented. GST figures are record-based estimates; this app does not file returns or determine ITC eligibility.

## Validation

```powershell
npm run lint
npm test
npm run build
```

The integration suite uses an isolated temporary database and ephemeral server, never the user's records. It covers access isolation, roles, approvals, partial payments, portal tokens, recurring billing, configured/unconfigured integrations, webhook verification, CSV parsing, and HTML escaping.

For a production smoke test, build and set `NODE_ENV=production` before `npm start`. On Windows PowerShell:

```powershell
$env:NODE_ENV='production'
npm start
```

A production session cookie requires HTTPS. The local development server binds to 127.0.0.1 by default.

## Invoice templates

Print studio includes Advanced GST and Signature layouts inspired by familiar billbook invoices, alongside the uploaded, Minimal and Professional formats. Choose a template, accent colour and paper size, then use Set as default to save it for the current workspace. Invoice detail also offers a temporary template selector for its preview and PDF. Advanced GST and Signature support A4/A5, HSN/rate tax summaries, split GST or IGST, saved invoice balances, own bank details and optional UPI QR codes. Thermal output uses the existing compact receipt layout.

The legacy Firebase client config is a placeholder in this repository; the current application uses the Node workspace API. Local data, environment configuration, generated PDFs and private backups are excluded from Git.
