import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import path from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { PDFParse } from 'pdf-parse';
import {
  addMoney,
  calculateGST,
  eligibleITC,
  financialYear,
  gstCalculator,
  gstDocuments,
  gstinChecksum,
  gstPeriod,
  gstRecordLocked,
  gstRegistrations,
  itcCheckKeys,
  migrateGSTCollections,
  reconcileGST2B,
  taxHeads,
  taxSum,
  utiliseITC,
  validGSTDate,
  validGSTIN,
  zeroTax,
} from '../shared/gst';
import {
  groupInvoiceLines,
  parseGST2BJSON,
  parseGSTDate,
  parseTabularFile,
  textToCandidate,
  assertSpreadsheetBudget,
} from '../api/gst/extraction';
import { exportGSTReport } from '../api/gst/reports';
import { calculateGrandTotal } from '../src/utils/helpers';

const gstin = (state = '29', pan = 'ABCDE1234F') => {
  const base = `${state}${pan}1Z`;
  return base + gstinChecksum(base);
};
const company = gstin(),
  supplier = gstin('29', 'ABCDF1234G'),
  interstate = gstin('27', 'ABCDE1234F');
const heads = (cgst = 0, sgst = 0, igst = 0, cess = 0) => ({
  cgst,
  sgst,
  igst,
  cess,
});
const checks = Object.fromEntries(itcCheckKeys.map((k) => [k, true]));
const invoice = (id = 'sale', extra: any = {}) => ({
  id,
  orgId: 'org',
  invoiceNo: id,
  invoiceDate: '2026-07-15',
  createdAt: '2026-07-15T10:00:00Z',
  dueDate: '2026-07-30',
  customerId: 'customer',
  customerDetails: {
    customerName: 'Counterparty',
    gstin: supplier,
    address: 'Test',
    email: 'test@example.test',
    phone: '9000000000',
  },
  items: [
    {
      id: 'line',
      productName: 'Service',
      hsnSac: '9983',
      gstRate: 18,
      quantity: 1,
      rate: 1180,
      amount: 1000,
      ...heads(90, 90),
      total: 1180,
    },
  ],
  subtotal: 1000,
  cgstTotal: 90,
  sgstTotal: 90,
  igstTotal: 0,
  roundOff: 0,
  grandTotal: 1180,
  amountPaid: 0,
  status: 'Pending',
  workflow: 'approved',
  type: 'invoice',
  countryOfSupply: 'India',
  placeOfSupply: 'Karnataka (29)',
  createdBy: 'Owner',
  ...extra,
});
const database = (rows: any[] = []) => {
  const db: any = {
    organisations: [{ id: 'org', name: 'Business', gstin: company }],
    invoices: rows,
    credit_notes: [],
  };
  migrateGSTCollections(db, '2026-01-01');
  db.gst_registrations.push({
    id: 'org:primary',
    registrationId: 'primary',
    orgId: 'org',
    gstin: company,
    scheme: 'qrmp',
    rule86B: 'exempt',
    rule86BReason: 'Verified statutory exception',
  });
  return db;
};
const period = { fy: '2026-27', kind: 'quarter', quarter: 2 };
const calculate = (db: any, p: any = period) =>
  calculateGST(db, 'org', 'primary', p);
