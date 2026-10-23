type Row = Record<string, any>;
export const cash = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
export const saleDocument = (invoice: Row) => (!invoice.type || invoice.type === 'invoice') && invoice.status !== 'Cancelled';
export const postedDocument = (invoice: Row) => invoice.status !== 'Cancelled' && ['approved', 'sent'].includes(invoice.workflow || 'approved');
export const invoiceDue = (invoice: Row) => ['Paid', 'Cancelled'].includes(invoice.status) ? 0 : Math.max(0, cash(invoice.grandTotal - (invoice.amountPaid || 0) - (invoice.creditAmount || 0) + (invoice.refundedAmount || 0)));
export function stockMovements(db: Record<string, Row[]>, product: Row, excludeInvoice = ''): Row[] {
  if (!product.trackStock) return [];
  const rows: Row[] = [{ id: `opening-${product.id}`, date: product.stockTrackedFrom?.slice(0, 10) || product.createdAt?.slice(0, 10) || '', type: 'Opening balance', reference: 'Opening stock', quantity: Number(product.openingStock || 0), actor: product.createdBy || 'Workspace' }];
  for (const adjustment of db.stock_adjustments || []) if (adjustment.orgId === product.orgId && adjustment.productId === product.id) rows.push({ ...adjustment, reference: adjustment.reason, type: 'Adjustment', actor: adjustment.createdBy });
  for (const invoice of db.invoices || []) {
    if (invoice.id === excludeInvoice || invoice.orgId !== product.orgId || !postedDocument(invoice) || (product.stockTrackedFrom && invoice.createdAt < product.stockTrackedFrom) || !['invoice', 'purchase_order', undefined].includes(invoice.type)) continue;
    const quantity = (invoice.items || []).filter((item: Row) => item.productId === product.id).reduce((sum: number, item: Row) => sum + Number(item.quantity || 0), 0);
    if (quantity) rows.push({ id: invoice.id, date: invoice.invoiceDate, createdAt: invoice.createdAt, type: invoice.type === 'purchase_order' ? 'Purchase' : 'Sale', reference: invoice.invoiceNo, quantity: quantity * (invoice.type === 'purchase_order' ? 1 : -1), actor: invoice.createdBy });
  }
  for (const note of db.credit_notes || []) if (note.orgId === product.orgId && note.restock) {
    const quantity = note.items.filter((item: Row) => item.productId === product.id).reduce((sum: number, item: Row) => sum + item.quantity, 0);
    if (quantity) rows.push({ id: note.id, date: note.date, createdAt: note.createdAt, type: 'Sales return', reference: note.number, quantity, actor: note.createdBy });
  }
  return rows;
}
export const stockQuantity = (db: Record<string, Row[]>, product: Row, excludeInvoice = '') => Math.round(stockMovements(db, product, excludeInvoice).reduce((sum, row) => sum + row.quantity, 0) * 1000) / 1000;
export function inventorySnapshot(db: Record<string, Row[]>, orgId: string) {
  return db.products.filter(p => p.orgId === orgId).map(product => ({ productId: product.id, quantity: stockQuantity(db, product), tracked: !!product.trackStock }));
}
export function customerLedger(invoices: Row[], notes: Row[], customerId: string, payments: Row[] = [], refunds: Row[] = []): Row[] {
  const sales = invoices.filter(i => saleDocument(i) && postedDocument(i) && i.customerId === customerId);
  const rows: Row[] = [];
  for (const invoice of sales) {
    rows.push({ id: invoice.id, invoiceId: invoice.id, date: invoice.invoiceDate, reference: invoice.invoiceNo, type: 'Invoice', debit: invoice.grandTotal, credit: 0 });
    const entries = payments.filter(p => p.invoiceId === invoice.id);
    if (entries.length) for (const payment of entries) rows.push({ id: payment.id, invoiceId: invoice.id, date: payment.date, reference: payment.reference || invoice.invoiceNo, type: payment.source === 'opening' ? 'Opening payment balance' : payment.amount < 0 ? 'Receipt correction' : payment.source === 'razorpay' ? 'Verified online payment' : 'Payment received', debit: payment.amount < 0 ? -payment.amount : 0, credit: payment.amount > 0 ? payment.amount : 0 });
    else {
      const received = invoice.status === 'Paid' ? invoice.grandTotal : Number(invoice.amountPaid || 0);
      if (received) rows.push({ id: `payment-${invoice.id}`, invoiceId: invoice.id, date: invoice.paymentDate || invoice.invoiceDate, reference: invoice.transactionRef || invoice.invoiceNo, type: 'Historical payment balance', debit: 0, credit: received });
    }
  }
  for (const note of notes.filter(n => n.customerId === customerId && sales.some(i => i.id === n.invoiceId))) rows.push({ id: note.id, invoiceId: note.invoiceId, date: note.date, reference: note.number, type: 'Credit note', debit: 0, credit: note.total });
  for (const refund of refunds.filter(r => r.customerId === customerId && sales.some(i => i.id === r.invoiceId))) rows.push({ id: refund.id, invoiceId: refund.invoiceId, date: refund.date, reference: refund.reference || 'Refund', type: 'Refund paid', debit: refund.amount, credit: 0 });
  let balance = 0;
  return rows.sort((a, b) => a.date.localeCompare(b.date) || Number(b.type === 'Invoice') - Number(a.type === 'Invoice') || a.id.localeCompare(b.id)).map(row => ({ ...row, balance: balance = cash(balance + row.debit - row.credit) }));
}
export function billingLine(product: Row, quantity: number, rate: number, interstate = false, discount = 0) {
  const total = cash(quantity * rate * (1 - discount / 100));
  const amount = cash(total / (1 + Number(product.gstRate || 0) / 100));
  const tax = cash(total - amount);
  const cgst = interstate ? 0 : cash(tax / 2);
  return { id: product.id, productId: product.id, productName: product.productName, hsnSac: product.hsnSac, gstRate: Number(product.gstRate || 0), quantity, rate: rate * (1 - discount / 100), listRate: rate, discountPercent: discount, amount, cgst, sgst: interstate ? 0 : cash(tax - cgst), igst: interstate ? tax : 0, total, unitCost: Number(product.unitCost || 0) };
}
