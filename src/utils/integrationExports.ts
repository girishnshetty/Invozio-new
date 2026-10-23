import { cash, postedDocument, saleDocument } from '../../shared/commerce';
import { parseCSV } from './billing';
import { escapeHTML } from './invoiceFormatting';
type Row = Record<string, any>;
export function shopifyProductRows(products: Row[], businessName: string) {
  return [['Handle', 'Title', 'Body (HTML)', 'Vendor', 'Type', 'Tags', 'Published', 'Status', 'Option1 Name', 'Option1 Value', 'Variant SKU', 'Variant Barcode', 'Variant Price', 'Variant Taxable', 'Variant Requires Shipping'], ...products.map(p => [`invozio-${String(p.id).replace(/[^a-zA-Z0-9-]/g, '').toLowerCase()}`, p.productName, '', businessName, p.category || '', 'invozio-import', 'FALSE', 'draft', 'Title', 'Default Title', p.sku || '', p.barcode || '', Number(p.defaultRate).toFixed(2), Number(p.gstRate) > 0 ? 'TRUE' : 'FALSE', p.trackStock ? 'TRUE' : 'FALSE'])];
}
const xml = (value: any) => escapeHTML(String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
export function tallyVoucherXML(invoices: Row[], notes: Row[], names: Row) {
  const voucher = (row: Row, original?: Row) => {
    const credit = !!original, customer = original?.customerDetails?.customerName || row.customerDetails?.customerName;
    if (!customer) throw new Error('Every exported voucher needs a customer ledger name.');
    const total = Number(credit ? row.total : row.grandTotal), taxable = Number(row.subtotal || 0), cgst = Number(row.cgstTotal || 0), sgst = Number(row.sgstTotal || 0), igst = Number(row.igstTotal || 0);
    const rounding = cash(total - taxable - cgst - sgst - igst), sign = credit ? -1 : 1;
    if (![total, taxable, cgst, sgst, igst].every(Number.isFinite) || Math.abs(rounding) > 1) throw new Error('Review voucher totals before exporting to Tally.');
    const entries = [{ name: customer, amount: -total * sign, party: true }, { name: names.sales, amount: taxable * sign }, { name: names.cgst, amount: cgst * sign }, { name: names.sgst, amount: sgst * sign }, { name: names.igst, amount: igst * sign }, { name: names.rounding, amount: rounding * sign }].filter(e => e.amount);
    if (Math.abs(cash(entries.reduce((s, e) => s + e.amount, 0))) > .001 || entries.some(e => !e.name)) throw new Error('Each exported voucher must balance and have ledger names.');
    const type = credit ? 'Credit Note' : 'Sales', number = credit ? row.number : row.invoiceNo, date = String(credit ? row.date : row.invoiceDate).replace(/-/g, '');
    if (!/^\d{8}$/.test(date)) throw new Error('Review voucher dates before export.');
    return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${type}" ACTION="Create" OBJVIEW="Accounting Voucher View" REMOTEID="invozio-${xml(row.id)}"><DATE>${date}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(number)}</VOUCHERNUMBER><PARTYLEDGERNAME>${xml(customer)}</PARTYLEDGERNAME><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW><NARRATION>${xml(credit ? `Credit against ${original.invoiceNo}: ${row.reason}` : 'Sales register exported from Invozio')}</NARRATION>${entries.map(e => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(e.name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${e.amount < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${e.party ? 'Yes' : 'No'}</ISPARTYLEDGER><AMOUNT>${e.amount.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join('')}</VOUCHER></TALLYMESSAGE>`;
  };
  const sales = invoices.filter(i => saleDocument(i) && postedDocument(i));
  const vouchers = [...sales.map(i => voucher(i)), ...notes.filter(n => invoices.some(i => i.id === n.invoiceId && saleDocument(i) && postedDocument(i))).map(n => voucher(n, invoices.find(i => i.id === n.invoiceId)))];
  if (!vouchers.length) throw new Error('No posted sales or credit notes to export.');
  return `<?xml version="1.0" encoding="UTF-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>${names.company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${xml(names.company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ''}</REQUESTDESC><REQUESTDATA>${vouchers.join('')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

export type TaxRecord = { gstin: string; invoiceNumber: string; date: string; taxable: number; cgst: number; sgst: number; igst: number; row: number };
export function readTaxRegister(csv: string): TaxRecord[] {
  const rows = parseCSV(csv); if (rows.length < 2 || rows.length > 5001) throw new Error('Use a header and 1–5,000 records.');
  const headers = rows[0].map(h => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const columns = { gstin: ['gstin', 'suppliergstin'], invoiceNumber: ['invoicenumber', 'invoiceno'], date: ['date', 'invoicedate'], taxable: ['taxable', 'taxablevalue'], cgst: ['cgst'], sgst: ['sgst'], igst: ['igst'] };
  const mapping = Object.fromEntries(Object.entries(columns).map(([key, aliases]) => [key, headers.findIndex(h => aliases.includes(h))]));
  if (['gstin','invoiceNumber','date','taxable'].some(key => mapping[key] < 0)) throw new Error('Use the template headers: gstin, invoiceNumber, date, taxable, cgst, sgst, igst.');
  return rows.slice(1).map((r, index) => {
    const text = (key: string) => String(r[mapping[key]] || '').trim(); const result: TaxRecord = { gstin: text('gstin').toUpperCase(), invoiceNumber: text('invoiceNumber').toUpperCase(), date: text('date'), taxable: 0, cgst: 0, sgst: 0, igst: 0, row: index + 2 };
    if (!/^\d{2}[A-Z0-9]{13}$/.test(result.gstin) || !result.invoiceNumber || !/^\d{4}-\d{2}-\d{2}$/.test(result.date) || !Number.isFinite(Date.parse(result.date)) || new Date(result.date).toISOString().slice(0, 10) !== result.date) throw new Error(`Row ${index + 2}: check GSTIN, invoice number and ISO date.`);
    for (const key of ['taxable','cgst','sgst','igst'] as const) { const value = Number(text(key).replace(/,/g, '') || 0); if (!Number.isFinite(value) || value < 0 || Math.abs(cash(value) - value) > .00001) throw new Error(`Row ${index + 2}: use nonnegative amounts with up to two decimals.`); result[key] = value; }
    return result;
  });
}
export function reconcileTaxRegisters(purchases: TaxRecord[], statement: TaxRecord[]) {
  const key = (r: TaxRecord) => `${r.gstin}|${r.invoiceNumber}`, keys = new Set([...purchases.map(key), ...statement.map(key)]);
  return [...keys].map(id => {
    const a = purchases.filter(r => key(r) === id), b = statement.filter(r => key(r) === id), source = a[0] || b[0];
    const differences = a.length === 1 && b.length === 1 ? ['taxable','cgst','sgst','igst'].filter(k => Math.abs(a[0][k] - b[0][k]) > .010001) : [];
    const status = a.length > 1 || b.length > 1 ? 'Duplicate reference' : !a.length ? 'Missing from purchases' : !b.length ? 'Missing from statement' : a[0].date !== b[0].date ? 'Date variance' : differences.length ? 'Amount variance' : 'Matched';
    return { ...source, status, purchaseRows: a.length, statementRows: b.length, purchaseTax: cash(a.reduce((s, r) => s + r.cgst + r.sgst + r.igst, 0)), statementTax: cash(b.reduce((s, r) => s + r.cgst + r.sgst + r.igst, 0)), differences: differences.join(', ') };
  });
}