test('GSTIN validates format, state and checksum, including a known registration', () => {
  assert.ok(validGSTIN('27AAPFU0939F1ZV'));
  assert.ok(validGSTIN(company));
  assert.ok(!validGSTIN(company.slice(0, 14) + 'X'));
  assert.ok(!validGSTIN('00ABCDE1234F1Z0'));
});
test('financial-year quarters and leap dates use real calendar boundaries', () => {
  for (const [q, start, end] of [
    [1, '2026-04-01', '2026-06-30'],
    [2, '2026-07-01', '2026-09-30'],
    [3, '2026-10-01', '2026-12-31'],
    [4, '2027-01-01', '2027-03-31'],
  ] as const) {
    const p = gstPeriod({ ...period, quarter: q });
    assert.equal(p.start, start);
    assert.equal(p.end, end);
  }
  assert.equal(financialYear('2027-03-31'), '2026-27');
  assert.equal(financialYear('2027-04-01'), '2027-28');
  assert.ok(validGSTDate('2024-02-29'));
  assert.ok(!validGSTDate('2026-02-29'));
  assert.equal(parseGSTDate('31/02/2026'), '');
  assert.throws(() => gstPeriod({ fy: '2026-29' }));
});
test('decimal calculator handles inclusive, interstate, cess and odd paise', () => {
  assert.deepEqual(
    gstCalculator({
      amount: 118,
      rate: 18,
      inclusive: true,
      interstate: false,
    }),
    {
      taxable: 100,
      rate: 18,
      cgst: 9,
      sgst: 9,
      igst: 0,
      cess: 0,
      total: 118,
      explanation:
        'Taxable value = inclusive amount / (1 + GST%/100 + ad-valorem cess%/100).',
    },
  );
  const n = gstCalculator({ amount: 1, rate: 5 });
  assert.equal(addMoney(n.cgst, n.sgst), 0.05);
  const c = gstCalculator({
    amount: 128,
    rate: 18,
    cessRate: 10,
    inclusive: true,
    interstate: true,
  });
  assert.equal(c.taxable, 100);
  assert.equal(c.igst, 18);
  assert.equal(c.cess, 10);
  assert.equal(c.total, 128);
  assert.throws(() => gstCalculator({ amount: -1, rate: 18 }));
  assert.throws(() => gstCalculator({ amount: 'NaN', rate: 18 }));
});
test('safe GST migration is repeatable and leaves old invoices byte-for-byte unchanged', () => {
  const source = invoice(),
    db: any = { organisations: [], invoices: [source] },
    before = JSON.stringify(db.invoices);
  assert.equal(migrateGSTCollections(db, 'date'), true);
  assert.equal(migrateGSTCollections(db, 'later'), false);
  assert.equal(JSON.stringify(db.invoices), before);
  assert.equal(db.gst_migrations.length, 1);
});
test('existing records are consumed directly and draft/cancelled/duplicate documents do not add liability', () => {
  const db = database([
    invoice(),
    invoice('draft', { workflow: 'draft' }),
    invoice('cancel', { status: 'Cancelled' }),
    invoice('duplicate', { invoiceNo: ' SALE ', createdAt: '2026-07-16' }),
  ]);
  const before = JSON.stringify(db.invoices),
    r = calculate(db);
  assert.equal(r.metrics.outputGST, 180);
  assert.equal(r.documents.filter((d) => d.included).length, 1);
  assert.equal(
    r.documents.find((d) => d.invoiceId === 'duplicate')?.excludedReason,
    'Duplicate',
  );
  assert.equal(JSON.stringify(db.invoices), before);
});
test('purchase GST stays pending until all ITC conditions are explicitly reviewed', () => {
  const db = database([
    invoice(),
    invoice('purchase', { type: 'purchase_order' }),
  ]);
  let r = calculate(db);
  assert.equal(r.metrics.purchaseGST, 180);
  assert.equal(r.metrics.eligibleITC, 0);
  assert.equal(r.metrics.pendingITC, 180);
  assert.equal(r.metrics.netLiability, 180);
  db.gst_invoice_meta.push({
    id: 'meta',
    orgId: 'org',
    invoiceId: 'purchase',
    itcStatus: 'eligible',
    checks,
    in2B: true,
    claimDate: '2026-07-20',
  });
  r = calculate(db);
  assert.equal(r.metrics.eligibleITC, 180);
  assert.equal(r.metrics.netLiability, 0);
  db.gst_invoice_meta[0].checks = { ...checks, notBlocked: false };
  assert.equal(calculate(db).metrics.eligibleITC, 0);
  db.gst_invoice_meta[0].itcStatus = 'ineligible';
  assert.equal(calculate(db).heads.ineligibleITC.cgst, 90);
});
test('matching alone never changes ITC eligibility; missing exception evidence blocks a claim', () => {
  const meta = {
    itcStatus: 'eligible',
    checks,
    exception: 'import',
    evidence: '',
  };
  assert.equal(
    eligibleITC(meta, { partyGSTIN: '', reverseCharge: false }).eligible,
    false,
  );
  const db = database([invoice('purchase', { type: 'purchase_order' })]);
  db.gst_reconciliations.push({
    orgId: 'org',
    registrationId: 'primary',
    matches: [{ documentId: 'invoice:purchase', status: 'Matched' }],
  });
  assert.equal(calculate(db).metrics.eligibleITC, 0);
});
test('ITC allocation exhausts IGST first, protects CGST/SGST boundaries and cess isolation', () => {
  const r = utiliseITC(heads(100, 100, 50, 10), heads(100, 0, 150, 20));
  assert.equal(r.utilised, 260);
  assert.equal(taxSum(r.cashBeforeRCM), 0);
  assert.equal(r.excessITC.cess, 10);
  assert.equal(r.steps[0].from, 'igst');
  assert.equal(r.steps[0].to, 'igst');
  assert.ok(
    !r.steps.some(
      (s) =>
        (s.from === 'cgst' && s.to === 'sgst') ||
        (s.from === 'sgst' && s.to === 'cgst'),
    ),
  );
  const n = utiliseITC(heads(0, 100), heads(100, 0));
  assert.equal(n.cashBeforeRCM.sgst, 100);
  assert.equal(n.excessITC.cgst, 100);
});
test('IGST chooses the shortfall that avoids stranding own-head credit', () => {
  const r = utiliseITC(heads(100, 100), heads(100, 0, 100));
  assert.equal(taxSum(r.cashBeforeRCM), 0);
  assert.ok(r.steps.some((s) => s.from === 'igst' && s.to === 'sgst'));
});
test('RCM remains cash-only; payments and excess cash stay separate from ITC', () => {
  const db = database([
    invoice(),
    invoice('purchase', { type: 'purchase_order', reverseCharge: true }),
  ]);
  db.gst_entries.push(
    {
      id: 'opening',
      orgId: 'org',
      registrationId: 'primary',
      kind: 'opening_credit',
      date: '2026-07-01',
      taxes: heads(90, 90),
    },
    {
      id: 'pay',
      orgId: 'org',
      registrationId: 'primary',
      kind: 'cash_payment',
      date: '2026-07-20',
      taxes: heads(100, 0),
    },
  );
  const r = calculate(db);
  assert.equal(r.metrics.netLiability, 180);
  assert.equal(r.heads.additionalCash.cgst, 0);
  assert.equal(r.heads.additionalCash.sgst, 90);
  assert.equal(r.heads.excessCash.cgst, 10);
  assert.equal(r.metrics.eligibleITC, 0);
});
test('opening balances only apply at the selected period start; reversals can create cash liability', () => {
  const db = database();
  db.gst_entries.push(
    {
      orgId: 'org',
      registrationId: 'primary',
      kind: 'opening_credit',
      date: '2026-07-01',
      taxes: heads(5, 5),
    },
    {
      orgId: 'org',
      registrationId: 'primary',
      kind: 'opening_credit',
      date: '2026-08-01',
      taxes: heads(500, 500),
    },
    {
      orgId: 'org',
      registrationId: 'primary',
      kind: 'itc_reversal',
      date: '2026-07-02',
      taxes: heads(10, 10),
    },
  );
  const r = calculate(db);
  assert.equal(r.heads.openingITC.cgst, 5);
  assert.equal(r.metrics.netLiability, 10);
  assert.ok(r.warnings.some((w) => w.includes('Opening credits inside')));
});
test('Rule 86B assessment reserves minimum cash only for relevant monthly turnover', () => {
  const big = invoice('big', {
    subtotal: 6000000,
    cgstTotal: 540000,
    sgstTotal: 540000,
    grandTotal: 7080000,
    items: [
      {
        ...invoice().items[0],
        amount: 6000000,
        cgst: 540000,
        sgst: 540000,
        total: 7080000,
      },
    ],
  });
  const db = database([big]);
  db.gst_registrations[0].rule86B = 'applies';
  db.gst_entries.push({
    orgId: 'org',
    registrationId: 'primary',
    kind: 'opening_credit',
    date: '2026-07-01',
    taxes: heads(600000, 600000),
  });
  const r = calculate(db);
  assert.equal(r.heads.reservedCash.cgst, 5400);
  assert.equal(r.metrics.netLiability, 10800);
});
test('credit and debit notes affect the note period once without changing the original', () => {
  const db = database([invoice()]);
  db.credit_notes.push({
    id: 'credit',
    orgId: 'org',
    invoiceId: 'sale',
    number: 'CN-1',
    date: '2026-08-01',
    items: [
      {
        ...invoice().items[0],
        quantity: 0.2,
        amount: 200,
        cgst: 18,
        sgst: 18,
        total: 236,
      },
    ],
    subtotal: 200,
    cgstTotal: 18,
    sgstTotal: 18,
    igstTotal: 0,
    total: 236,
  });
  db.gst_entries.push({
    id: 'debit',
    orgId: 'org',
    registrationId: 'primary',
    invoiceId: 'sale',
    kind: 'debit_note',
    number: 'DN-1',
    date: '2026-09-01',
    items: [
      {
        ...invoice().items[0],
        quantity: 0.1,
        amount: 100,
        cgst: 9,
        sgst: 9,
        total: 118,
      },
    ],
    subtotal: 100,
    cgstTotal: 9,
    sgstTotal: 9,
    igstTotal: 0,
    total: 118,
  });
  const r = calculate(db);
  assert.equal(r.metrics.outputGST, 162);
  assert.equal(r.metrics.taxableSales, 900);
  assert.equal(r.sections.CDNR.length, 2);
  assert.equal(db.invoices[0].grandTotal, 1180);
  assert.equal(
    calculate(db, { ...period, kind: 'month', month: 7 }).metrics.outputGST,
    180,
  );
  assert.equal(
    calculate(db, { ...period, kind: 'month', month: 8 }).metrics.outputGST,
    -36,
  );
});
test('B2CL threshold is applied by invoice date, including quarters crossing August 2024', () => {
  const source = invoice('x', {
    customerDetails: { customerName: 'Unregistered', gstin: '' },
    placeOfSupply: '27',
    invoiceDate: '2024-08-01',
    grandTotal: 118000,
    subtotal: 100000,
    cgstTotal: 0,
    sgstTotal: 0,
    igstTotal: 18000,
    items: [
      {
        ...invoice().items[0],
        amount: 100000,
        cgst: 0,
        sgst: 0,
        igst: 18000,
        total: 118000,
      },
    ],
  });
  const db = database([
    source,
    { ...source, id: 'before', invoiceNo: 'before', invoiceDate: '2024-07-31' },
  ]);
  const r = calculate(db, { fy: '2024-25', kind: 'quarter', quarter: 2 });
  assert.equal(r.sections.B2CL.length, 1);
  assert.equal(r.sections.B2CS.length, 1);
});
test('GSTR-1 includes exports, exempt, HSN and issued/cancelled document summaries', () => {
  const db = database([
    invoice(),
    invoice('export', {
      gstSupplyType: 'export_with_tax',
      placeOfSupply: '',
      customerDetails: { customerName: 'Foreign buyer', gstin: '' },
    }),
    invoice('nil', {
      gstSupplyType: 'exempt',
      subtotal: 1000,
      cgstTotal: 0,
      sgstTotal: 0,
      grandTotal: 1000,
      items: [
        { ...invoice().items[0], gstRate: 0, cgst: 0, sgst: 0, total: 1000 },
      ],
    }),
    invoice('cancel', { status: 'Cancelled' }),
  ]);
  const r = calculate(db);
  assert.equal(r.sections.EXP.length, 1);
  assert.equal(r.sections.NIL.length, 1);
  assert.ok(r.sections.HSN_B2B.length);
  assert.equal(r.sections.DOCS[0].issued, 4);
  assert.equal(r.sections.DOCS[0].cancelled, 1);
});
test('IFF already-furnished registered documents are excluded once, while quarterly activity remains visible', () => {
  const db = database([invoice()]);
  db.gst_invoice_meta.push({
    orgId: 'org',
    invoiceId: 'sale',
    iffPeriod: '2026-07',
    iffReference: 'IFF-ACK-123',
  });
  const r = calculate(db);
  assert.equal(r.sections.B2B.length, 0);
  assert.equal(r.sections.IFF_ALREADY_FURNISHED.length, 1);
  assert.equal(r.sections.HSN_B2B.length, 1);
  assert.equal(r.metrics.outputGST, 180);
});
test('amendments retain original references and signed taxable/tax deltas', () => {
  const db = database([invoice()]);
  db.gst_entries.push({
    id: 'amend',
    orgId: 'org',
    registrationId: 'primary',
    kind: 'amendment',
    invoiceId: 'sale',
    date: '2026-08-01',
    taxableDelta: -100,
    taxes: heads(-9, -9),
    reference: 'AMD-1',
    reason: 'Correct taxable value',
  });
  const r = calculate(db);
  assert.equal(r.heads.netLiability.cgst, 81);
  assert.equal(r.metrics.taxableSales, 900);
  assert.equal(r.sections.AMENDMENTS[0].invoiceId, 'sale');
});
test('bad historical numeric data is surfaced for review rather than crashing the whole dashboard', () => {
  const db = database([invoice('bad', { cgstTotal: 'not-an-amount' })]);
  const r = calculate(db);
  assert.equal(r.metrics.outputGST, 0);
  assert.ok(r.blockers.some((b) => b.message.includes('Invalid numeric data')));
});
test('reconciliation emits all seven statuses and does not net credit notes against invoice matches', () => {
  const make = (id: string) =>
    gstDocuments(database([invoice(id, { type: 'purchase_order' })]), 'org')[0];
  const a = make('matched'),
    missing = make('missing'),
    mismatch = make('mismatch'),
    duplicate = make('duplicate'),
    ineligible = make('ineligible'),
    review = make('review');
  ineligible.meta.itcStatus = 'ineligible';
  const s = (d: any) => ({
    number: d.number,
    date: d.date,
    gstin: supplier,
    taxable: d.taxable,
    taxes: d.taxes,
  });
  const statement = [
    s(a),
    { ...s(mismatch), taxable: 900 },
    s(duplicate),
    s(ineligible),
    { ...s(review), date: '2026-07-16' },
    { ...s(a), number: 'not-in-books' },
  ];
  const rows = reconcileGST2B(
    [
      a,
      missing,
      mismatch,
      duplicate,
      { ...duplicate, id: 'dup2', included: false, duplicateOf: duplicate.id },
      ineligible,
      review,
    ],
    statement,
  );
  assert.deepEqual(
    new Set(rows.map((r) => r.status)),
    new Set([
      'Matched',
      'Missing in GSTR-2B',
      'Missing in Purchase Register',
      'Amount Mismatch',
      'Duplicate',
      'Ineligible ITC',
      'Needs Review',
    ]),
  );
  assert.equal(
    reconcileGST2B([a], [{ ...s(a), kind: 'credit_note' }]).length,
    2,
  );
});
test('CSV extraction preserves decimals and explicit multi-rate line grouping while duplicate rows remain detectable', async () => {
  const csv = `invoiceNumber,date,partyName,supplierGSTIN,taxable,CGST,SGST,IGST,cess,total,gstRate,HSN,placeOfSupply,lineNumber\nP-1,15/07/2026,Supplier,${supplier},100,9,9,0,0,118,18,9983,29,1\nP-1,15/07/2026,Supplier,${supplier},100,2.5,2.5,0,0,105,5,9983,29,2`;
  const r = await parseTabularFile(Buffer.from(csv), '.csv', 'purchase');
  assert.equal(r.candidates.length, 1);
  assert.equal(r.candidates[0].items.length, 2);
  assert.equal(r.candidates[0].total, 223);
  assert.equal(
    groupInvoiceLines([
      { number: 'A', date: '2026-07-15' },
      { number: 'A', date: '2026-07-15' },
    ]).length,
    2,
  );
});
test('Excel parsing ignores formulas/hyperlinks and rejects invalid or overexpanded ZIP files', async () => {
  const book = new ExcelJS.Workbook(),
    s = book.addWorksheet('Purchases');
  s.addRow([
    'invoiceNumber',
    'date',
    'partyName',
    'supplierGSTIN',
    'taxable',
    'CGST',
    'SGST',
    'IGST',
    'total',
  ]);
  s.addRow([
    'P-1',
    '2026-07-15',
    { formula: 'HYPERLINK("https://example.test")' },
    supplier,
    100,
    9,
    9,
    0,
    118,
  ]);
  const r = await parseTabularFile(
    Buffer.from(await book.xlsx.writeBuffer()),
    '.xlsx',
  );
  assert.equal(r.candidates[0].party, '');
  assert.throws(() => assertSpreadsheetBudget(Buffer.from('not zip')));
  const fake = Buffer.alloc(46);
  fake.writeUInt32LE(0x02014b50);
  fake.writeUInt32LE(50000000, 24);
  assert.throws(() => assertSpreadsheetBudget(fake));
});
test('OCR/text review extracts tax amounts after a printed percentage and preserves mandatory review warnings', () => {
  const text = `Test Supplier\nTax Invoice\nInvoice No: P-1\nInvoice Date: 15/07/2026\nGSTIN: ${supplier}\nTaxable Value: 1000.00\nCGST @ 9%: 90.00\nSGST @ 9%: 90.00\nGrand Total: 1180.00\nHSN: 9983`;
  const r = textToCandidate(text, company);
  assert.equal(r.candidates[0].number, 'P-1');
  assert.equal(r.candidates[0].taxes.cgst, 90);
  assert.equal(r.candidates[0].total, 1180);
  assert.ok(r.candidates[0].warnings.length);
});
test('supported GSTR-2B JSON reads invoice items and credit/debit note kinds; unsupported schema fails clearly', () => {
  const data = {
    data: {
      docdata: {
        b2b: [
          {
            ctin: supplier,
            inv: [
              {
                inum: 'P-1',
                dt: '15-07-2026',
                val: 118,
                itms: [{ txval: 100, camt: 9, samt: 9 }],
              },
            ],
          },
        ],
        cdnr: [
          {
            ctin: supplier,
            nt: [
              {
                nt_num: 'DN-1',
                nt_dt: '16-07-2026',
                ntty: 'D',
                txval: 100,
                camt: 9,
                samt: 9,
              },
            ],
          },
        ],
      },
    },
  };
  const rows = parseGST2BJSON(data);
  assert.equal(rows[0].taxable, 100);
  assert.equal(rows[1].kind, 'debit_note');
  assert.throws(() => parseGST2BJSON({ unknown: [] }));
});
test('CSV, Excel and PDF exports contain real outward data; formulas are neutralized and JSON is refused', async () => {
  const db = database([invoice('=HYPERLINK("x")')]),
    snapshot = calculate(db);
  const csv = await exportGSTReport(snapshot, 'GSTR-1', 'csv');
  assert.ok(csv.bytes.toString().includes("'=HYPERLINK"));
  assert.ok(csv.bytes.toString().includes('B2B'));
  const xlsx = await exportGSTReport(snapshot, 'GSTR-1', 'xlsx'),
    book = new ExcelJS.Workbook();
  await book.xlsx.load(xlsx.bytes as any);
  assert.ok(book.getWorksheet('B2B'));
  assert.equal(typeof book.getWorksheet('B2B')!.getCell('A2').value, 'string');
  const pdf = await exportGSTReport(snapshot, 'GSTR-3B', 'pdf');
  assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
  const parser = new PDFParse({ data: new Uint8Array(pdf.bytes) });
  try {
    const text = (await parser.getText()).text;
    assert.ok(text.includes('NOT A FILED RETURN'));
    assert.ok(text.includes(company));
  } finally {
    await parser.destroy();
  }
  await assert.rejects(() => exportGSTReport(snapshot, 'GSTR-1', 'json'));
});
test('invoice helper includes cess without changing old zero-cess totals', () => {
  const line = invoice().items[0];
  assert.equal(calculateGrandTotal([line]).grandTotal, 1180);
  assert.equal(
    calculateGrandTotal([{ ...line, cess: 20, total: 1200 }]).grandTotal,
    1200,
  );
});

