# Integrated GST implementation plan

This extends the existing React/Vite/Express application and its SQLite collection store. Sales and purchases remain in `invoices` (`invoice` / `purchase_order`); existing linked sales credits remain in `credit_notes`. No invoice data is replaced or reimported.

1. Add a backward-compatible collection migration for GST registrations, invoice review metadata, secure uploaded-document metadata, reconciliation runs, adjustments and immutable return snapshots/events.
2. Implement a decimal calculation service that reads posted existing documents, identifies duplicates, separates tax heads and ITC review, and explains utilization and cash-only reverse charge. Preserve actual recorded tax values and flag discrepancies.
3. Add authenticated local PDF/OCR/Excel/CSV upload and review. Save reviewed imports into the existing invoice collection or link the original to a matching existing invoice. Keep originals outside the public directory.
4. Add eight native GST screens, period/registration filters, calculator, reconciliation, ITC review, working GSTR-1 and GSTR-3B reports, and controlled filing history.
5. Generate server-side CSV, Excel and PDF working reports. Disable GST Portal JSON until a versioned official schema and section-level validation are supplied. Downloads never mark returns filed.
6. Test calculations, uploads, isolation, duplicates, ITC restrictions, notes, period boundaries, IFF handling, frozen history and report exports. Re-run existing tests and build; inspect the native UI.

Compliance sources and practical limits will be documented with the completed module. Local OCR does not determine legal ITC eligibility. Filing status is a manually recorded attestation, not a verified GST Portal submission.
