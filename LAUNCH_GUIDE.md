# Local launch features

The application now includes subscription management, provider diagnostics, complete recovery bundles, a safe offline restore CLI and a repeatable production smoke check. These work with the existing invoice, GST and template modules.

## Where to find them

- **Manage → Billing & plan:** current access, 14-day trial dates, monthly/yearly plan selection, explicit tax/total, saved preference, pending checkout recovery, payment history and subscription events.
- **Integrations & exports → Provider connections:** server setup requirements, read-only provider checks, connection history and hosting readiness. Keys are never collected by a browser form or returned to it. A successful check proves reachability/authentication for that read-only endpoint, not payment capture or message delivery.
- **System & backups:** existing SQLite snapshots plus complete recovery bundles containing a consistent database, referenced GST originals and a SHA-256 manifest. Verify the bundle from this screen. Bundles remain private on the server and include all workspaces; they are operator recovery artifacts, not tenant downloads.

## Subscription behavior

Prices share the website catalogue: Starter ₹249/month or ₹2,388/year; Business ₹499/month or ₹4,788/year, before operator-configured tax. New signup starts a 14-day Business trial; selecting a plan saves a preference and creates no charge. Existing organisations retain their previous access through an idempotent migration. Sample workspaces cannot pay.

`INVOZIO_ENFORCE_BILLING=false` is the local default. With enforcement enabled, expired trials/paid subscriptions can read and export records and open billing/recovery, while record mutations are blocked. Starter allows basic records; Business enables advanced GST, recurring, warehouse, online catalogue, returns/refunds, bank reconciliation and team/stock/credit controls. Recurring generation and scheduled reminders also respect access. Basic GST invoice preparation is distinct from the advanced GST working module. Published catalogues remain readable while new order requests stop when their Business access ends.

Configure the **platform operator's** Razorpay account using `INVOZIO_BILLING_KEY_ID`, `INVOZIO_BILLING_KEY_SECRET`, `INVOZIO_BILLING_WEBHOOK_SECRET`, and an explicitly assessed `INVOZIO_BILLING_TAX_RATE` (0–100; zero is valid). Do not substitute customer invoice merchant credentials. Configure `payment.captured` and `payment.refunded` at:

```text
https://YOUR-APP/api/webhooks/subscriptions/razorpay
```

Server-created orders own the amount and currency. Callback HMAC plus a provider fetch, or a verified raw-body webhook, must confirm an exact fully captured INR payment before adding a paid period. Duplicate capture cannot grant another term. A full refund revokes its own period, including out-of-order refund/capture events; reconciliation can recover a missed refund webhook. Partial refunds do not automatically cancel an already active period and require operator review. Test and live periods are isolated; test captures never satisfy live enforcement. Changing merchant keys requires resolving pending orders with the original merchant configuration.

Renewal is a fixed-term manual payment, with no auto-debit or proration. A future renewal starts after the latest paid term in the same environment. Pending orders must be resumed/reconciled before starting another checkout. If order creation has an uncertain network result, reconciliation looks up its unique receipt before retrying; it never blindly creates another order. Orders cannot be remotely cancelled by this implementation. An unresolved receipt requires operator/provider investigation. Saved preferences never upgrade access.

References: [Razorpay Standard Checkout and server verification](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/), [fetching orders by receipt](https://razorpay.com/docs/api/orders/fetch-all/). Provider sandbox and live-account acceptance tests remain necessary before collecting real subscription payments.

## Complete backups and restore

Use SQLite (the default). Regular daily snapshots cover the database; complete recovery bundles additionally copy referenced GST originals. Complete bundles now run every 24 hours by default in production (manual only locally); there is no automatic remote backup. Copy complete bundles to an encrypted off-device location and test restoration periodically. Manifest hashes detect corruption, not authenticity against a maliciously rewritten manifest. Verify the source and keep the bundle private: it includes all workspace records and hashed access credentials.

From the project directory, create a bundle against an **existing** SQLite data directory:

```powershell
npm run recovery -- backup --data "C:/path/to/invozio-data"
npm run recovery -- verify --backup "C:/path/to/recovery-TIMESTAMP-ID"
```

Restoration defaults to verification only. Stop the application before applying to its data directory. Review the exact absolute target, keep the source bundle separate, then run:

```powershell
npm run recovery -- restore --backup "C:/path/to/recovery-TIMESTAMP-ID" --data "C:/path/to/invozio-data"
npm run recovery -- restore --backup "C:/path/to/recovery-TIMESTAMP-ID" --data "C:/path/to/invozio-data" --apply --confirm-target "C:/path/to/invozio-data"
```

The CLI verifies paths, file sizes/hashes, SQLite integrity and all referenced originals, copies to staging and rechecks staged hashes. It refuses a live process lock and moves the previous target to a sibling `-before-restore-...` directory before swapping in the verified data. It never recursively deletes the prior target. Server sessions, portal links and password reset tokens are invalidated in the restored database. Restart and sign in again. Restoration does not roll back provider transactions; reconcile payments and scheduled work against provider records before resuming normal activity. Locally cached/offline device copies are separate; restoration does not erase them. Preserve old folders until the restored application has been checked. A crash/interrupted staging folder is retained for operator inspection.

After building, the same commands are available without `tsx`:

```powershell
node dist/recovery.mjs verify --backup "C:/path/to/recovery-TIMESTAMP-ID"
node dist/recovery.mjs restore --backup "C:/path/to/recovery-TIMESTAMP-ID" --data "C:/path/to/invozio-data"
```

## Deployment and verification

Read [PRODUCTION_RUNBOOK.md](PRODUCTION_RUNBOOK.md) for strict production startup configuration, trusted proxies, operator permissions, monitoring and the HTTPS container template.

Run one Node 24 server per persistent data directory. A process lease prevents concurrent application processes from silently overwriting the in-memory workspace. Configure `INVOZIO_DATA_DIR`, public HTTPS `APP_URL`, persistent private storage, backups and a reverse proxy. Default host is loopback; set `HOST=0.0.0.0` when a container/proxy requires it. Production mode disables the sample demo. Provider environment changes need a restart.

```powershell
npm ci
npm run lint
npm test
npm run build
npm run test:production
npm audit
$env:NODE_ENV="production"
npm start
```

The production smoke uses disposable data, starts the compiled server/worker, checks trial and saved preference, disabled unconfigured checkout, local OCR files, process leasing, GST import/report exports, complete backup verification and the compiled offline restore CLI. No real payment or message is created. CI runs the same checks. A Dockerfile is provided with a non-root runtime and persistent `/app/data`; pass server secrets at runtime, never as image build arguments. Container construction needs validation in a Docker-equipped environment.

## External work still required

The software does not provision hosting, DNS/TLS, a merchant account, verified email sender, approved WhatsApp/SMS templates, bank consent/feeds, or an authorized GST provider. GST working reports do not submit returns, generate live IRNs or e-way bills, and Portal JSON remains disabled pending a bundled official versioned schema and validator. Legal business details, applicable subscription tax/refund terms, production monitoring, account recovery and provider-specific acceptance tests must be finalized by the operator. See GST_MODULE.md for calculation/reporting boundaries and extraction language support.
