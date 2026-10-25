import express from 'express';
import { cash, customerLedger, inventorySnapshot, invoiceDue, postedDocument, saleDocument, stockMovements, stockQuantity } from '../shared/commerce';
import { assertWarehouseStock, batchQuantity, serialState, warehouseQuantity } from '../shared/warehouse';
import { validISODate } from './paymentRecords';
type Row = Record<string, any>;
type Context = { db: Record<string, Row[]>; id: () => string; now: () => string; persist: () => void; fail: (status: number, text: string) => never; manager: (user: Row) => boolean; audit: (user: Row, text: string) => void; invoiceOf: (id: string, user: Row) => Row; event: (invoice: Row, type: string, detail: string, actor: string) => void };

export function assertCommerceInvoice(db: Record<string, Row[]>, invoice: Row, old: Row | undefined, fail: Context['fail']) {
  if (postedDocument(invoice) && (!old || !postedDocument(old))) invoice.stockPostedAt = new Date().toISOString();
  invoice.items = (invoice.items || []).map((item: Row) => ({ ...item }));
  const products = db.products.filter(p => p.orgId === invoice.orgId);
  for (const item of invoice.items || []) {
    if (!Number.isFinite(Number(item.quantity)) || item.quantity <= 0) fail(400, 'Every invoice quantity must be greater than zero.');
    let product = item.productId && products.find(p => p.id === item.productId);
    if (item.productId && !product) fail(400, 'A line item references an unavailable product.');
    if (!product) { const matches = products.filter(p => p.productName === item.productName && p.hsnSac === item.hsnSac); if (matches.length === 1) product = matches[0]; }
    if (product) { item.productId = product.id; item.unitCost = old?.items?.find((i: Row) => i.id === item.id)?.unitCost ?? product.unitCost ?? 0; }
  }
  if (old?.creditAmount && (invoice.status === 'Cancelled' || ['items', 'customerId', 'grandTotal', 'type'].some(key => JSON.stringify(old[key]) !== JSON.stringify(invoice[key])))) fail(409, 'Invoices with credit notes keep their original items, customer and total, and cannot be cancelled.');
  const projected = { ...db, invoices: [...db.invoices.filter(i => i.id !== invoice.id), invoice] };
  assertWarehouseStock(db, invoice, old, fail);
  const affected = new Set([...(old?.items || []), ...(invoice.items || [])].map(i => i.productId));
  for (const product of products.filter(p => p.trackStock && affected.has(p.id))) {
    if (stockQuantity(projected, product) < -0.0001) fail(409, `${product.productName}: insufficient stock. Adjust stock or record the purchase before posting this document.`);
  }
  const customer = db.customers.find(c => c.id === invoice.customerId && c.orgId === invoice.orgId);
  if (customer?.creditLimit > 0 && saleDocument(invoice) && postedDocument(invoice) && invoiceDue(invoice) > (old && postedDocument(old) ? invoiceDue(old) : 0)) {
    const exposure = projected.invoices.filter(i => i.orgId === invoice.orgId && i.customerId === invoice.customerId && saleDocument(i) && postedDocument(i)).reduce((sum, i) => sum + invoiceDue(i), 0);
    if (cash(exposure) > customer.creditLimit) fail(409, `This invoice exceeds ${customer.customerName}'s credit limit. Record a received payment or revise the customer's limit first.`);
  }
}

