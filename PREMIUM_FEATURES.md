# Premium workspace features

Implemented locally on 25 October 2026. Existing financial records are retained. New collections are added on the next successful save; no destructive schema migration is needed.

## Where to find the features

| Navigation | Workflow |
| --- | --- |
| Business → Projects & billing | Create a customer project and budget, add advance/milestone/monthly-retainer billing, create unpaid invoice drafts, record linked expenses and billable reimbursements, and view indicative profitability. |
| Business → Customer workspace | Create a private customer-wide link, revoke access, and reply to customer questions. Links expire after seven days. |
| Business → Cash-flow forecast | Set current available cash, expected collection delay and collection percentage; add planned incoming/outgoing amounts and inspect cumulative 30/60/90-day forecasts. |
| Business → Approvals & period locks | Configure invoice thresholds and reviewer counts, review pending documents, and close/reopen date ranges with recorded reasons. Administrators manage policies and locks; managers can review. |
| Manage → Security & sessions | Enroll an authenticator, save ten one-use recovery codes, replace codes, and optionally require team enrollment. |
| Business → Currency invoicing | Fix a draft invoice's customer currency and INR-per-unit rate, export an A4 foreign-currency document, and record partial/final settlements with actual INR received and exchange differences. |
| Manage → Developer connections | Create/revoke scoped API keys, connect public HTTPS webhook receivers, and inspect event delivery/retries. Administrator access required. |

## Project billing

Milestone amounts are before GST. The generated document is a draft with a local service SAC; review its supply details, rate, tax treatment and due date before approval. An advance-labelled draft does not implement a separate statutory advance-tax accounting engine. Monthly retainers create one recurring monthly draft schedule after their first invoice; pause it under Recurring invoices. Completing a project does not cancel that schedule automatically.

Project costs create a linked Expenses record once. Reimbursement actions create one draft per billable cost. Cost records cannot be rewritten/deleted through the ordinary Expenses screen. Profit is indicative pretax invoiced revenue less recorded project costs, rather than statutory profit. Costs and budgets are INR.

## Customer access

The private link is a bearer credential: anyone holding it can view that customer's approved invoices/estimates, receipt and credit history, export a statement, accept estimates and ask questions. Drafts, internal cost snapshots, staff identities and other customers are excluded. Only eligible INR documents offer configured online payments. Revocation takes effect immediately. No new email, SMS or WhatsApp delivery is sent automatically.

## Approval and close rules

The highest qualifying active threshold applies when an invoice enters review. Review requirements are captured on submission, and each reviewer can vote once per revision. Rules may prevent the author from approving. Editing financial details/terms clears approval and returns the document to draft. Ensure sufficient active managers exist before requiring multiple reviewers. Existing approved invoices are not silently resubmitted when a policy is created.

Closed periods block financial document/expense edits or deletion, dated receipts/credits/refunds/stock postings, reviewed GST source commits/adjustments and scheduled invoice generation in that range. Later payments in an open period can settle an older invoice. Scheduled generation pauses on a locked occurrence rather than silently skipping it. Reopening is an audited administrator action. These locks complement filed GST snapshots; they are not a full double-entry accounting close.

## Two-factor authentication and secret storage

Real accounts enroll with their current password, then verify a six-digit authenticator code. Sign-in and password reset require an authenticator or unused recovery code when enabled. Codes are SHA-256 hashed; authenticator secrets and webhook secrets use authenticated AES-256-GCM encryption. Accepted authenticator time steps cannot be reused. Enabling two-factor ends other sessions. Sample accounts cannot enroll because they have no password.

Local mode creates a private `.data/security.key` only when encryption is first needed. Complete recovery bundles include this file when present. **Production requires `INVOZIO_ENCRYPTION_KEY` containing 64 hexadecimal characters** before authenticator enrollment or webhook configuration. Preserve that environment key securely outside the database and Git. To migrate local encrypted records to production, configure the same key from the local private file; a different key cannot decrypt existing records. Startup checks existing enabled authenticators and active webhook secrets against the production key. Do not print secrets into logs or commit them.

Workspace enrollment requirements block unenrolled users from business actions and expose only enrollment identity data through workspace loading. Recovery does not bypass two-factor: retain recovery codes and encryption material. Restoration invalidates sessions, customer access links and API credentials, and disables webhook endpoints/pending deliveries.

## Currency accounting

Supported customer currencies: USD, EUR, GBP, AED, SGD, AUD and CAD. Base invoice lines, inventory costs, GST calculations, normal registers and reports remain in INR. Choose an unpaid sales draft, then record the INR value of one foreign unit. Foreign totals/line display are derived from that fixed rate. Two-decimal foreign amounts may introduce minor converted-line rounding differences. Foreign documents use a dedicated A4 layout.

Use Currency invoicing for foreign receipts. A settlement reduces the original INR carrying balance and records actual INR cash received plus the realized exchange gain/loss separately. Ordinary manual payments, INR checkout, statement matching, credit notes and refunds are blocked for these invoices to prevent mixing accounting units. Foreign value credits/refunds and opt-in exchange-difference journals are now available in the connected operations release; see ENTERPRISE_FEATURES.md. Live exchange-rate feeds remain unconnected. Review export treatment with the business's accountant; selecting a currency alone does not establish export eligibility.

## API and webhook contract

API keys are shown once, stored as hashes, expire after 90 days and are limited to 120 requests/minute. The owning administrator must remain active and the workspace must retain plan access. Available scopes are `invoices:read`, `invoices:write`, `customers:read`, and `inventory:read`. A session cookie does not substitute for a key.

Send `Authorization: Bearer YOUR_KEY` to `/api/v1/invoices`, `/api/v1/customers`, or `/api/v1/inventory`. Invoice reads paginate using `offset` and `limit` (maximum 100). Customer/inventory reads return at most 100 records in this release.

`POST /api/v1/invoices` requires `invoices:write` and an `Idempotency-Key` header of 8–100 letters, numbers, underscores or hyphens. Provide a workspace `customerId`, optional `dueDate`, and 1–100 `items`. Each item uses a workspace `productId` or `productName`/`hsnSac`, positive `quantity`, pretax INR `rate`, and `gstRate`. The server computes line/tax totals and creates an unpaid draft. Payment/workflow fields supplied by the caller cannot approve or settle it. Reusing a key with changed data is rejected.

Webhook payloads contain `id`, `type`, `createdAt`, and minimal `data`. Events include `invoice.created`, `invoice.updated`, `payment.recorded`, `stock.changed`, and an explicit `connection.test`. Connecting an endpoint establishes current invoice/stock baselines; it does not replay every historical invoice. Changes are queued durably with their financial save. HTTP delivery uses the background job while the server runs, at most three attempts per pass, exponential delays, and at most five attempts per event/endpoint.

Receivers must verify `X-Invozio-Signature` using HMAC-SHA256 over `X-Invozio-Timestamp + '.' + raw request body`, enforce a short timestamp tolerance, and deduplicate `X-Invozio-Event-ID`. A 2xx response acknowledges delivery. Redirects are not followed. Only public HTTPS DNS names on port 443 are accepted; resolved addresses are checked and pinned for the connection to prevent private-network requests and DNS rebinding. Delivery history records status/attempt counts without response bodies or raw errors.

## Integration boundaries

Live external payment/message/GST provider behavior, automatic bank feeds, public-host TLS and container deployment still need separately configured accounts and staging validation. No real messages, external webhook deliveries or financial transfers were performed to implement/test this release. Automated webhook delivery tests use an injected local transport. Manual exchange rates and forecast assumptions remain the operator's responsibility.
