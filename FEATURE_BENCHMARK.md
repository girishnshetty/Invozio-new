# Connected business workspace

Reference review: 23 October 2026. Sources: [Swipe](https://getswipe.in/), [Swipe product updates](https://getswipe.in/product-updates), [myBillBook](https://mybillbook.in/), and its [inventory feature page](https://mybillbook.in/s/best-inventory-management-software/).

The strongest common product pattern is a connected chain: catalogue → invoice → stock movement → customer balance → collection/reporting. Invozio retains its own blue-and-white enterprise design and the invoice format supplied by the user.

| Capability reviewed | Invozio implementation |
| --- | --- |
| Fast billing / POS | Dedicated Quick billing desk; product cards, category filtering, SKU/barcode search with Enter, quantity controls, discounts, tax-inclusive selling prices, customer selection and settlement recording. Saves real invoices through the existing approval process. |
| Inventory | Stock tracking opt-in per product; SKU, barcode, unit, category, opening quantity, reorder level, low-stock alerts, current cost valuation and CSV register. Purchases add stock and posted sales reduce it. Adjustments require a reason and manager access. |
| Price lists | Standard and wholesale prices per product, with a default price tier per customer. Billing applies the chosen tier; custom selling prices and line discounts remain editable. |
| Party ledgers / customer accounts | Customer profile, payment terms, credit limit, invoice history, date-filtered running ledger, opening balance and CSV statement. New receipts retain their individual dates, methods and references; migrated cumulative payments are explicitly labelled historical balances. |
| Receipts and bank reconciliation | Individual receipt register, verified-provider labels, manual payment confirmation and CSV export. Managers import statement credits with column/date mapping and duplicate checks, then review matches to existing receipts or record new receipts against open invoices. Unmatching preserves a correction trail. |
| Catalogue / customer migration | CSV templates, column mapping and validated previews include SKU, barcode, categories, units, cost, wholesale pricing and opening stock; customer terms, credit limits and price tiers respect role permissions. |
| Credit / sales returns | Manager-issued full or partial credit notes linked to the original invoice; quantity limits, credit balance updates, optional restocking, PDF preview/export, audit history and refund/customer-credit liability. No automatic bank refunds. |
| Business reports | Business command center: period net sales, credits, recorded cost-based indicative gross profit, customer contribution, working-capital summary, collection priorities and replenishment watchlist. Accountant sales register export. |
| Sharing and collection | Existing secure expiring invoice links, invoice PDFs, Razorpay payment links, Resend email and scheduled reminders are retained. Live delivery and collection require the business's provider configuration. |
| Brand / invoice customization | The supplied gradient invoice format is now the default, with three billing columns, detailed GST table, banking information, amount in words and signatory area. Workspace logo and signature uploads are available. |
| Enterprise controls | Existing tenant isolation, roles, approvals, comments, activity records, session authentication and server-side validation apply to the new workflows. Drafts do not consume stock; posting checks stock and credit. |

## Product rules

- Opening stock is the physical count when tracking begins; older documents are excluded. Subsequent changes use immutable adjustment entries.
- Invoice edits, cancellation and deletion recompute stock rather than double-counting movements. Removing a purchase that would leave negative stock is rejected.
- Returned quantities cannot exceed the original invoice, including earlier returns. Invoices with credit notes retain their original financial lines and cannot be deleted or cancelled.
- A credit against a paid invoice creates a customer-credit/refund liability; it is not recorded as a bank refund. Open online payment links must be settled or cancelled with the provider before crediting an unpaid invoice.
- Customer credit limits are enforced when exposure increases on a posted invoice, including approval and estimate conversion. Recurring documents that fail a stock/credit check remain drafts for review.
- Selling prices in Quick billing include GST; the document prints the pretax unit rate. Supply-state codes determine split GST or IGST. Discounts survive editing in the detailed invoice editor.
- Cost reports are indicative and depend on recorded cost snapshots. They do not constitute statutory financial statements or tax filing.
- Statement matching never transfers money. Linking an existing receipt does not record a second payment; unmatching that link leaves the receipt intact. Unmatching a newly recorded statement receipt appends a reversal instead of deleting financial history.
- Statement import covers incoming credits only. Match suggestions use references and amounts and require manual review; duplicate detection depends on using the same account label across overlapping imports.

## Deliberately separate follow-on work

Local modules now cover warehouse transfers, batch/expiry and serial tracking, public catalogue order requests, loyalty rewards, offline invoice drafts, manual refund records and compact printing. Tally XML and Shopify draft-product CSV are file exports; normalized purchase/GST CSV comparison is available locally.

Live statutory e-invoice/e-way-bill submission, GST-portal filing, Tally/Shopify synchronization, automatic bank feeds, WhatsApp/SMS campaigns, provider delivery testing and native mobile releases remain follow-on work. Public catalogue requests require staff review and do not automatically reserve stock or collect payment. The application does not claim full parity with either reference product.

## Validation

`npm run lint`, `npm test`, and `npm run build`. Integration tests use temporary databases and cover stock posting/edit/cancel, overselling prevention, stock permissions, credit notes, over-return protection, approval rejection rollback, customer credit limits, discount/tax calculations, individual receipt dates, duplicate payment requests, statement import/matching/corrections, CSV validation, existing billing and tenant isolation.