export function commerceRouter(context: Context) {
  const { db, id, now, persist, fail, manager, audit, invoiceOf, event } = context;
  const router = express.Router();
  const route = (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) => Promise.resolve().then(() => fn(req, res)).catch(next);
  router.get('/inventory/:id/history', route((req, res) => {
    if (!manager(req.user)) fail(403, 'Manager access is required for stock history.');
    const product = db.products.find(p => p.id === req.params.id && p.orgId === req.user.assignedOrgId); if (!product) fail(404, 'Product not found.');
    res.json(stockMovements(db, product).sort((a, b) => b.date.localeCompare(a.date)));
  }));
  router.post('/stock-adjustments', route((req, res) => {
    if (!manager(req.user)) fail(403, 'Manager access is required to adjust stock.');
    const product = db.products.find(p => p.id === req.body.productId && p.orgId === req.user.assignedOrgId); if (!product?.trackStock) fail(400, 'Choose a product with stock tracking enabled.');
    const quantity = Number(req.body.quantity); const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (!Number.isFinite(quantity) || !quantity || Math.abs(quantity) > 100000000 || !reason || !/^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '')) fail(400, 'Enter a nonzero adjustment, valid date and reason.');
    if (stockQuantity(db, product) + quantity < 0 || warehouseQuantity(db, product, 'main') + quantity < 0) fail(409, 'An adjustment cannot make main-warehouse stock negative.');
    const allocated = (db.stock_batches || []).filter(b => b.productId === product.id && b.orgId === product.orgId).reduce((s, b) => s + batchQuantity(db, b, 'main'), 0);
    const serials = (db.stock_serials || []).filter(s => s.productId === product.id && s.orgId === product.orgId).map(s => serialState(db, s)).filter(s => s.available && s.warehouseId === 'main').length;
    if (quantity < 0 && warehouseQuantity(db, product, 'main') + quantity < Math.max(allocated, serials) - .0001) fail(409, 'This stock is allocated to batches or serials. Use the correct sale or return workflow.');
    const row = { id: id(), orgId: req.user.assignedOrgId, productId: product.id, quantity, reason, date: req.body.date, createdAt: now(), createdBy: req.user.name };
    db.stock_adjustments.unshift(row); audit(req.user, `Adjusted ${product.productName} stock by ${quantity}: ${reason}`); persist(); res.status(201).json(row);
  }));
  router.post('/credit-notes', route((req, res) => {
    if (!manager(req.user)) fail(403, 'Manager access is required for credit notes.');
    const invoice = invoiceOf(req.body.invoiceId, req.user);
    if (!saleDocument(invoice) || !postedDocument(invoice)) fail(409, 'Choose an approved sales invoice.');
    if (invoice.paymentLinkId && invoiceDue(invoice) > 0) fail(409, 'This invoice has an online payment link. Settle or cancel that link with the payment provider before issuing a credit note.');
    const reason = String(req.body.reason || '').trim().slice(0, 1000); const date = req.body.date;
    if (!reason || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || date < invoice.invoiceDate || !Array.isArray(req.body.items)) fail(400, 'Enter a reason, return quantities and a date on or after the invoice date.');
    const previous = db.credit_notes.filter(n => n.orgId === invoice.orgId && n.invoiceId === invoice.id);
    const selectedIds = new Set();
    const items = req.body.items.map((request: Row) => {
      const item = invoice.items.find((i: Row) => i.id === request.itemId); const quantity = Number(request.quantity);
      if (!item || selectedIds.has(item.id) || !Number.isFinite(quantity) || quantity <= 0) fail(400, 'Choose valid, unique items and positive quantities.');
      selectedIds.add(item.id);
      const returned = previous.flatMap(n => n.items).filter(i => i.itemId === item.id).reduce((sum, i) => sum + i.quantity, 0);
      if (quantity + returned > item.quantity + .00001) fail(409, `${item.productName}: the returned quantity exceeds the quantity invoiced.`);
      const fraction = quantity / item.quantity;
      let serialNumbers: string[] | undefined;
      if (item.serialNumbers?.length) {
        const returnedSerials = previous.flatMap(n => n.items).filter(i => i.itemId === item.id).flatMap(i => i.serialNumbers || []);
        serialNumbers = request.serialNumbers;
        if (!Array.isArray(serialNumbers) || serialNumbers.length !== quantity || new Set(serialNumbers).size !== serialNumbers.length || serialNumbers.some(n => !item.serialNumbers.includes(n) || returnedSerials.includes(n))) fail(400, 'Select exactly the original serials being returned, excluding earlier returns.');
      }
      return { ...item, itemId: item.id, quantity, serialNumbers, amount: cash(item.amount * fraction), cgst: cash(item.cgst * fraction), sgst: cash(item.sgst * fraction), igst: cash(item.igst * fraction), cess: cash((item.cess || 0) * fraction), total: cash(item.total * fraction) };
    });
    if (!items.length) fail(400, 'Choose at least one item to credit.');
    const remaining = cash(invoice.grandTotal - previous.reduce((sum, n) => sum + n.total, 0));
    const total = Math.min(remaining, cash(items.reduce((sum, i) => sum + i.total, 0)));
    if (total <= 0) fail(409, 'This invoice is already fully credited.');
    const sequence = db.credit_notes.filter(n => n.orgId === invoice.orgId).length + 1;
    const note = { id: id(), orgId: invoice.orgId, invoiceId: invoice.id, customerId: invoice.customerId, number: `CN/${new Date().getFullYear()}/${String(sequence).padStart(4, '0')}`, date, reason, restock: !!req.body.restock, items, subtotal: cash(items.reduce((s, i) => s + i.amount, 0)), cgstTotal: cash(items.reduce((s, i) => s + i.cgst, 0)), sgstTotal: cash(items.reduce((s, i) => s + i.sgst, 0)), igstTotal: cash(items.reduce((s, i) => s + i.igst, 0)), cessTotal: cash(items.reduce((s, i) => s + (i.cess || 0), 0)), total, roundOff: cash(total - items.reduce((sum, item) => sum + item.amount + item.cgst + item.sgst + item.igst + (item.cess || 0), 0)), createdAt: now(), createdBy: req.user.name };
    db.credit_notes.unshift(note); invoice.creditAmount = cash(previous.reduce((sum, n) => sum + n.total, 0) + total);
    event(invoice, 'credit_note', `${note.number}: ${reason}`, req.user.name); audit(req.user, `Issued credit note ${note.number} for ${invoice.invoiceNo}`); persist(); res.status(201).json(note);
  }));
  router.post('/refunds', route((req, res) => {
    if (!manager(req.user)) fail(403, 'Manager access is required to record a refund.');
    const invoice = invoiceOf(req.body.invoiceId, req.user), amount = Number(req.body.amount), key = String(req.body.requestKey || '');
    if (!/^[\w-]{8,100}$/.test(key)) fail(400, 'A valid refund request key is required.');
    const previous = db.refund_entries.find(r => r.orgId === invoice.orgId && r.requestKey === key);
    if (previous) { if (previous.invoiceId !== invoice.id || previous.amount !== amount) fail(409, 'This request key belongs to another refund.'); return res.json(previous); }
    const refunded = db.refund_entries.filter(r => r.orgId === invoice.orgId && r.invoiceId === invoice.id).reduce((s, r) => s + r.amount, 0);
    const liability = cash(Math.max(0, Number(invoice.amountPaid || 0) + Number(invoice.creditAmount || 0) - invoice.grandTotal - refunded));
    if (!saleDocument(invoice) || !postedDocument(invoice) || !invoice.creditAmount || !Number.isFinite(amount) || amount <= 0 || Math.abs(cash(amount) - amount) > .000001 || amount > liability + .001) fail(400, 'Enter a positive refund no greater than the remaining credit/refund liability.');
    if (req.body.confirmed !== true || !validISODate(req.body.date) || req.body.date < invoice.invoiceDate) fail(400, 'Confirm the refund was paid and choose a valid date.');
    const method = String(req.body.method || ''), reference = String(req.body.reference || '').trim().slice(0, 200);
    if (!['Cash', 'Bank transfer', 'UPI', 'Cheque', 'Other'].includes(method) || (method !== 'Cash' && !reference)) fail(400, 'Choose a valid refund method and transaction reference.');
    if (reference && db.refund_entries.some(r => r.orgId === invoice.orgId && r.invoiceId === invoice.id && r.reference === reference && r.amount === amount)) fail(409, 'This refund reference and amount are already recorded.');
    const row = { id: id(), orgId: invoice.orgId, invoiceId: invoice.id, customerId: invoice.customerId, amount, date: req.body.date, method, reference, requestKey: key, source: 'manual', createdAt: now(), createdBy: req.user.name };
    db.refund_entries.push(row); invoice.refundedAmount = cash(refunded + amount); event(invoice, 'refund_recorded', `INR ${amount.toFixed(2)} refund recorded · ${method} · ${reference}`, req.user.name); audit(req.user, `Recorded independently paid refund for ${invoice.invoiceNo}`); persist(); res.status(201).json(row);
  }));
  return router;
}
