type Row = Record<string, any>;
export const receivedAmount = (invoice?: Row) => !invoice ? 0 : invoice.status === 'Paid' ? Number(invoice.grandTotal || 0) : Number(invoice.amountPaid || 0);
const rounded = (value: number) => Math.round(value * 100) / 100;
export function validISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function seedHistoricalReceipts(db: Record<string, Row[]>, id: () => string, now: () => string) {
  db.payment_entries ||= [];
  let count = 0;
  for (const invoice of db.invoices || []) {
    const amount = receivedAmount(invoice);
    if ((invoice.type && invoice.type !== 'invoice') || !amount || db.payment_entries.some(p => p.invoiceId === invoice.id && p.orgId === invoice.orgId)) continue;
    db.payment_entries.push({ id: id(), orgId: invoice.orgId, invoiceId: invoice.id, customerId: invoice.customerId, amount, date: invoice.paymentDate || invoice.invoiceDate, method: invoice.paymentMode || 'Historical payment balance', reference: invoice.transactionRef || '', source: 'opening', createdAt: now(), createdBy: 'Historical invoice balance' });
    count++;
  }
  return count;
}

/** Append receipts/corrections; preserve an explicit opening entry for older aggregate records. */
export function syncPaymentHistory(db: Record<string, Row[]>, invoice: Row, old: Row | undefined, actor: string, id: () => string, now: () => string, meta: Row = {}) {
  db.payment_entries ||= [];
  if (invoice.type && invoice.type !== 'invoice') return undefined;
  const previous = receivedAmount(old), next = receivedAmount(invoice);
  const delta = rounded(next - previous);
  if (!delta) return undefined;
  const recorded = db.payment_entries.filter(p => p.invoiceId === invoice.id && p.orgId === invoice.orgId).reduce((sum, p) => sum + p.amount, 0);
  const opening = rounded(previous - recorded);
  if (opening) db.payment_entries.push({ id: id(), orgId: invoice.orgId, invoiceId: invoice.id, customerId: invoice.customerId, amount: opening, date: old?.paymentDate || old?.invoiceDate || now().slice(0, 10), method: old?.paymentMode || 'Opening payment balance', reference: old?.transactionRef || '', source: 'opening', createdAt: now(), createdBy: actor });
  const receipt = { id: id(), orgId: invoice.orgId, invoiceId: invoice.id, customerId: invoice.customerId, amount: delta, date: invoice.paymentDate || invoice.invoiceDate, method: invoice.paymentMode || 'Manual payment', reference: invoice.transactionRef || '', source: meta.source || (delta < 0 ? 'correction' : 'manual'), createdAt: now(), createdBy: actor, ...meta };
  db.payment_entries.push(receipt);
  return receipt;
}
