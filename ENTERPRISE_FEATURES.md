# Connected business operations

Implemented locally on 25 October 2026. Open **Connected operations → Business operations**. Its tabs contain the following workflows. Timesheets, Branch workspace and My follow-up tasks also have direct navigation links.

| Feature | Available workflow |
| --- | --- |
| Supplier payables | Supplier directory, bills with due dates, overdue balances, partial independently confirmed payments, duplicate-request/reference checks and supplier statement CSV. Payments record transfers made elsewhere; they never initiate transfers. |
| Purchase to receipt | Draft/issued/cancelled purchase orders; partial goods receipts; linked supplier bill drafts; received-quantity limits; price-variance explanations; posted bills and unpaid bill voids. |
| Project timesheets | Manual minutes, a server-persisted start/stop timer, billable rates, submission/review/rejection, and conversion of selected approved time into one unpaid invoice draft. |
| Accountant desk | A dedicated accountant role, correction requests and manager resolutions, monthly review checklists and scoped financial review. |
| General ledger | Opt-in initialization from existing financial records, a chart of accounts, balanced manual journals/reversals, automatic source adjustments, trial-balance CSV, cumulative profit/loss and an as-of balance sheet. |
| Workflow rules | Typed overdue/discount/low-stock triggers, deduplicated local follow-up tasks and discount-based invoice approval requirements. Rules do not send external messages. |
| Collections | Customer payment promises, promise fulfillment/breach checks, disputes/resolutions and assigned follow-up tasks. A promise does not count as payment. |
| Replenishment | Thirty-day sales and restocked returns, current quantities, unreceived issued orders, supplier lead/safety days, minimum orders and pack rounding. Suggestions require purchasing review. |
| Report builder | Saved dataset/column/date/branch filters, preview, private CSV snapshots and daily/Monday export generation while the server runs. No scheduled email is sent. |
| Enterprise identity | Device/security-key passkey enrollment and sign-in, one-use origin-bound challenges, required user verification, signature/counter checks; optional OIDC company sign-in with PKCE/state/nonce and a token-protected SCIM Users API. |
| Branch operations | Branch codes and dedicated receiving warehouses, session branch selection, team branch restrictions, branch invoice numbering, scoped financial views and consolidated administrator reporting. |
| Foreign corrections | Value-based foreign credit notes, credit PDF preparation, independently paid foreign refunds, invoice-rate carrying amounts and exchange gain/loss journal effects when the ledger is enabled. |

## Purchasing and inventory

Existing **Purchases** documents remain available. The new purchase-order register is distinct: issuing an order does not increase stock. A goods receipt adds one stock adjustment per tracked product; a supplier bill never adds that stock again. Do not record the same delivery both as a legacy purchase document and a new goods receipt.

Receipt quantities cannot exceed the unreceived order quantity. A matched bill cannot post quantities beyond received, uninvoiced goods. Price differences need a recorded explanation. A standalone bill records a payable without receiving stock. Bill numbers are unique per supplier. Posted bills with payments cannot be voided. Payment entries are immutable and record independently verified payments; supplier credit/debit adjustments and outgoing bank-payment execution are separate follow-on work.

Goods go into the branch receiving warehouse. Batch-tracked products require an existing batch; create it with zero opening allocation in Warehouses first. For serial-tracked goods, receive the units and then register their serials/IMEIs in Warehouses before selling them. Restricted branch teams need an unrestricted inventory manager for these shared traceability controls.

## Timesheets and financial review

Team members see their own time; financial reviewers see time within their branch scope. Timers persist on the server, allow one running timer per user and stop into a draft. The maximum timer/recorded daily total is 24 hours. Discard an overdue timer and enter reviewed time manually. Managers cannot approve their own submitted time; administrators may do so. Invoiced time stays fixed and repeated conversion requests return the existing invoice.

The accountant role can read financial workspaces, request corrections, maintain closing checklists and post/reverse balanced manual journals. It cannot edit operational invoices, record payments, change team roles, receive goods or resolve its own operational correction requests as a manager. Assign this role under Team members. Month-end checklists record review confirmations; they do not automatically reconcile a bank or close a tax period. Use the existing period-lock screen to protect dates.

## Ledger mapping and limits

An administrator initializes the ledger explicitly. Existing sources are projected into balanced journals without rewriting source documents. Subsequent source changes create adjustment entries; changing a posting date reverses the old period and posts the new period. Manual journal reversals append history. Financial date locks apply to new operations and manual journals.