// Integration tests use a new temporary SQLite database and an ephemeral port, never the user's records.
const directory = mkdtempSync(path.join(process.cwd(), 'test-results-gst-'));
process.env.INVOZIO_DATA_DIR = directory;
process.env.INVOZIO_STORAGE = 'sqlite';
process.env.NODE_ENV = 'test';
const { workspaceRouter, workspaceStorage } = await import('../api/workspace');
const app = express();
app.use('/api', workspaceRouter);
let server: any,
  base = '',
  cookieA = '',
  cookieB = '',
  orgId = '',
  uploadId = '',
  purchaseId = '',
  returnId = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  workspaceStorage.close();
});
async function call(url: string, method = 'GET', body?: any, cookie = cookieA) {
  const r = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const binary = !r.headers.get('content-type')?.includes('json');
  return {
    status: r.status,
    data: binary ? Buffer.from(await r.arrayBuffer()) : await r.json(),
    cookie: r.headers.get('set-cookie')?.split(';')[0] || '',
  };
}
const put = (table: string, row: any) =>
  call(`/data/${table}/${row.id}`, 'PUT', row);
const apiCandidate = {
  number: 'P-LOCAL-1',
  date: '2026-07-15',
  party: 'Local Supplier',
  gstin: supplier,
  pos: '29',
  taxable: 1000,
  taxes: heads(90, 90),
  total: 1180,
  rate: 18,
  hsn: '9983',
};
async function awaitUpload(id: string) {
  for (let i = 0; i < 100; i++) {
    const r = await call(`/gst/uploads/${id}`);
    if (!['Queued', 'Processing'].includes(r.data.status)) return r.data;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Upload worker did not complete in 20 seconds.');
}
test('GST routes require authentication and registration profiles stay tenant-scoped in SQLite', async () => {
  assert.equal(
    (await call('/gst/bootstrap', 'GET', undefined, '')).status,
    401,
  );
  const a = await call(
    '/auth/signup',
    'POST',
    {
      name: 'GST owner',
      businessName: 'GST business',
      email: 'gst-owner@example.test',
      password: 'test-password-123',
    },
    '',
  );
  cookieA = a.cookie;
  orgId = a.data.user.assignedOrgId;
  const b = await call(
    '/auth/signup',
    'POST',
    {
      name: 'Other owner',
      businessName: 'Other GST business',
      email: 'gst-other@example.test',
      password: 'test-password-123',
    },
    '',
  );
  cookieB = b.cookie;
  const profile = {
    name: 'GST business',
    gstin: company,
    scheme: 'qrmp',
    rule86B: 'exempt',
    rule86BReason: 'Reviewed statutory exception',
  };
  assert.equal(
    (await call('/gst/registrations/primary', 'PUT', profile)).status,
    200,
  );
  assert.equal(
    (
      await call(
        '/gst/registrations/primary',
        'PUT',
        { ...profile, name: 'Other business' },
        cookieB,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call('/gst/registrations/other', 'PUT', {
        ...profile,
        gstin: interstate,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call('/gst/registrations/bad', 'PUT', {
        ...profile,
        gstin: '29INVALID',
      })
    ).status,
    400,
  );
  assert.equal(
    (await call('/gst/bootstrap', 'GET', undefined, cookieB)).data.registrations
      .length,
    1,
  );
  assert.equal(
    (
      await call(
        '/gst/overview?registrationId=other',
        'GET',
        undefined,
        cookieB,
      )
    ).status,
    404,
  );
});
test('purchase upload runs a separate local parser, preserves private originals and detects file replays', async () => {
  const csv = `invoiceNumber,date,partyName,supplierGSTIN,taxable,CGST,SGST,IGST,total,gstRate,HSN,placeOfSupply\nP-LOCAL-1,2026-07-15,Local Supplier,${supplier},1000,90,90,0,1180,18,9983,29`;
  const payload = {
    registrationId: 'primary',
    purpose: 'purchase',
    name: 'purchase.csv',
    base64: Buffer.from(csv).toString('base64'),
  };
  const r = await call('/gst/uploads', 'POST', payload);
  assert.equal(r.status, 202);
  uploadId = r.data.id;
  assert.equal(r.data.storageName, undefined);
  const parsed = await awaitUpload(uploadId);
  assert.equal(parsed.status, 'Review', parsed.error);
  assert.equal(parsed.candidates[0].number, 'P-LOCAL-1');
  assert.equal(
    (await call('/gst/uploads', 'POST', payload)).data.duplicate,
    true,
  );
  assert.equal(
    (await call(`/gst/uploads/${uploadId}/original`)).data.toString(),
    csv,
  );
  assert.equal(
    (await call(`/gst/uploads/${uploadId}/original`, 'GET', undefined, cookieB))
      .status,
    404,
  );
  assert.equal(
    (await call('/gst/uploads', 'POST', { ...payload, name: 'fake.pdf' }))
      .status,
    400,
  );
  assert.equal(
    (await call('/gst/uploads', 'POST', { ...payload, name: 'bad.svg' }))
      .status,
    400,
  );
});
test('review is mandatory; totals and duplicates are validated; imported purchases reuse the existing draft workflow', async () => {
  assert.equal(
    (
      await call(`/gst/uploads/${uploadId}/commit`, 'POST', {
        candidates: [apiCandidate],
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await call(`/gst/uploads/${uploadId}/commit`, 'POST', {
        reviewed: true,
        candidates: [{ ...apiCandidate, total: 10 }],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(`/gst/uploads/${uploadId}/commit`, 'POST', {
        reviewed: true,
        candidates: [apiCandidate, apiCandidate],
      })
    ).status,
    409,
  );
  const r = await call(`/gst/uploads/${uploadId}/commit`, 'POST', {
    reviewed: true,
    candidates: [apiCandidate],
  });
  assert.equal(r.status, 201);
  purchaseId = r.data.invoiceIds[0];
  const workspace = (await call('/workspace')).data.data;
  const row = workspace.invoices.find((i: any) => i.id === purchaseId);
  assert.equal(row.type, 'purchase_order');
  assert.equal(row.workflow, 'draft');
  assert.equal(row.supplierInvoiceNo, 'P-LOCAL-1');
  assert.equal(
    (
      await call(`/gst/uploads/${uploadId}/commit`, 'POST', {
        reviewed: true,
        candidates: [apiCandidate],
      })
    ).data.alreadySaved,
    true,
  );
  assert.equal(
    (await call('/gst/overview?fy=2026-27&kind=quarter&quarter=2')).data.metrics
      .purchaseGST,
    0,
  );
  assert.equal(
    (
      await call(`/invoices/${purchaseId}/workflow`, 'POST', {
        action: 'submit',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(`/invoices/${purchaseId}/workflow`, 'POST', {
        action: 'approve',
      })
    ).status,
    200,
  );
  const r2 = (await call('/gst/overview?fy=2026-27&kind=quarter&quarter=2'))
    .data;
  assert.equal(r2.metrics.purchaseGST, 180);
  assert.equal(r2.metrics.eligibleITC, 0);
});
test('ITC metadata cannot bypass conditions or cross business boundaries', async () => {
  const meta = {
    registrationId: 'primary',
    itcStatus: 'eligible',
    checks,
    claimDate: '2026-07-15',
    placeOfSupply: '29',
    supplyType: 'regular',
  };
  assert.equal(
    (await call(`/gst/invoices/${purchaseId}/meta`, 'PUT', meta)).status,
    400,
  );
  assert.equal(
    (
      await call(`/gst/invoices/${purchaseId}/meta`, 'PUT', {
        ...meta,
        in2B: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        `/gst/invoices/${purchaseId}/meta`,
        'PUT',
        { ...meta, in2B: true },
        cookieB,
      )
    ).status,
    404,
  );
  assert.equal(
    (await call('/gst/overview?fy=2026-27&kind=quarter&quarter=2')).data.metrics
      .eligibleITC,
    180,
  );
});
test('GSTR-2B import keeps discrepancy history and never silently edits purchase amounts', async () => {
  const csv = `invoiceNumber,date,partyName,supplierGSTIN,taxable,CGST,SGST,IGST,total\nP-LOCAL-1,2026-07-15,Local Supplier,${supplier},990,89.1,89.1,0,1168.2`;
  const u = await call('/gst/uploads', 'POST', {
    registrationId: 'primary',
    purpose: '2b',
    name: 'statement.csv',
    base64: Buffer.from(csv).toString('base64'),
  });
  await awaitUpload(u.data.id);
  const r = await call('/gst/reconciliations', 'POST', {
    uploadId: u.data.id,
    registrationId: 'primary',
    statementPeriod: '2026-07',
    reviewed: true,
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.matches[0].status, 'Amount Mismatch');
  assert.equal(
    (await call('/gst/overview?fy=2026-27&kind=quarter&quarter=2')).data.metrics
      .eligibleITC,
    0,
  );
  assert.equal(
    (
      await call(`/gst/reconciliations/${r.data.id}/review`, 'POST', {
        matchId: r.data.matches[0].id,
        accepted: true,
        reason: 'Reviewed original and supplier correction evidence',
      })
    ).status,
    200,
  );
  assert.equal(
    (await call('/gst/overview?fy=2026-27&kind=quarter&quarter=2')).data.metrics
      .eligibleITC,
    180,
  );
  const workspace = (await call('/workspace')).data.data;
  assert.equal(
    workspace.invoices.find((i: any) => i.id === purchaseId).subtotal,
    1000,
  );
  assert.equal(
    (await call(`/gst/reconciliations/${r.data.id}`, 'GET', undefined, cookieB))
      .status,
    404,
  );
});
test('adjustments are append-only, require references and safely replay identical requests', async () => {
  const b = {
    registrationId: 'primary',
    kind: 'opening_credit',
    date: '2026-07-01',
    taxes: heads(10, 20),
    reason: 'Opening ledger reviewed',
    reference: 'OPEN-2026-Q2',
    requestKey: randomUUID(),
  };
  const r = await call('/gst/entries', 'POST', b);
  assert.equal(r.status, 201);
  assert.equal((await call('/gst/entries', 'POST', b)).data.id, r.data.id);
  assert.equal(
    (await call('/gst/entries', 'POST', { ...b, taxes: heads(100, 20) }))
      .status,
    409,
  );
  assert.equal(
    (await call('/gst/entries', 'POST', { ...b, requestKey: randomUUID() }))
      .status,
    409,
  );
  assert.equal(
    (
      await call(`/gst/entries/${r.data.id}/reverse`, 'POST', {
        reason: 'Correcting opening balance',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(`/gst/entries/${r.data.id}/reverse`, 'POST', {
        reason: 'Repeated reversal attempt',
      })
    ).status,
    409,
  );
});
test('external credit/debit notes link to existing purchases and cannot over-credit or create positive sales', async () => {
  const csv = `invoiceNumber,date,partyName,supplierGSTIN,taxable,CGST,SGST,IGST,total,gstRate,HSN,placeOfSupply,documentType\nPCN-LOCAL-1,2026-07-20,Local Supplier,${supplier},100,9,9,0,118,18,9983,29,credit_note`;
  const uploaded = await call('/gst/uploads', 'POST', {
    registrationId: 'primary',
    purpose: 'purchase',
    name: 'credit-note.csv',
    base64: Buffer.from(csv).toString('base64'),
  });
  const parsed = await awaitUpload(uploaded.data.id);
  const candidate = { ...parsed.candidates[0], invoiceId: purchaseId };
  assert.equal(candidate.kind, 'credit_note');
  const rejected = await call(
    `/gst/uploads/${uploaded.data.id}/commit`,
    'POST',
    {
      reviewed: true,
      candidates: [
        { ...candidate, taxable: 2000, taxes: heads(180, 180), total: 2360 },
      ],
    },
  );
  assert.equal(rejected.status, 400);
  const saved = await call(`/gst/uploads/${uploaded.data.id}/commit`, 'POST', {
    reviewed: true,
    candidates: [candidate],
  });
  assert.equal(saved.status, 201);
  assert.equal(saved.data.noteIds.length, 1);
  const current = (
    await call('/gst/overview?fy=2026-27&kind=quarter&quarter=2')
  ).data;
  assert.equal(current.metrics.purchaseGST, 162);
  assert.equal(current.metrics.outputGST, 0);
  assert.equal(
    current.documents.find((d: any) => d.number === 'PCN-LOCAL-1').kind,
    'credit_note',
  );
});
test('return approval detects source changes; exports never mark filed; official JSON is disabled', async () => {
  const sale = invoice('api-sale', { orgId: undefined, createdAt: undefined });
  assert.equal((await put('invoices', sale)).status, 200);
  const r = await call('/gst/returns', 'POST', {
    registrationId: 'primary',
    type: 'GSTR-1',
    period,
  });
  assert.equal(r.status, 201);
  returnId = r.data.id;
  assert.equal(
    (await call(`/gst/returns/${returnId}/export?format=json`)).status,
    409,
  );
  assert.equal(
    (await call(`/gst/returns/${returnId}/export?format=xlsx`)).status,
    200,
  );
  assert.equal((await call(`/gst/returns/${returnId}`)).data.status, 'Draft');
  assert.equal(
    (
      await call(`/gst/returns/${returnId}/transition`, 'POST', {
        status: 'Under Review',
        reason: 'Review all outward supplies',
      })
    ).status,
    200,
  );
  await put('invoices', {
    ...sale,
    invoiceDate: '2026-07-16',
  });
  assert.equal(
    (
      await call(`/gst/returns/${returnId}/transition`, 'POST', {
        status: 'Approved',
        reason: 'Attempt with changed source',
      })
    ).status,
    409,
  );
  assert.equal(
    (await call(`/gst/returns/${returnId}/refresh`, 'POST', {})).status,
    200,
  );
  assert.equal(
    (
      await call(`/gst/returns/${returnId}/transition`, 'POST', {
        status: 'Approved',
        reason: 'All amounts reviewed',
      })
    ).status,
    200,
  );
  assert.equal(
    (await call(`/gst/returns/${returnId}/export?format=pdf`)).status,
    200,
  );
  assert.equal(
    (await call(`/gst/returns/${returnId}`)).data.status,
    'Exported',
  );
  assert.equal(
    (
      await call(`/gst/returns/${returnId}/transition`, 'POST', {
        status: 'Filed',
        reason: 'Filing completed externally',
      })
    ).status,
    400,
  );
});
test('notes do not inherit the source invoice IFF furnishing reference', () => {
  const db = database([invoice()]);
  db.gst_invoice_meta.push({
    id: 'meta',
    orgId: 'org',
    invoiceId: 'sale',
    iffPeriod: '2026-07',
    iffReference: 'IFF-ACK-123',
  });
  db.credit_notes.push({
    id: 'separate-note',
    orgId: 'org',
    invoiceId: 'sale',
    number: 'CN-IFF',
    date: '2026-08-01',
    items: invoice().items,
    subtotal: 1000,
    cgstTotal: 90,
    sgstTotal: 90,
    igstTotal: 0,
    total: 1180,
  });
  const report = calculate(db);
  assert.equal(report.sections.IFF_ALREADY_FURNISHED.length, 1);
  assert.equal(report.sections.CDNR.length, 1);
});
test('debit notes require their own ITC review; credit notes reverse verified purchase credit without granting ITC', () => {
  const db = database([invoice('purchase', { type: 'purchase_order' })]);
  db.gst_invoice_meta.push({
    orgId: 'org',
    invoiceId: 'purchase',
    itcStatus: 'eligible',
    checks,
    in2B: true,
  });
  const note = {
    orgId: 'org',
    registrationId: 'primary',
    invoiceId: 'purchase',
    date: '2026-08-01',
    items: [
      { ...invoice().items[0], amount: 100, cgst: 9, sgst: 9, total: 118 },
    ],
    subtotal: 100,
    cgstTotal: 9,
    sgstTotal: 9,
    igstTotal: 0,
    total: 118,
  };
  db.gst_entries.push(
    { ...note, id: 'credit-itc', kind: 'credit_note', number: 'C-1' },
    { ...note, id: 'debit-itc', kind: 'debit_note', number: 'D-1' },
  );
  const report = calculate(db);
  assert.equal(report.metrics.eligibleITC, 162);
  assert.equal(report.metrics.pendingITC, 18);
  assert.equal(
    report.itcDetails.find((d) => d.documentId === 'entry:debit-itc')?.state,
    'Pending verification',
  );
  assert.equal(
    report.itcDetails.find((d) => d.documentId === 'entry:credit-itc')?.state,
    'Credit-note reversal of verified ITC',
  );
});
test('duplicate outward numbers are excluded even when the customer GSTIN differs', () => {
  const db = database([
    invoice('first', { invoiceNo: 'S-1' }),
    invoice('second', {
      invoiceNo: 'S-1',
      customerDetails: { customerName: 'Different party', gstin: interstate },
      createdAt: '2026-07-16',
    }),
  ]);
  assert.equal(calculate(db).metrics.outputGST, 180);
  const distinct=database([invoice('punctuated',{invoiceNo:'A-1'}),invoice('unpunctuated',{invoiceNo:'A1'})]);
  assert.equal(calculate(distinct).metrics.outputGST,360,'Legal invoice series punctuation must not collapse distinct documents.');
});
test('manual filing requires ARN confirmation and protects source documents and audit snapshots', async () => {
  const b = {
    status: 'Filed',
    reason: 'Actually filed externally and ARN verified',
    filingDate: '2026-10-01',
    arn: 'AA2909261234567',
    confirmed: true,
  };
  assert.equal(
    (await call(`/gst/returns/${returnId}/transition`, 'POST', b)).status,
    200,
  );
  assert.equal(
    (await call('/data/invoices/api-sale', 'PUT', { subtotal: 900 })).status,
    409,
  );
  assert.equal((await call('/data/invoices/api-sale', 'DELETE')).status, 409);
  assert.equal(
    (
      await call(`/gst/invoices/${purchaseId}/meta`, 'PUT', {
        registrationId: 'primary',
        itcStatus: 'ineligible',
      })
    ).status,
    409,
  );
  assert.equal(
    (await call(`/gst/returns/${returnId}/refresh`, 'POST', {})).status,
    409,
  );
  assert.equal(
    (await call(`/gst/returns/${returnId}`, 'GET', undefined, cookieB)).status,
    404,
  );
  assert.equal(
    (await call(`/gst/returns/${returnId}/export?format=csv`)).status,
    200,
  );
  assert.equal((await call(`/gst/returns/${returnId}`)).data.status, 'Filed');
  const amendment = await call(`/gst/returns/${returnId}/transition`, 'POST', {
    status: 'Amended',
    reason: 'Prepare a reviewed amendment revision',
  });
  assert.equal(amendment.status, 200);
  const b2 = (await call('/gst/bootstrap')).data;
  assert.ok(
    b2.returns.some(
      (r: any) => r.amendsReturnId === returnId && r.status === 'Draft',
    ),
  );
});
test('local PDF text worker and real image OCR return editable suggestions without provider accounts', async () => {
  const pdf = new PDFDocument({ size: 'A4' }),
    chunks: Buffer[] = [];
  const bytes = new Promise<Buffer>((resolve) => {
    pdf.on('data', (c) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
  });
  pdf
    .font('Helvetica')
    .fontSize(18)
    .text(
      `Test Supplier\nTax Invoice\nInvoice No: OCR-123\nInvoice Date: 15/07/2026\nGSTIN: ${supplier}\nTaxable Value: 1000.00\nCGST: 90.00\nSGST: 90.00\nGrand Total: 1180.00\nHSN: 9983`,
    );
  pdf.end();
  const file = path.join(directory, 'worker-text.pdf');
  writeFileSync(file, await bytes);
  const run = (file: string, ext: string) =>
    new Promise<any>((resolve, reject) => {
      const child = fork(path.resolve('api/gst/worker.ts'), [], {
        execArgv: ['--import', 'tsx'],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('Worker exceeded 45 seconds'));
      }, 45000);
      child.once('message', (v: any) => {
        clearTimeout(timer);
        child.kill();
        resolve(v);
      });
      child.once('error', reject);
      child.send({
        path: file,
        ext,
        purpose: 'purchase',
        companyGSTIN: company,
      });
    });
  const parsed = await run(file, '.pdf');
  assert.equal(parsed.ok, true, parsed.error);
  assert.equal(parsed.candidates[0].number, 'OCR-123');
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(1400, 900),
    context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, 1400, 900);
  context.fillStyle = 'black';
  context.font = '32px Arial';
  [
    'Test Supplier',
    'Tax Invoice',
    'Invoice No: OCR-123',
    'Invoice Date: 15/07/2026',
    `GSTIN: ${supplier}`,
    'Taxable Value: 1000.00',
    'CGST: 90.00',
    'SGST: 90.00',
    'Grand Total: 1180.00',
    'HSN: 9983',
  ].forEach((line, i) => context.fillText(line, 50, 70 + i * 65));
  const image = path.join(directory, 'ocr-review.png');
  writeFileSync(image, canvas.toBuffer('image/png'));
  const ocr = await run(image, '.png');
  assert.equal(ocr.ok, true, ocr.error);
  assert.ok(ocr.method.includes('Local OCR'));
  assert.ok(ocr.text.includes('1180'));
  assert.ok(ocr.candidates[0].warnings.length);
});
