import express from 'express';
import { createHash } from 'node:crypto';
import { cash, invoiceDue, postedDocument, saleDocument } from '../shared/commerce';
import { receivedAmount, syncPaymentHistory, validISODate } from './paymentRecords';
type Row = Record<string, any>;
type Context = { db: Record<string, Row[]>; id: () => string; now: () => string; persist: () => void; fail: (status: number, text: string) => never; manager: (user: Row) => boolean; audit: (user: Row, text: string) => void; invoiceOf: (id: string, user: Row) => Row; event: (invoice: Row, type: string, detail: string, actor: string) => void };

export function reconciliationRouter({ db, id, now, persist, fail, manager, audit, invoiceOf, event }: Context) {
  const router = express.Router();
  const route = (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) => Promise.resolve().then(() => fn(req, res)).catch(next);
  const incoming = (invoice: Row, amount: number, date: string, method: string, reference: string, actor: string, meta: Row = {}) => {
    if (!saleDocument(invoice) || !postedDocument(invoice)) fail(409, 'Payments can only be recorded against a posted sales invoice.');
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(cash(amount) - amount) > .000001 || amount > invoiceDue(invoice) + .001) fail(400, 'Enter a positive amount in rupees and paise, no greater than the outstanding balance.');
    if (!validISODate(date)) fail(400, 'Choose a valid payment date.');
    if (reference && db.payment_entries.some(p => p.invoiceId === invoice.id && p.orgId === invoice.orgId && p.amount === amount && p.reference?.toLowerCase() === reference.toLowerCase() && !db.payment_entries.some(r => r.reversesEntryId === p.id))) fail(409, 'A receipt with this reference and amount is already recorded. Match the existing receipt instead.');
    const old = { ...invoice };
    invoice.amountPaid = cash(receivedAmount(invoice) + amount);
    invoice.status = invoice.amountPaid >= invoice.grandTotal ? 'Paid' : 'Partially Paid';
    invoice.paymentDate = date; invoice.paymentMode = method; invoice.transactionRef = reference;
    const receipt = syncPaymentHistory(db, invoice, old, actor, id, now, meta);
    event(invoice, 'payment_recorded', `INR ${amount.toFixed(2)} received · ${method}${reference ? ` · ${reference}` : ''}`, actor);
    return receipt;
  };
  router.post('/payments', route((req, res) => {
    if (req.user.role === 'viewer') fail(403, 'Read-only access.');
    const invoice = invoiceOf(req.body.invoiceId, req.user);
    const key = String(req.body.idempotencyKey || '');
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(key)) fail(400, 'A valid payment request key is required.');
    const existing = db.payment_entries.find(p => p.orgId === req.user.assignedOrgId && p.requestKey === key);
    if (existing) { if (existing.invoiceId !== invoice.id || existing.amount !== Number(req.body.amount)) fail(409, 'This payment request key was used for a different receipt.'); return res.json({ invoice, receipt: existing }); }
    const method = String(req.body.method || '').trim();
    if (!['Bank transfer', 'UPI', 'Cash', 'Cheque', 'Other'].includes(method)) fail(400, 'Choose a valid payment method.');
    const receipt = incoming(invoice, Number(req.body.amount), req.body.date, method, String(req.body.reference || '').trim().slice(0, 200), req.user.name, { requestKey: key });
    audit(req.user, `Recorded payment for ${invoice.invoiceNo}`); persist(); res.status(201).json({ invoice, receipt });
  }));
  router.use((req: any, _res, next) => { if (!manager(req.user)) return next(Object.assign(new Error('Manager access is required for bank reconciliation.'), { status: 403 })); next(); });
  router.post('/bank-imports', route((req, res) => {
    const account = String(req.body.account || '').trim().slice(0, 120);
    if (!account || !Array.isArray(req.body.rows) || !req.body.rows.length || req.body.rows.length > 1000) fail(400, 'Provide an account label and between 1 and 1,000 statement rows.');
    const rows = req.body.rows.map((row: Row, index: number) => {
      const amount = Number(row.amount); const reference = String(row.reference || '').trim().slice(0, 200); const description = String(row.description || '').trim().slice(0, 500);
      if (!validISODate(row.date) || !reference || !Number.isFinite(amount) || amount <= 0 || Math.abs(cash(amount) - amount) > .000001) fail(400, `Statement row ${index + 1}: use a valid date, positive credit amount and transaction reference.`);
      const fingerprint = createHash('sha256').update(JSON.stringify([req.user.assignedOrgId, account.toLowerCase(), row.date, amount, reference.toLowerCase()])).digest('hex');
      return { id: id(), orgId: req.user.assignedOrgId, date: row.date, amount, reference, description, account, fingerprint, status: 'unmatched', createdAt: now(), createdBy: req.user.name };
    });
    let imported = 0, duplicates = 0;
    for (const row of rows) { if (db.bank_transactions.some(t => t.orgId === row.orgId && t.fingerprint === row.fingerprint)) { duplicates++; continue; } db.bank_transactions.push(row); imported++; }
    audit(req.user, `Imported ${imported} bank credits for ${account}; ${duplicates} duplicates skipped`); persist(); res.status(201).json({ imported, duplicates });
  }));
  const transaction = (req: any) => { const row = db.bank_transactions.find(t => t.id === req.params.id && t.orgId === req.user.assignedOrgId); if (!row) fail(404, 'Statement transaction not found.'); return row; };
  router.post('/bank-transactions/:id/match', route((req, res) => {
    const row = transaction(req); if (row.status !== 'unmatched') fail(409, 'This statement entry is already matched or ignored.');
    if (req.body.paymentEntryId) {
      const receipt = db.payment_entries.find(p => p.id === req.body.paymentEntryId && p.orgId === row.orgId && p.amount > 0);
      if (!receipt || Math.abs(receipt.amount - row.amount) > .001) fail(400, 'Choose an existing receipt for the same amount.');
      const invoice = invoiceOf(receipt.invoiceId, req.user);
      if (!saleDocument(invoice) || !postedDocument(invoice)) fail(409, 'Choose a receipt against an active posted sales invoice.');
      if (db.payment_entries.some(p => p.reversesEntryId === receipt.id)) fail(409, 'This receipt was reversed and cannot be reconciled.');
      const reconciled = db.bank_transactions.filter(t => t.status === 'matched' && t.invoiceId === invoice.id).reduce((sum, t) => sum + t.amount, 0);
      if (reconciled + row.amount > receivedAmount(invoice) + .001) fail(409, 'This match would exceed the invoice’s recorded receipts. Review any payment corrections first.');
      if (db.bank_transactions.some(t => t.status === 'matched' && t.paymentEntryId === receipt.id)) fail(409, 'This receipt is already matched to another statement entry.');
      Object.assign(row, { status: 'matched', invoiceId: invoice.id, paymentEntryId: receipt.id, recordedReceipt: false, matchedAt: now(), matchedBy: req.user.name });
      receipt.bankTransactionId = row.id;
      audit(req.user, `Linked bank credit ${row.reference} to existing receipt for ${invoice.invoiceNo}`); persist(); return res.json(row);
    }
    const invoice = invoiceOf(req.body.invoiceId, req.user);
    const receipt = incoming(invoice, row.amount, row.date, 'Bank transfer', row.reference, req.user.name, { source: 'bank_statement', bankTransactionId: row.id });
    Object.assign(row, { status: 'matched', invoiceId: invoice.id, paymentEntryId: receipt?.id, recordedReceipt: true, matchedAt: now(), matchedBy: req.user.name });
    audit(req.user, `Matched bank credit ${row.reference} to ${invoice.invoiceNo}`); persist(); res.json(row);
  }));
  router.post('/bank-transactions/:id/unmatch', route((req, res) => {
    const row = transaction(req); const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (row.status !== 'matched' || !reason) fail(409, 'Choose a matched entry and provide a correction reason.');
    const invoice = invoiceOf(row.invoiceId, req.user); const old = { ...invoice };
    if (row.recordedReceipt === false) {
      const receipt = db.payment_entries.find(p => p.id === row.paymentEntryId && p.orgId === row.orgId);
      if (receipt) delete receipt.bankTransactionId;
      db.reconciliation_events.push({ id: id(), orgId: row.orgId, bankTransactionId: row.id, action: 'unlinked', reason, paymentEntryId: row.paymentEntryId, invoiceId: invoice.id, createdAt: now(), createdBy: req.user.name });
      Object.assign(row, { status: 'unmatched', invoiceId: null, paymentEntryId: null, matchedAt: null, matchedBy: null });
      audit(req.user, `Unlinked bank credit ${row.reference}: ${reason}`); persist(); return res.json(row);
    }
    if (receivedAmount(invoice) < row.amount) fail(409, 'The invoice payment balance was already corrected. Review its receipt history first.');
    invoice.amountPaid = cash(receivedAmount(invoice) - row.amount); invoice.status = invoice.amountPaid > 0 ? 'Partially Paid' : 'Pending';
    invoice.paymentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); invoice.transactionRef = row.reference;
    const reversal = syncPaymentHistory(db, invoice, old, req.user.name, id, now, { source: 'correction', reversesEntryId: row.paymentEntryId, reason });
    db.reconciliation_events.push({ id: id(), orgId: row.orgId, bankTransactionId: row.id, action: 'unmatched', reason, paymentEntryId: row.paymentEntryId, reversalEntryId: reversal?.id, invoiceId: invoice.id, createdAt: now(), createdBy: req.user.name });
    event(invoice, 'payment_corrected', `Statement receipt reversed: ${row.reference} · ${reason}`, req.user.name);
    Object.assign(row, { status: 'unmatched', invoiceId: null, paymentEntryId: null, matchedAt: null, matchedBy: null });
    audit(req.user, `Unmatched bank credit ${row.reference}: ${reason}`); persist(); res.json(row);
  }));
  router.post('/bank-transactions/:id/status', route((req, res) => {
    const row = transaction(req); if (row.status === 'matched') fail(409, 'Unmatch a reconciled entry before changing its status.');
    if (!['unmatched', 'ignored'].includes(req.body.status)) fail(400, 'Invalid statement status.');
    row.status = req.body.status; audit(req.user, `${row.status === 'ignored' ? 'Ignored' : 'Restored'} statement entry ${row.reference}`); persist(); res.json(row);
  }));
  return router;
}