System accounts cover cash/bank, receivables, input/output tax, payables, opening equity, sales, purchases, operating expenses, returns, exchange differences and rounding. Manual opening balances and custom accounts are supported. Recorded purchase bills debit purchases, not a calculated perpetual inventory valuation. **Inventory valuation, cost-of-goods-sold, depreciation, bank-charge splits, accruals and statutory presentation require accountant-reviewed manual entries.** Negative receivables can represent customer credits. The displayed statements are ledger-based working statements, not a certified accounting or tax-filing service. Profit/loss is cumulative through the chosen date; date-filtered journal exports support further period analysis.

## Branch permissions

An administrator can create branches and assign non-administrator teammates a list of allowed branches. Saving restrictions ends that teammate's sessions. No membership restriction means organization-wide access; an explicitly empty branch list grants no financial branch access. Administrators/operators remain unrestricted.

Legacy untagged financial records belong to Main branch. Selected branch views filter invoice/expense/receipt data and financial reports. New branch invoices use the branch code and consume that branch's warehouse stock. Product/customer master data and the chart of accounts remain shared. Existing organization-wide GST, inventory administration, integrations and customer-wide sharing tools are denied to restricted accounts; these users use scoped invoices and the new operations tabs. Offline branch-invoice synchronization requires online review rather than silently assigning a different branch.

## Reports and follow-up work

Report datasets are posted sales, expenses, supplier bills, projects and journals. Columns are allowlisted, snapshots are limited to 5,000 rows and previews to 100. CSV fields protect formula-leading text. Generated exports are private authenticated records included in database recovery. Scheduling uses the Indian business date and produces at most one daily/Monday snapshot per saved report/day. Keep an appropriate export-retention policy on a hosted installation. In-app task completion and customer promises do not change invoice amounts or create receipts.

Replenishment is an organization-wide inventory planning view, using 30 days of sales rather than a demand-prediction model. Low-stock rules create tasks; discount rules can require draft review. Rules never execute arbitrary code or initiate payments.

## Passkeys, company sign-in and provisioning

Passkeys use the browser/device's WebAuthn prompt. Enrollment requires a real account and reauthentication. Biometric/PIN data stays on the device. HTTPS is required outside loopback development. Credentials are bound to the exact configured application origin/RP hostname; switching between localhost and 127.0.0.1 changes the relying party. Existing authenticator requirements remain in force after passkey verification.

Set `INVOZIO_SSO_ISSUER`, `INVOZIO_SSO_CLIENT_ID`, `INVOZIO_SSO_CLIENT_SECRET`, and `INVOZIO_SSO_ORG_ID` together for one trusted OIDC provider/workspace. Configure a public HTTPS `APP_URL`, a persistent `INVOZIO_ENCRYPTION_KEY`, and register the exact redirect URI `APP_URL/api/auth/sso/callback` with the provider. Only an existing active account in the bound workspace with a verified provider email can sign in; the immutable issuer/subject is then linked. OAuth state, PKCE and nonce are verified, and existing two-factor verification is still required. No provider tokens are stored as workspace sessions. A recent company/passkey sign-in can reauthenticate authenticator enrollment without a local password.

Set `INVOZIO_SCIM_TOKEN` (at least 32 random characters) and `INVOZIO_SCIM_ORG_ID` together for centralized team provisioning at `/api/scim/v2`. Supported resources are ServiceProviderConfig and Users; Users support listing, `userName eq` filtering, create, replace, limited patch and soft deactivation. Provisioning accepts viewer, staff, manager and accountant roles; it cannot create/change administrators/operators or move users between tenants. Provisioned users are company-sign-in-only. Changes end their sessions. Bulk, Groups, arbitrary SCIM filters and password provisioning are not supported. Keep the provisioning bearer token server-side and rotate it as part of identity-provider operations.

The passkey dependency tree is pinned, including compatible ASN.1 packages, because the newest upstream dependency set referenced an unavailable version. The installed SimpleWebAuthn release contains the published attestation-verification fix. Run the lockfile/audit checks when upgrading.

## Foreign corrections and external boundaries

Foreign credit amounts use the original invoice rate and cannot exceed the uncredited invoice total. These are value credits; they do not return inventory. A paid refund cannot exceed collected foreign amounts plus credits minus the original invoice total and previous refunds. It records confirmed external payment, an explicit refund exchange rate and the INR cash/carrying difference. Automatic journals reflect those differences when enabled. Partial receipts after an unpaid credit account for the credited foreign amount.

No live bank feed, WhatsApp/SMS service, statutory GST submission, outgoing transfer, real identity-provider login or external provisioning account was connected during implementation. Authentication protocol tests use a synthetic signed authenticator and isolated provisioning fixtures. Physical device compatibility and actual OIDC/SCIM provider acceptance require staging with the owner's accounts. The existing provider-status screen continues to distinguish configured services from disconnected services.
