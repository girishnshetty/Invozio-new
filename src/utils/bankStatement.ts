export type StatementField = 'date' | 'amount' | 'reference' | 'description';
export type StatementRow = { date: string; amount: number; reference: string; description: string };
export const statementFields: StatementField[] = ['date', 'amount', 'reference', 'description'];
export function suggestStatementMapping(headers: string[]): Record<StatementField, number> {
  const aliases: Record<StatementField, string[]> = { date: ['date', 'transactiondate', 'valuedate', 'txndate', 'postingdate'], amount: ['credit', 'creditamount', 'deposit', 'depositamount', 'received', 'amount'], reference: ['reference', 'transactionid', 'transactionreference', 'refno', 'referenceid', 'utr', 'chequerefno', 'chqrefno'], description: ['description', 'narration', 'particulars', 'details', 'remarks'] };
  const normalized = headers.map(h => h.toLowerCase().replace(/[^a-z]/g, ''));
  return Object.fromEntries(statementFields.map(field => [field, normalized.findIndex(h => aliases[field].includes(h))])) as Record<StatementField, number>;
}
export function normalizeStatementDate(value: string, order: string): string {
  if (order === 'iso') return value.trim().slice(0, 10);
  const parts = value.trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (!parts) return '';
  return `${parts[3]}-${(order === 'dmy' ? parts[2] : parts[1]).padStart(2, '0')}-${(order === 'dmy' ? parts[1] : parts[2]).padStart(2, '0')}`;
}
export function prepareStatementRows(rows: string[][], mapping: Record<StatementField, number>, dateOrder = 'iso') {
  return rows.slice(1).map((cells, index) => {
    const get = (field: StatementField) => cells[mapping[field]]?.trim() || '';
    const raw = get('amount').replace(/[₹,\s]/g, '').replace(/^INR/i, '');
    const outgoing = raw.startsWith('-') || /^\(.*\)$/.test(raw) || /dr$/i.test(raw);
    const amount = Number(raw.replace(/[()]/g, '').replace(/(?:cr|dr)$/i, ''));
    const row: StatementRow = { date: normalizeStatementDate(get('date'), dateOrder), amount, reference: get('reference'), description: get('description') };
    const errors: string[] = [];
    if (outgoing || !raw || amount === 0) return { row, index: index + 2, errors, skipped: true, reason: outgoing ? 'Outgoing / debit entry' : 'No incoming credit' };
    const date = new Date(`${row.date}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== row.date) errors.push('Invalid date');
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(Math.round(amount * 100) / 100 - amount) > .000001) errors.push('Invalid credit amount');
    if (!row.reference) errors.push('Transaction reference required');
    return { row, index: index + 2, errors, skipped: false, reason: '' };
  });
}
