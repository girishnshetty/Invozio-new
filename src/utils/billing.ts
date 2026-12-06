import { csvCell } from '../../shared/csv';
import { postedDocument, saleDocument, cash } from '../../shared/commerce';
import { Invoice } from '../types';
export const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: Math.round((Number(value) || 0) * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(value || 0);
export const outstanding = (invoice: Invoice) => ['Paid', 'Cancelled'].includes(invoice.status) ? 0 : Math.max(0, Math.round((invoice.grandTotal - (invoice.amountPaid || 0) - (invoice.creditAmount || 0) + (invoice.refundedAmount || 0)) * 100) / 100);
export const today = () => new Date().toLocaleDateString('en-CA');
export function daysOverdue(invoice: Invoice) { return Math.max(0, Math.floor((Date.parse(`${today()}T00:00:00`) - Date.parse(`${invoice.dueDate}T00:00:00`)) / 86400000) || 0); }
export const displayStatus = (invoice: Invoice) => invoice.creditAmount && !outstanding(invoice) && invoice.status !== 'Cancelled' ? 'Settled' : outstanding(invoice) > 0 && daysOverdue(invoice) > 0 ? 'Overdue' : invoice.status;
export function downloadCSV(name: string, rows: any[][]) {
  // Prevent spreadsheet software interpreting customer-provided cells as formulas.
  const text = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  download(name, '\uFEFF' + text, 'text/csv;charset=utf-8');
}
export function download(name: string, data: string, type: string) { const url = URL.createObjectURL(new Blob([data], { type })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
export function parseCSV(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (char === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else cell += char;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quoted field.');
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); return rows;
}
export function prefKey(name: string, orgId: string) { return `invozio:${orgId}:${name}`; }
export function readPref<T>(name: string, orgId: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(prefKey(name, orgId)) || 'null') ?? fallback; } catch { return fallback; } }

export const postedSale = (invoice: Invoice) => saleDocument(invoice) && postedDocument(invoice);
export function collectedAmount(invoice: Invoice) {
  const paid = invoice.amountPaid ?? (invoice.status === 'Paid' ? invoice.grandTotal : 0);
  return cash(paid - (invoice.refundedAmount || 0));
}
