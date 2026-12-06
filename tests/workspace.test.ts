import { csvCell } from '../shared/csv.ts';
import { invoiceCopyLabels, invoiceCopyPreference, renderInvoiceCopy } from '../src/utils/invoiceCopies.ts';
import { invoiceTemplates, effectivePrintFormat } from '../shared/invoiceTemplates.ts';
import { renderInvoiceDocument } from '../src/utils/invoiceDocument.ts';
import { invoiceAmountInWords } from '../src/utils/invoiceFormatting.ts';
import { referenceInvoice, referenceSettings } from './fixtures/referenceInvoice.ts';
import { billingLine, customerLedger } from '../shared/commerce.ts';
import { prepareStatementRows, suggestStatementMapping } from '../src/utils/bankStatement.ts';
import { businessImportFields, prepareBusinessImport } from '../src/utils/businessImport.ts';
import { seedHistoricalReceipts } from '../api/paymentRecords.ts';
import { planQuote, formatPlanPrice } from '../shared/pricing.ts';
import { WorkspaceStorage } from '../api/storage.ts';
import { renderCompactInvoice, printDimensions } from '../src/utils/compactInvoice.ts';
import { reconcileTaxRegisters, readTaxRegister, tallyVoucherXML, shopifyProductRows } from '../src/utils/integrationExports.ts';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { parseCSV, outstanding, postedSale, collectedAmount } from '../src/utils/billing.ts';

// The suite owns its own temporary database and ephemeral server. It never opens the user's database.
process.env.INVOZIO_DATA_DIR = mkdtempSync(path.join(process.cwd(), 'test-results-'));
process.env.NODE_ENV = 'test';
process.env.INVOZIO_STORAGE = 'json';
for (const key of ['RESEND_API_KEY', 'EMAIL_FROM', 'APP_URL', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) delete process.env[key];
const { workspaceRouter, runWorkspaceJobs } = await import('../api/workspace.ts');
for (const key of ['RESEND_API_KEY', 'EMAIL_FROM', 'APP_URL', 'RAZORPAY_ORG_ID', 'RAZORPAY_ACCOUNTS_JSON', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) delete process.env[key];
const app = express(); app.use('/api', workspaceRouter);
let server: any, base: string, a: any, b: any, invoice: any, cookieA = '', cookieB = '';
const originalFetch = globalThis.fetch;
let emailCount = 0;
globalThis.fetch = (async (input: any, init: any) => {
  if (String(input) === 'https://api.resend.com/emails') { emailCount++; return new Response(JSON.stringify({ id: 'email-test' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  if (String(input) === 'https://api.razorpay.com/v1/payment_links') return new Response(JSON.stringify({ id: 'plink-test', short_url: 'https://rzp.io/test-link' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return originalFetch(input, init);
}) as any;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(async () => { globalThis.fetch = originalFetch; await new Promise<void>((resolve, reject) => server.close((error: any) => error ? reject(error) : resolve())); });
async function request(url: string, method = 'GET', body?: any, cookie = '', headers: any = {}) { const response = await fetch(`${base}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] || '' }; }
const put = (table: string, row: any, cookie = cookieA) => request(`/data/${table}/${row.id}`, 'PUT', row, cookie);

test('invoice copies preserve the exact document across the template library', () => {
  for (const theme of invoiceTemplates) {
    const settings = { ...referenceSettings, invoiceTemplate: theme.id };
    const original = renderInvoiceCopy(referenceInvoice, settings, 'original');
    const duplicate = renderInvoiceCopy(referenceInvoice, settings, 'duplicate');
    assert.ok(original.includes(invoiceCopyLabels.original), theme.id);
    assert.ok(duplicate.includes(invoiceCopyLabels.duplicate), theme.id);
    assert.equal(original.replace(invoiceCopyLabels.original, invoiceCopyLabels.duplicate), duplicate, theme.id);
  }
  assert.equal(invoiceCopyPreference(undefined), 'original');
  assert.equal(invoiceCopyPreference('both'), 'both');
});

test('reports exclude drafts and cancelled sales and preserve partial receipts and credits', () => {
  const example = { ...referenceInvoice, type: 'invoice' as const, status: 'Partially Paid' as const, grandTotal: 100, amountPaid: 45, creditAmount: 20, refundedAmount: 5 };
  assert.equal(postedSale({ ...example, workflow: 'draft' }), false);
  assert.equal(postedSale({ ...example, status: 'Cancelled' }), false);
  assert.equal(postedSale({ ...example, workflow: 'approved' }), true);
  assert.equal(collectedAmount(example), 40);
  assert.equal(outstanding(example), 40);
});

test('CSV exports quote embedded delimiters and neutralize spreadsheet formulas', () => {
  assert.equal(parseCSV([csvCell('  =1+1'), csvCell('A,"B"'), csvCell(-42)].join(','))[0][0], "'  =1+1");
  assert.equal(csvCell(-42), '"-42"');
  assert.equal(csvCell('A,"B"'), '"A,""B"""');
});

test('CSV handles quoted commas, multiline fields, BOM, escaped quotes, and malformed input', () => { assert.deepEqual(parseCSV('\uFEFFname,notes\r\n"Acme, Inc","line 1\nline ""2"""'), [['name', 'notes'], ['Acme, Inc', 'line 1\nline "2"']]); assert.throws(() => parseCSV('name\n"broken')); });
test('balance respects partial, paid and cancelled invoices', () => { assert.equal(outstanding({ grandTotal: 100, amountPaid: 35, status: 'Partially Paid' } as any), 65); assert.equal(outstanding({ grandTotal: 100, status: 'Paid' } as any), 0); assert.equal(outstanding({ grandTotal: 100, status: 'Cancelled' } as any), 0); });
test('preview pricing shows the actual billing total and exact yearly savings', () => {
  const starter = planQuote('starter', 'annual'), business = planQuote('business', 'annual');
  assert.equal(planQuote('starter', 'monthly').billingTotal, 249);
  assert.equal(planQuote('business', 'monthly').billingTotal, 499);
  assert.equal(starter.monthlyEquivalent, 199); assert.equal(starter.billingTotal, 2388); assert.equal(starter.annualSaving, 600);
  assert.equal(business.monthlyEquivalent, 399); assert.equal(business.billingTotal, 4788); assert.equal(business.annualSaving, 1200);
  assert.equal(starter.billingTotal + starter.annualSaving, starter.monthly * 12);
  assert.equal(business.billingTotal + business.annualSaving, business.monthly * 12);
  assert.equal(formatPlanPrice(business.billingTotal), '₹4,788');
  assert.throws(() => planQuote('invalid' as any, 'annual'));
  assert.throws(() => planQuote('starter', 'invalid' as any));
});

test('anonymous requests cannot retrieve workspace records', async () => { assert.equal((await request('/workspace')).status, 401); });
test('signup creates a server session and distinct workspace', async () => {
  const first = await request('/auth/signup', 'POST', { name: 'Owner A', businessName: 'Workspace A', email: 'owner-a@example.test', password: 'test-password-123' }); assert.equal(first.status, 201); cookieA = first.cookie; a = first.data.user; assert.ok(cookieA.startsWith('invozio_session=')); assert.ok(!JSON.stringify(first.data).includes('password'));
  const second = await request('/auth/signup', 'POST', { name: 'Owner B', businessName: 'Workspace B', email: 'owner-b@example.test', password: 'another-password-123' }); cookieB = second.cookie; b = second.data.user; assert.notEqual(a.assignedOrgId, b.assignedOrgId);
  const disk = JSON.parse(readFileSync(path.join(process.env.INVOZIO_DATA_DIR!, 'workspace.json'), 'utf8')); assert.ok(disk.users[0].passwordHash); assert.ok(!readFileSync(path.join(process.env.INVOZIO_DATA_DIR!, 'workspace.json'), 'utf8').includes('test-password-123'));
});
test('cross-origin changes and password failures are rejected', async () => { assert.equal((await request('/auth/login', 'POST', { email: a.email, password: 'wrong' })).status, 401); assert.equal((await request('/auth/logout', 'POST', {}, cookieA, { Origin: 'https://attacker.example' })).status, 403); });
test('workspace records are isolated and role escalation fields ignored', async () => {
  assert.equal((await put('customers', { id: 'customer-a', customerName: 'Private customer', email: 'client@example.test', address: 'Test address', phone: '9000000000' })).status, 200);
  const dataB = await request('/workspace', 'GET', undefined, cookieB); assert.equal(dataB.data.data.customers.length, 0);
  assert.equal((await put('customers', { id: 'customer-a', customerName: 'Stolen' }, cookieB)).status, 403);
  assert.equal((await put('organisations', { id: a.assignedOrgId, plan: 'enterprise', approvalRequired: true })).status, 200);
  assert.equal((await put('organisations', { id: a.assignedOrgId, invoiceCopies: 'both' })).status, 200);
  assert.equal((await put('organisations', { id: a.assignedOrgId, invoiceCopies: 'invalid' })).status, 400);
  const dataA = await request('/workspace', 'GET', undefined, cookieA); assert.equal(dataA.data.data.organisations[0].invoiceCopies, 'both'); assert.equal(dataA.data.data.organisations[0].plan, 'advanced'); assert.equal(dataA.data.data.users[0].passwordHash, undefined);
});
test('invoice validation rejects invalid totals; approval cannot be bypassed in upsert', async () => {
  invoice = { id: 'invoice-a', invoiceNo: 'INV/2026-27/001', invoiceDate: '2026-01-31', dueDate: '2026-02-14', customerId: 'customer-a', customerDetails: { customerName: 'Private customer', email: 'client@example.test', address: 'Test', phone: '9000000000' }, items: [{ id: 'line-a', productName: 'Consultation', quantity: 1, rate: 10000, gstRate: 18, amount: 10000, cgst: 900, sgst: 900, igst: 0, total: 11800 }], subtotal: 10000, cgstTotal: 900, sgstTotal: 900, igstTotal: 0, roundOff: 0, grandTotal: 11800, amountPaid: 0, status: 'Pending', type: 'invoice' };
  assert.equal((await put('invoices', { ...invoice, grandTotal: 11799.99 })).status, 400);
  assert.equal((await put('invoices', { ...invoice, amountPaid: 'invalid' })).status, 400);
  assert.equal((await put('invoices', { ...invoice, grandTotal: 10 })).status, 400); const result = await put('invoices', { ...invoice, workflow: 'approved' }); assert.equal(result.status, 200); assert.equal(result.data.workflow, 'draft');
  assert.equal((await request('/invoices/invoice-a/portal-link', 'POST', {}, cookieA)).status, 409);
  assert.equal((await request('/invoices/invoice-a/portal-link', 'POST', {}, cookieB)).status, 404);
});
test('approval workflow enforces transitions and records real events', async () => { assert.equal((await request('/invoices/invoice-a/workflow', 'POST', { action: 'approve' }, cookieA)).status, 400); assert.equal((await request('/invoices/invoice-a/workflow', 'POST', { action: 'submit' }, cookieA)).data.workflow, 'review'); assert.equal((await request('/invoices/invoice-a/workflow', 'POST', { action: 'approve' }, cookieA)).data.workflow, 'approved'); });
test('secure portal tokens show only the specific document and reject email lookup', async () => { const result = await request('/invoices/invoice-a/portal-link', 'POST', {}, cookieA); assert.equal(result.status, 200); const token = result.data.path.split('=')[1]; const portal = await request(`/portal/${token}`); assert.equal(portal.status, 200); assert.equal(portal.data.invoice.id, invoice.id); assert.equal(portal.data.users, undefined); assert.equal((await request('/portal/client@example.test')).status, 401); });
test('partial payments persist exact balances and reject overpayments', async () => { const result = await put('invoices', { ...invoice, status: 'Partially Paid', amountPaid: 3000 }); assert.equal(result.status, 200); assert.equal(outstanding(result.data), 8800); assert.equal((await put('invoices', { ...invoice, amountPaid: 12000 })).status, 400); });
test('viewer cannot mutate and staff cannot access another author’s invoice', async () => {
  await put('users', { id: 'viewer-a', name: 'Viewer', email: 'viewer@example.test', role: 'viewer', isActive: true, password: 'viewer-password-123' });
  const viewer = await request('/auth/login', 'POST', { email: 'viewer@example.test', password: 'viewer-password-123' }); assert.equal((await put('customers', { id: 'viewer-change', customerName: 'Nope' }, viewer.cookie)).status, 403);
  await put('users', { id: 'staff-a', name: 'Owner A', email: 'staff@example.test', role: 'staff', isActive: true, password: 'staff-password-123' });
  const staff = await request('/auth/login', 'POST', { email: 'staff@example.test', password: 'staff-password-123' }); assert.equal((await request('/invoices/invoice-a/portal-link', 'POST', {}, staff.cookie)).status, 404); const state = await request('/workspace', 'GET', undefined, staff.cookie); assert.equal(state.data.data.invoices.length, 0); assert.equal(state.data.data.events.length, 0);
  assert.equal((await put('invoices', { id: invoice.id, notes: 'wrong author' }, staff.cookie)).status, 403);
  assert.equal((await put('users', { id: 'staff-a', isActive: false })).status, 200);
  assert.equal((await put('users', { id: 'staff-a', isActive: true })).status, 200);
  assert.equal((await request('/workspace', 'GET', undefined, staff.cookie)).status, 401);
  assert.equal((await put('constructor', { id: 'invalid' })).status, 403);
});
test('estimate conversion is repeat-safe, honors approvals and rejects invalid recurrence dates', async () => {
  const estimate = { ...invoice, type: 'proforma', id: 'audit-quote', invoiceNo: 'EST-AUDIT' };
  assert.equal((await put('invoices', estimate)).status, 200);
  const convert = () => request('/invoices/audit-quote/convert', 'POST', {}, cookieA);
  const first = await convert();
  assert.equal(first.status, 200);
  assert.equal(first.data.workflow, 'draft');
  assert.equal((await convert()).data.id, first.data.id);
  assert.equal((await request('/recurring', 'POST', { invoiceId: invoice.id, intervalMonths: 1, nextDate: '2026-02-31' }, cookieA)).status, 400);
});

test('recurring generation is idempotent and preserves month-end billing', async () => { const schedule = await request('/recurring', 'POST', { invoiceId: invoice.id, intervalMonths: 1, nextDate: '2026-01-31', requireApproval: true }, cookieA); assert.equal(schedule.status, 201); await runWorkspaceJobs(); const state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; const generated = state.invoices.filter((i: any) => i.recurringSourceId === schedule.data.id); assert.ok(generated.some((i: any) => i.invoiceDate === '2026-02-28')); assert.ok(generated.some((i: any) => i.invoiceDate === '2026-03-31')); assert.ok(generated.every((i: any) => i.workflow === 'draft' && i.amountPaid === 0)); await runWorkspaceJobs(); const next = (await request('/workspace', 'GET', undefined, cookieA)).data.data; assert.equal(next.invoices.filter((i: any) => i.recurringSourceId === schedule.data.id).length, generated.length); });
test('unconfigured services do not pretend to send messages or collect payments', async () => { assert.equal((await request('/invoices/invoice-a/send', 'POST', {}, cookieA)).status, 503); assert.equal((await request('/invoices/invoice-a/payment-link', 'POST', {}, cookieA)).status, 503); });
test('configured email records provider acceptance and schedules skip already reminded invoices', async () => {
  process.env.RESEND_API_KEY = 'test-only'; process.env.EMAIL_FROM = 'test@example.test'; process.env.APP_URL = 'http://127.0.0.1:3000';
  const send = await request('/invoices/invoice-a/send', 'POST', {}, cookieA); assert.equal(send.status, 200); assert.equal(send.data.status, 'accepted');
  await put('organisations', { id: a.assignedOrgId, reminders: { enabled: true, days: [1, 3, 7], subject: 'Reminder {invoice}', body: '{customer} {balance} {link}' } }); await runWorkspaceJobs(); const sent = emailCount; await runWorkspaceJobs(); assert.equal(emailCount, sent); assert.ok(sent >= 2);
});
test('payment webhook verifies signatures, confirms balances, and ignores replay', async () => {
  process.env.RAZORPAY_ORG_ID = a.assignedOrgId; process.env.RAZORPAY_KEY_ID = 'test-only'; process.env.RAZORPAY_KEY_SECRET = 'test-only'; process.env.RAZORPAY_WEBHOOK_SECRET = 'test-webhook-secret';
  const link = await request('/invoices/invoice-a/payment-link', 'POST', {}, cookieA); assert.equal(link.status, 200);
  const payload = { event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'plink-test', status: 'paid', amount_paid: 880000, currency: 'INR' } }, payment: { entity: { id: 'pay-test' } } } };
  assert.equal((await request('/webhooks/razorpay', 'POST', payload, '', { 'x-razorpay-signature': 'bad' })).status, 401);
  const signature = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(JSON.stringify(payload)).digest('hex'); const headers = { 'x-razorpay-signature': signature, 'x-razorpay-event-id': 'event-test' };
  assert.equal((await request('/webhooks/razorpay', 'POST', payload, '', headers)).status, 200); await request('/webhooks/razorpay', 'POST', payload, '', headers);
  const state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; const paid = state.invoices.find((i: any) => i.id === invoice.id); assert.equal(paid.status, 'Paid'); assert.equal(paid.amountPaid, 11800); assert.equal(state.events.filter((e: any) => e.invoiceId === invoice.id && e.type === 'paid').length, 1);
});
test('logout revokes the session on the server', async () => { await request('/auth/logout', 'POST', {}, cookieB); assert.equal((await request('/workspace', 'GET', undefined, cookieB)).status, 401); });

test('invoice HTML escapes customer content and never substitutes someone else’s bank or UPI details', () => {
  const html = renderInvoiceDocument({ ...invoice, customerDetails: { ...invoice.customerDetails, customerName: '<img src=x onerror=alert(1)>' }, notes: '<script>alert(1)</script>' }, { businessName: 'Example <business>', brandColor: 'bad\"style', invoiceTemplate: 'minimal' } as any);
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('9611818296'));
  assert.ok(!html.includes('bad\"style'));
});

test('uploaded format uses pretax unit rates and split GST with the invoice’s actual totals', () => {
  const html = renderInvoiceDocument(referenceInvoice, referenceSettings);
  assert.ok(html.includes('₹500.00</td>')); // Stored rate is inclusive; the printed rate is pretax.
  assert.ok(html.includes('<th>CGST</th><th>SGST</th>'));
  assert.ok(!html.includes('<th>IGST</th>'));
  assert.ok(html.includes('₹78,750.00'));
  assert.ok(html.includes('Seventy Eight Thousand Seven Hundred Fifty Rupees Only'));
  assert.ok(html.includes(referenceSettings.accountNumber));
});

test('interstate invoices print IGST rather than misleading CGST and SGST columns', () => {
  const interstate = { ...referenceInvoice, placeOfSupply: 'Maharashtra (27)', cgstTotal: 0, sgstTotal: 0, igstTotal: 3750, items: referenceInvoice.items.map(item => ({ ...item, cgst: 0, sgst: 0, igst: 3750 })) };
  const html = renderInvoiceDocument(interstate, referenceSettings);
  assert.ok(html.includes('<th>IGST</th>'));
  assert.ok(!html.includes('<th>CGST</th>'));
  assert.ok(html.includes('₹3,750.00'));
});

test('reference invoice protects customer input and respects hidden payment, notes and signature blocks', () => {
  const html = renderInvoiceDocument({ ...referenceInvoice, notes: '<script>bad()</script>', customerDetails: { ...referenceInvoice.customerDetails, customerName: '<img src=x onerror=bad()>' } }, { ...referenceSettings, signatureUrl: 'javascript:bad()' }, { showBankDetails: false, showNotes: false, showSignature: false, showFooter: false, showCoverTheme: false, showUpiQr: false });
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes(referenceSettings.accountNumber));
  assert.ok(!html.includes('javascript:'));
  assert.ok(!html.includes('AUTHORISED SIGNATORY'));
  assert.ok(!html.includes('Thank you for choosing'));
});

test('business invoice themes preserve GST, net rates, HSN grouping and safe payment details', () => {
  for (const invoiceTemplate of ['advanced-gst', 'luxury'] as const) {
    const settings = { ...referenceSettings, invoiceTemplate, upiId: 'billing@example', brandColor: '#245fa6' };
    const html = renderInvoiceDocument({ ...referenceInvoice, amountPaid: 10000, items: [...referenceInvoice.items, { ...referenceInvoice.items[0], id: 'second' }] }, settings);
    assert.ok(html.includes('Rate<br>excl. GST'));
    assert.ok(html.includes('>500.00</td>'));
    assert.ok(html.includes('HSN / SAC tax summary'));
    assert.ok(html.includes('₹1,50,000.00')); // Same HSN and rate are grouped.
    assert.ok(html.includes('₹68,750.00')); // Amount due comes from invoice totals, not item count.
    assert.ok(html.includes('<svg'));
    assert.ok(html.includes('Balance due'));
    assert.ok(!renderInvoiceDocument({ ...referenceInvoice, status: 'Paid' }, settings).includes('Scan to pay the outstanding amount'));
    const interstate = { ...referenceInvoice, cgstTotal: 0, sgstTotal: 0, igstTotal: 3750, items: referenceInvoice.items.map(i => ({ ...i, cgst: 0, sgst: 0, igst: 3750 })) };
    const interstateHTML = renderInvoiceDocument(interstate, settings);
    assert.ok(interstateHTML.includes('>IGST</th>'));
    assert.ok(!interstateHTML.includes('>CGST</th>'));
    const hidden = renderInvoiceDocument({ ...referenceInvoice, notes: '<script>unsafe</script>', customerDetails: { ...referenceInvoice.customerDetails, customerName: '<img src=x onerror=unsafe()>' } }, settings, { showBankDetails: false, showNotes: false, showSignature: false, showFooter: false, showCoverTheme: false, showUpiQr: false });
    assert.ok(hidden.includes('&lt;img'));
    assert.ok(!hidden.includes('<script>'));
    assert.ok(!hidden.includes(referenceSettings.accountNumber));
    assert.ok(!hidden.includes('<svg'));
    assert.ok(!hidden.includes('Authorised signatory'));
    assert.ok(renderInvoiceDocument(referenceInvoice, { ...settings, printFormat: 'a5' }).includes('@page{size:A5;'));
    assert.ok(renderInvoiceDocument(referenceInvoice, { ...settings, printFormat: 'thermal58' }).includes('compact-document'));
  }
});

test('amount wording preserves paise and Indian lakh/crore grouping', () => {
  assert.equal(invoiceAmountInWords(0), 'Zero Rupees Only');
  assert.equal(invoiceAmountInWords(12345678.25), 'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees and Twenty Five Paise Only');
  assert.equal(invoiceAmountInWords(99.999), 'One Hundred Rupees Only');
});

test('every registered theme preserves financial data, safe content and the correct export paper', () => {
  assert.equal(new Set(invoiceTemplates.map(t => t.id)).size, invoiceTemplates.length);
  const sample = { ...referenceInvoice, notes: '<script>unsafe()</script>', customerDetails: { ...referenceInvoice.customerDetails, customerName: 'A & B <Company>' } };
  for (const theme of invoiceTemplates) {
    const settings = { ...referenceSettings, invoiceTemplate: theme.id, printFormat: 'a4' as const, invoiceThemeColor: '#246082' };
    const html = renderInvoiceDocument(sample, settings);
    assert.ok(html.includes('A &amp; B &lt;Company&gt;'), theme.id);
    assert.ok(html.includes('78,750.00'), theme.id);
    assert.ok(!html.includes('<script>unsafe()'), theme.id);
    assert.equal(printDimensions(settings).pdf, theme.paper, theme.id);
    if (theme.family !== 'legacy' && theme.family !== 'uploaded') {
      assert.ok(html.includes(`family-${theme.family}`), theme.id);
      assert.ok(html.includes('HSN / SAC tax summary'), theme.id);
      assert.ok(html.includes(`@page{size:${theme.paper.toUpperCase()};`), theme.id);
      const interstate = { ...sample, cgstTotal: 0, sgstTotal: 0, igstTotal: 3750, items: sample.items.map(i => ({ ...i, cgst: 0, sgst: 0, igst: 3750 })) };
      const interstateHTML = renderInvoiceDocument(interstate, settings);
      assert.ok(interstateHTML.includes('>IGST</th>'), theme.id);
      assert.ok(!interstateHTML.includes('>CGST</th>'), theme.id);
      const plain = renderInvoiceDocument(sample, { ...settings, invoicePrintConfig: { showNotes: false, showBankDetails: false, showCoverTheme: false, showSignature: false } });
      assert.ok(!plain.includes(referenceSettings.accountNumber), theme.id);
      assert.ok(!plain.includes('&lt;script&gt;unsafe()'), theme.id);
      assert.ok(!plain.includes('<div class="bb-festive-ribbon">'), theme.id);
      assert.ok(!plain.includes('Authorised signatory'), theme.id);
    }
    assert.equal(effectivePrintFormat({ ...settings, printFormat: 'thermal58' }), 'thermal58', theme.id);
  }
  const a = renderInvoiceDocument(referenceInvoice, { ...referenceSettings, invoiceTemplate: 'gst-tally' });
  const b = renderInvoiceDocument(referenceInvoice, { ...referenceSettings, invoiceTemplate: 'billbook' });
  assert.notEqual(a, b);
});

test('invoice theme defaults validate, persist per workspace, and reach the secure client renderer', async () => {
  const login = await request('/auth/login', 'POST', { email: a.email, password: 'test-password-123' });
  assert.equal(login.status, 200);
  const cookie = login.cookie;
  for (const theme of invoiceTemplates) {
    const saved = await put('organisations', { id: a.assignedOrgId, invoiceTemplate: theme.id, printFormat: 'a4', invoiceThemeColor: '#246082', invoicePrintConfig: { showNotes: false, showUpiQr: false } }, cookie);
    assert.equal(saved.status, 200, theme.id);
    const snapshot = await request('/workspace', 'GET', undefined, cookie);
    assert.equal(snapshot.data.data.organisations[0].invoiceTemplate, theme.id);
    assert.equal(snapshot.data.data.organisations[0].printFormat, theme.paper);
    assert.equal(snapshot.data.data.organisations[0].invoicePrintConfig.showNotes, false);
  }
  assert.equal((await put('organisations', { id: a.assignedOrgId, invoiceTemplate: 'unknown-template' }, cookie)).status, 400);
  assert.equal((await put('organisations', { id: a.assignedOrgId, invoiceThemeColor: 'red; background:url(unsafe)' }, cookie)).status, 400);
  assert.equal((await put('organisations', { id: a.assignedOrgId, invoicePrintConfig: { showNotes: 'false' } }, cookie)).status, 400);
  await put('organisations', { id: a.assignedOrgId, invoiceTemplate: 'billbook-a5', invoicePrintConfig: { showNotes: false } }, cookie);
  const link = await request('/invoices/invoice-a/portal-link', 'POST', {}, cookie);
  assert.equal(link.status, 200);
  const portal = await request(`/portal/${link.data.path.split('=')[1]}`);
  assert.equal(portal.data.settings.invoiceTemplate, 'billbook-a5');
  assert.equal(portal.data.settings.printFormat, 'a5');
  assert.equal(portal.data.settings.invoiceThemeColor, '#246082');
  assert.equal(portal.data.settings.invoicePrintConfig.showNotes, false);
  await put('organisations', { id: a.assignedOrgId, invoiceTemplate: 'modern', printFormat: 'a4', invoicePrintConfig: {} }, cookie);
});

test('secure client PDF receives only its own business payment and signature details', async () => {
  await put('organisations', { id: a.assignedOrgId, accountName: 'Workspace A', accountNumber: '000011112222', bankName: 'Test Bank', ifsc: 'TEST0001234', signatureUrl: 'data:image/png;base64,AA==' });
  const link = await request('/invoices/invoice-a/portal-link', 'POST', {}, cookieA);
  const portal = await request(`/portal/${link.data.path.split('=')[1]}`);
  assert.equal(portal.data.settings.accountNumber, '000011112222');
  assert.equal(portal.data.settings.signatureUrl, 'data:image/png;base64,AA==');
  assert.equal(portal.data.settings.reminders, undefined);
  assert.equal(portal.data.settings.passwordHash, undefined);
});

let stockInvoice: any, stockProduct: any;
const availableStock = async () => (await request('/workspace', 'GET', undefined, cookieA)).data.data.inventory.find((r: any) => r.productId === 'stock-product').quantity;
test('inventory reflects posted sales once, edits by difference, and releases cancelled sales', async () => {
  await put('organisations', { id: a.assignedOrgId, approvalRequired: false });
  stockProduct = { id: 'stock-product', productName: 'Tracked product', hsnSac: '4820', gstRate: 18, defaultRate: 118, wholesaleRate: 106.2, unitCost: 50, trackStock: true, openingStock: 10, reorderLevel: 3, sku: 'STOCK-001' };
  assert.equal((await put('products', stockProduct)).status, 200); assert.equal(await availableStock(), 10);
  stockInvoice = { ...invoice, id: 'stock-invoice', invoiceNo: 'INV/STOCK/001', invoiceDate: '2026-10-23', dueDate: '2026-11-23', amountPaid: 0, status: 'Pending', items: [billingLine(stockProduct, 4, 118)], subtotal: 400, cgstTotal: 36, sgstTotal: 36, igstTotal: 0, grandTotal: 472, roundOff: 0 };
  assert.equal((await put('invoices', stockInvoice)).status, 200); assert.equal(await availableStock(), 6);
  await put('invoices', stockInvoice); assert.equal(await availableStock(), 6);
  stockInvoice = { ...stockInvoice, items: [billingLine(stockProduct, 8, 118)], subtotal: 800, cgstTotal: 72, sgstTotal: 72, grandTotal: 944 };
  await put('invoices', stockInvoice); assert.equal(await availableStock(), 2);
  await put('invoices', { ...stockInvoice, status: 'Cancelled' }); assert.equal(await availableStock(), 10);
  await put('invoices', stockInvoice); assert.equal(await availableStock(), 2);
});
test('stock controls reject overselling, negative adjustments and edits to opening stock', async () => {
  assert.equal((await put('products', { ...stockProduct, openingStock: 100 })).status, 409);
  assert.equal((await put('products', { ...stockProduct, id: 'duplicate-sku' })).status, 409);
  const oversell = { ...stockInvoice, id: 'oversell', invoiceNo: 'INV/STOCK/002', items: [billingLine(stockProduct, 3, 118)], subtotal: 300, cgstTotal: 27, sgstTotal: 27, grandTotal: 354 };
  assert.equal((await put('invoices', oversell)).status, 409); assert.equal(await availableStock(), 2);
  assert.equal((await request('/commerce/stock-adjustments', 'POST', { productId: stockProduct.id, quantity: -3, reason: 'Count', date: '2026-10-23' }, cookieA)).status, 409);
  assert.equal((await request('/commerce/stock-adjustments', 'POST', { productId: stockProduct.id, quantity: 5, reason: 'Physical count', date: '2026-10-23' }, cookieA)).status, 201); assert.equal(await availableStock(), 7);
  const viewer = await request('/auth/login', 'POST', { email: 'viewer@example.test', password: 'viewer-password-123' });
  assert.equal((await request('/commerce/stock-adjustments', 'POST', { productId: stockProduct.id, quantity: 2, reason: 'No permission', date: '2026-10-23' }, viewer.cookie)).status, 403);
});
test('partial returns credit the real balance, restock once and prevent over-crediting or rewriting history', async () => {
  const result = await request('/commerce/credit-notes', 'POST', { invoiceId: stockInvoice.id, date: '2026-10-23', reason: 'Two units returned', restock: true, items: [{ itemId: stockProduct.id, quantity: 2 }] }, cookieA);
  assert.equal(result.status, 201); assert.equal(result.data.total, 236); assert.equal(await availableStock(), 9);
  const state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; const updated = state.invoices.find((i: any) => i.id === stockInvoice.id);
  assert.equal(outstanding(updated), 708);
  assert.equal((await request('/commerce/credit-notes', 'POST', { invoiceId: stockInvoice.id, date: '2026-10-23', reason: 'Too many', restock: true, items: [{ itemId: stockProduct.id, quantity: 7 }] }, cookieA)).status, 409);
  assert.equal((await put('invoices', { ...stockInvoice, grandTotal: 900 })).status, 400);
  assert.equal((await request(`/data/invoices/${stockInvoice.id}`, 'DELETE', undefined, cookieA)).status, 409);
  const ledger = customerLedger(state.invoices, state.credit_notes, 'customer-a'); assert.equal(ledger.at(-1)?.balance, 708);
});
test('approval checks availability without changing workflow after a rejection; credit limits are enforced', async () => {
  await put('organisations', { id: a.assignedOrgId, approvalRequired: true });
  const draft = { ...stockInvoice, id: 'stock-draft', invoiceNo: 'INV/STOCK/003', items: [billingLine(stockProduct, 20, 118)], subtotal: 2000, cgstTotal: 180, sgstTotal: 180, grandTotal: 2360 };
  assert.equal((await put('invoices', draft)).status, 200); assert.equal(await availableStock(), 9);
  await request(`/invoices/${draft.id}/workflow`, 'POST', { action: 'submit' }, cookieA);
  assert.equal((await request(`/invoices/${draft.id}/workflow`, 'POST', { action: 'approve' }, cookieA)).status, 409);
  const state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; assert.equal(state.invoices.find((i: any) => i.id === draft.id).workflow, 'review');
  await put('organisations', { id: a.assignedOrgId, approvalRequired: false });
  await put('customers', { id: 'customer-a', creditLimit: 750, paymentTerms: 14 });
  const limited = { ...stockInvoice, id: 'credit-limited', invoiceNo: 'INV/STOCK/004', items: [billingLine(stockProduct, 1, 118)], subtotal: 100, cgstTotal: 9, sgstTotal: 9, grandTotal: 118 };
  assert.equal((await put('invoices', limited)).status, 409); assert.equal(await availableStock(), 9);
});
test('billing discounts and tax splitting preserve totals to the paise', () => {
  const line = billingLine({ id: 'discount', gstRate: 18 }, 3, 118, false, 10);
  assert.equal(line.total, 318.6); assert.equal(line.amount, 270); assert.equal(line.cgst + line.sgst, 48.6);
  const interstate = billingLine({ id: 'discount', gstRate: 18 }, 3, 118, true, 10);
  assert.equal(interstate.igst, 48.6); assert.equal(interstate.cgst, 0); assert.equal(interstate.sgst, 0);
});

test('statement preview maps headers, preserves paise, and rejects invalid dates while skipping outgoing entries', () => {
  const rows = [['Transaction Date', 'Credit Amount', 'UTR', 'Narration'], ['23/10/2026', '₹1,000.01', 'REF-1', 'Customer'], ['31/02/2026', '10.00', 'REF-2', 'Bad date'], ['23/10/2026', '-50.00', 'DEBIT', 'Outgoing'], ['23/10/2026', '100.00', '', 'Missing reference']];
  const preview = prepareStatementRows(rows, suggestStatementMapping(rows[0]), 'dmy');
  assert.deepEqual(preview[0].row, { date: '2026-10-23', amount: 1000.01, reference: 'REF-1', description: 'Customer' });
  assert.ok(preview[1].errors.includes('Invalid date')); assert.equal(preview[2].skipped, true); assert.ok(preview[3].errors.length);
});
test('catalogue import maps stock and commercial terms with role and duplicate checks', () => {
  const headers = businessImportFields('products', true), mapping = Object.fromEntries(headers.map((h, i) => [h, i]));
  const product = { productName: 'Imported kit', hsnSac: '4820', gstRate: '18', defaultRate: '2360', sku: 'IMPORT-1', barcode: '123456789', trackStock: 'yes', openingStock: '12', reorderLevel: '3', wholesaleRate: '2124' };
  const row = headers.map(h => product[h] || ''); const result = prepareBusinessImport([headers, row, row], mapping, 'products', [], true);
  assert.equal(result[0].errors.length, 0); assert.equal(result[0].row.openingStock, 12); assert.equal(result[0].row.trackStock, true); assert.ok(result[1].errors.includes('Duplicate sku'));
  const restricted = prepareBusinessImport([headers, row], mapping, 'products', [], false); assert.equal(restricted[0].row.trackStock, undefined); assert.equal(restricted[0].row.wholesaleRate, undefined);
});
test('historical receipt migration is idempotent and does not invent separate payments', () => {
  const data: any = { invoices: [{ id: 'old', orgId: 'org', grandTotal: 100, status: 'Paid', invoiceDate: '2026-01-01', paymentDate: '2026-01-05' }], payment_entries: [] };
  assert.equal(seedHistoricalReceipts(data, () => 'opening-receipt', () => '2026-10-23T00:00:00Z'), 1);
  assert.equal(data.payment_entries[0].source, 'opening'); assert.equal(data.payment_entries[0].amount, 100); assert.equal(data.payment_entries[0].date, '2026-01-05');
  assert.equal(seedHistoricalReceipts(data, () => 'duplicate', () => ''), 0);
});

let bankInvoice: any, receiptOne: any, statementRows: any[], statementData: any[];
test('individual receipts preserve separate dates and are idempotent under retry', async () => {
  await put('customers', { id: 'customer-a', creditLimit: 0 });
  const product = { id: 'bank-service', productName: 'Monthly support', hsnSac: '9983', gstRate: 0, defaultRate: 1000, unitCost: 200 }; await put('products', product);
  bankInvoice = { ...invoice, id: 'bank-invoice', invoiceNo: 'INV/BANK/001', invoiceDate: '2026-10-01', dueDate: '2026-10-31', status: 'Pending', amountPaid: 0, items: [billingLine(product, 1, 1000)], subtotal: 1000, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, roundOff: 0, grandTotal: 1000 };
  assert.equal((await put('invoices', bankInvoice)).status, 200);
  const payment = { invoiceId: bankInvoice.id, amount: 200, date: '2026-10-15', method: 'Bank transfer', reference: 'RCPT-MANUAL', idempotencyKey: 'manual-receipt-one' };
  const first = await request('/commerce/payments', 'POST', payment, cookieA); assert.equal(first.status, 201); receiptOne = first.data.receipt;
  assert.equal((await request('/commerce/payments', 'POST', payment, cookieA)).status, 200);
  assert.equal((await request('/commerce/payments', 'POST', { ...payment, amount: 150, date: '2026-10-20', reference: 'RCPT-TWO', idempotencyKey: 'manual-receipt-two' }, cookieA)).status, 201);
  assert.equal((await request('/commerce/payments', 'POST', { ...payment, idempotencyKey: 'duplicate-ref-key' }, cookieA)).status, 409);
  const state = (await request('/workspace', 'GET', undefined, cookieA)).data.data;
  const entries = state.payment_entries.filter((p: any) => p.invoiceId === bankInvoice.id); assert.equal(entries.length, 2); assert.deepEqual(entries.map((p: any) => p.date), ['2026-10-15', '2026-10-20']);
  const ledger = customerLedger([state.invoices.find((i: any) => i.id === bankInvoice.id)], [], 'customer-a', entries); assert.equal(ledger.at(-1)?.balance, 650);
});
test('bank import is duplicate safe and linking an existing receipt never records it twice', async () => {
  statementRows = [{ date: '2026-10-15', amount: 200, reference: 'RCPT-MANUAL', description: 'Customer transfer' }, { date: '2026-10-23', amount: 650, reference: 'BANK-FINAL', description: 'Remaining invoice balance' }];
  const result = await request('/commerce/bank-imports', 'POST', { account: 'Test operating account', rows: [...statementRows, statementRows[0]] }, cookieA);
  assert.equal(result.status, 201); assert.equal(result.data.imported, 2); assert.equal(result.data.duplicates, 1);
  assert.equal((await request('/commerce/bank-imports', 'POST', { account: 'Test operating account', rows: statementRows }, cookieA)).data.imported, 0);
  let state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; statementData = state.bank_transactions;
  const row = statementData.find(t => t.reference === 'RCPT-MANUAL');
  assert.equal((await request(`/commerce/bank-transactions/${row.id}/match`, 'POST', { paymentEntryId: receiptOne.id }, cookieA)).status, 200);
  state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; assert.equal(state.invoices.find((i: any) => i.id === bankInvoice.id).amountPaid, 350); assert.equal(state.payment_entries.filter((p: any) => p.invoiceId === bankInvoice.id).length, 2);
  await request(`/commerce/bank-transactions/${row.id}/unmatch`, 'POST', { reason: 'Review reference' }, cookieA);
  state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; assert.equal(state.invoices.find((i: any) => i.id === bankInvoice.id).amountPaid, 350);
  await request(`/commerce/bank-transactions/${row.id}/match`, 'POST', { paymentEntryId: receiptOne.id }, cookieA);
});
test('matching an unpaid invoice records one receipt; unmatching preserves a reversal and exact balance', async () => {
  const row = statementData.find(t => t.reference === 'BANK-FINAL');
  assert.equal((await request(`/commerce/bank-transactions/${row.id}/match`, 'POST', { invoiceId: bankInvoice.id }, cookieA)).status, 200);
  assert.equal((await request(`/commerce/bank-transactions/${row.id}/match`, 'POST', { invoiceId: bankInvoice.id }, cookieA)).status, 409);
  let state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; assert.equal(state.invoices.find((i: any) => i.id === bankInvoice.id).status, 'Paid');
  assert.equal((await put('invoices', { ...bankInvoice, amountPaid: 300, status: 'Partially Paid' })).status, 409);
  assert.equal((await request(`/commerce/bank-transactions/${row.id}/unmatch`, 'POST', { reason: 'Wrong statement classification' }, cookieA)).status, 200);
  assert.equal((await request(`/commerce/bank-transactions/${row.id}/unmatch`, 'POST', { reason: 'Repeated correction' }, cookieA)).status, 409);
  state = (await request('/workspace', 'GET', undefined, cookieA)).data.data;
  const updated = state.invoices.find((i: any) => i.id === bankInvoice.id); assert.equal(updated.amountPaid, 350); assert.equal(outstanding(updated), 650);
  const receipts = state.payment_entries.filter((p: any) => p.invoiceId === bankInvoice.id); assert.equal(receipts.length, 4); assert.ok(receipts.some((p: any) => p.amount === -650 && p.reversesEntryId)); assert.equal(receipts.reduce((s: number, p: any) => s + p.amount, 0), 350);
  const ledger = customerLedger([updated], [], 'customer-a', receipts); assert.equal(ledger.at(-1)?.balance, 650);
  assert.equal((await request(`/commerce/bank-transactions/${row.id}/match`, 'POST', { invoiceId: bankInvoice.id }, cookieA)).status, 200);
});
test('bank records and receipt mutations remain tenant and role scoped', async () => {
  const other = await request('/auth/login', 'POST', { email: 'owner-b@example.test', password: 'another-password-123' });
  const row = statementData[0]; assert.equal((await request(`/commerce/bank-transactions/${row.id}/match`, 'POST', { invoiceId: bankInvoice.id }, other.cookie)).status, 404);
  const otherState = (await request('/workspace', 'GET', undefined, other.cookie)).data.data; assert.equal(otherState.bank_transactions.length, 0); assert.equal(otherState.payment_entries.length, 0);
  const viewer = await request('/auth/login', 'POST', { email: 'viewer@example.test', password: 'viewer-password-123' });
  assert.equal((await request('/commerce/bank-imports', 'POST', { account: 'Test', rows: statementRows }, viewer.cookie)).status, 403);
  assert.equal((await request('/commerce/payments', 'POST', { invoiceId: bankInvoice.id }, viewer.cookie)).status, 403);
  const staff = await request('/auth/login', 'POST', { email: 'staff@example.test', password: 'staff-password-123' });
  const staffState = (await request('/workspace', 'GET', undefined, staff.cookie)).data.data; assert.equal(staffState.bank_transactions.length, 0); assert.equal(staffState.payment_entries.length, 0);
});


let warehouseId: string, batchId: string, batchProduct: any;
test('warehouses conserve total stock and enforce batch allocations and expiry on sales', async () => {
  await put('customers', { id: 'customer-a', creditLimit: 0 }); await put('organisations', { id: a.assignedOrgId, approvalRequired: false });
  batchProduct = { id: 'batch-product', productName: 'Batch stock', hsnSac: '4820', gstRate: 18, defaultRate: 118, trackStock: true, openingStock: 10 };
  assert.equal((await put('products', batchProduct)).status, 200);
  const warehouse = await request('/operations/warehouses', 'POST', { name: 'Test warehouse' }, cookieA); assert.equal(warehouse.status, 201); warehouseId = warehouse.data.id;
  assert.equal((await request('/operations/tracking', 'POST', { productId: batchProduct.id, mode: 'batch' }, cookieA)).status, 200);
  const batch = await request('/operations/batches', 'POST', { productId: batchProduct.id, number: 'LOT-001', quantity: 10, warehouseId: 'main', expiryDate: '2027-12-31' }, cookieA); assert.equal(batch.status, 201); batchId = batch.data.id;
  const transfer = { productId: batchProduct.id, quantity: 4, fromId: 'main', toId: warehouseId, batchId, date: '2026-10-23', reason: 'Branch allocation', requestKey: 'transfer-request-001' };
  assert.equal((await request('/operations/stock-transfers', 'POST', transfer, cookieA)).status, 201); assert.equal((await request('/operations/stock-transfers', 'POST', transfer, cookieA)).status, 200);
  let state = (await request('/workspace', 'GET', undefined, cookieA)).data.data;
  assert.equal(state.inventory.find((s: any) => s.productId === batchProduct.id).quantity, 10); assert.equal(state.warehouse_stock.find((s: any) => s.productId === batchProduct.id && s.warehouseId === warehouseId).quantity, 4);
  const sale = { ...invoice, id: 'batch-sale', invoiceNo: 'BATCH-SALE-001', invoiceDate: '2026-10-23', dueDate: '2026-11-23', status: 'Pending', amountPaid: 0, creditAmount: 0, items: [{ ...billingLine(batchProduct, 7, 118), warehouseId: 'main', batchId }], subtotal: 700, cgstTotal: 63, sgstTotal: 63, grandTotal: 826 };
  assert.equal((await put('invoices', sale)).status, 409);
  const item = { ...billingLine(batchProduct, 2, 118), warehouseId, batchId }; assert.equal((await put('invoices', { ...sale, items: [item], subtotal: 200, cgstTotal: 18, sgstTotal: 18, grandTotal: 236 })).status, 200);
  assert.equal((await request('/operations/batches', 'POST', { productId: batchProduct.id, number: 'OVER', quantity: 1 }, cookieA)).status, 409);
  assert.equal((await request('/operations/tracking', 'POST', { productId: batchProduct.id, mode: 'serial' }, cookieA)).status, 409);
  const expiredProduct = { ...batchProduct, id: 'expired-product' }; await put('products', expiredProduct); await request('/operations/tracking', 'POST', { productId: expiredProduct.id, mode: 'batch' }, cookieA);
  const expired = await request('/operations/batches', 'POST', { productId: expiredProduct.id, number: 'EXPIRED', quantity: 3, expiryDate: '2025-01-01' }, cookieA);
  const rejected = await put('invoices', { ...sale, id: 'expired-sale', invoiceNo: 'EXPIRED-SALE', items: [{ ...billingLine(expiredProduct, 1, 118), batchId: expired.data.id }], subtotal: 100, cgstTotal: 9, sgstTotal: 9, grandTotal: 118 }); assert.equal(rejected.status, 409); assert.match(rejected.data.error, /expired/);
});

test('serials move, sell once, and return to the original location with a linked credit', async () => {
  const product = { ...batchProduct, id: 'serial-product', productName: 'Serial stock', openingStock: 2 }; await put('products', product); await request('/operations/tracking', 'POST', { productId: product.id, mode: 'serial' }, cookieA);
  assert.equal((await request('/operations/serials', 'POST', { productId: product.id, warehouseId: 'main', numbers: ['IMEI-A','IMEI-B'] }, cookieA)).status, 201);
  assert.equal((await request('/operations/serials', 'POST', { productId: product.id, numbers: ['IMEI-A'] }, cookieA)).status, 409);
  assert.equal((await request('/operations/stock-transfers', 'POST', { productId: product.id, quantity: 1, fromId: 'main', toId: warehouseId, serialNumbers: ['IMEI-A'], date: '2026-10-23', reason: 'Allocated unit', requestKey: 'serial-transfer-001' }, cookieA)).status, 201);
  const item = { ...billingLine(product, 1, 118), warehouseId, serialNumbers: ['IMEI-A'] };
  const sale = { ...invoice, id: 'serial-sale', invoiceNo: 'SERIAL-SALE', invoiceDate: '2026-10-23', dueDate: '2026-11-23', status: 'Pending', amountPaid: 0, items: [item], subtotal: 100, cgstTotal: 9, sgstTotal: 9, grandTotal: 118 };
  assert.equal((await put('invoices', sale)).status, 200); assert.equal((await put('invoices', { ...sale, id: 'serial-double', invoiceNo: 'SERIAL-DOUBLE' })).status, 409);
  assert.equal((await request('/commerce/credit-notes', 'POST', { invoiceId: sale.id, date: '2026-10-23', reason: 'Returned unit', restock: true, items: [{ itemId: item.id, quantity: 1, serialNumbers: ['IMEI-B'] }] }, cookieA)).status, 400);
  assert.equal((await request('/commerce/credit-notes', 'POST', { invoiceId: sale.id, date: '2026-10-23', reason: 'Returned unit', restock: true, items: [{ itemId: item.id, quantity: 1, serialNumbers: ['IMEI-A'] }] }, cookieA)).status, 201);
  const state = (await request('/workspace', 'GET', undefined, cookieA)).data.data, serial = state.stock_serials.find((s: any) => s.number === 'IMEI-A'); assert.equal(serial.available, true); assert.equal(serial.warehouseId, warehouseId);
});

test('published catalogue exposes selected public fields and accepts idempotent server-priced order requests', async () => {
  let config = await request('/operations/store-settings', 'POST', { title: 'Test catalogue', productIds: [batchProduct.id], published: false }, cookieA); assert.equal(config.status, 200); const slug = config.data.slug;
  assert.equal((await request('/catalogue/' + slug)).status, 404);
  config = await request('/operations/store-settings', 'POST', { title: 'Test catalogue', productIds: [batchProduct.id], published: true }, cookieA);
  const publicData = (await request('/catalogue/' + slug)).data; assert.equal(publicData.products.length, 1); assert.equal(publicData.products[0].unitCost, undefined); assert.equal(publicData.orgId, undefined); assert.equal(publicData.customers, undefined);
  const body = { requestKey: 'public-order-request-001', customer: { name: 'Example Buyer', phone: '9000000001', email: 'buyer@example.test', address: 'Sample address' }, items: [{ productId: batchProduct.id, quantity: 2, rate: .01 }], total: .02 };
  const order = await request('/catalogue/' + slug + '/orders', 'POST', body); assert.equal(order.status, 201); assert.equal(order.data.total, 236); assert.equal((await request('/catalogue/' + slug + '/orders', 'POST', body)).status, 200);
  const state = (await request('/workspace', 'GET', undefined, cookieA)).data.data, saved = state.store_orders.find((o: any) => o.number === order.data.number);
  const accepted = await request('/operations/store-orders/' + saved.id + '/review', 'POST', { action: 'accept' }, cookieA); assert.equal(accepted.status, 200); assert.equal((await request('/operations/store-orders/' + saved.id + '/review', 'POST', { action: 'accept' }, cookieA)).data.invoiceId, accepted.data.invoiceId);
  const after = (await request('/workspace', 'GET', undefined, cookieA)).data.data, draft = after.invoices.find((i: any) => i.id === accepted.data.invoiceId); assert.equal(draft.workflow, 'draft'); assert.equal(draft.amountPaid, 0); assert.equal(draft.grandTotal, 236);
  const otherSession = await request('/auth/login', 'POST', { email: 'owner-b@example.test', password: 'another-password-123' }); const otherResult = await request('/workspace', 'GET', undefined, otherSession.cookie); assert.equal(otherResult.status, 200); assert.equal(otherResult.data.data.store_orders.length, 0);
});

test('loyalty accrues from real receipts once and records credit corrections and idempotent reward redemptions', async () => {
  await request('/operations/loyalty/settings', 'POST', { enabled: true, rupeesPerPoint: 100 }, cookieA);
  const line = billingLine({ id: 'loyalty-service', productName: 'Loyalty service', hsnSac: '9983', gstRate: 18 }, 1, 1000); delete (line as any).productId;
  const sale = { ...invoice, id: 'loyalty-sale', invoiceNo: 'LOYALTY-SALE', invoiceDate: '2026-10-23', dueDate: '2026-11-23', status: 'Paid', amountPaid: 1000, items: [line], subtotal: line.amount, cgstTotal: line.cgst, sgstTotal: line.sgst, grandTotal: 1000 };
  assert.equal((await put('invoices', sale)).status, 200); await put('invoices', sale);
  let state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; assert.equal(state.loyalty_entries.filter((e: any) => e.invoiceId === sale.id).reduce((s: number,e: any) => s + e.points,0),10);
  const reward = await request('/operations/loyalty/rewards', 'POST', { title: 'Sample benefit', points: 5 }, cookieA); const redeem = { customerId: sale.customerId, rewardId: reward.data.id, requestKey: 'reward-request-001' };
  assert.equal((await request('/operations/loyalty/redeem', 'POST', redeem, cookieA)).status, 201); assert.equal((await request('/operations/loyalty/redeem', 'POST', redeem, cookieA)).status, 200);
  assert.equal((await request('/commerce/credit-notes', 'POST', { invoiceId: sale.id, date: '2026-10-23', reason: 'Partial service credit', restock: false, items: [{ itemId: line.id, quantity: .5 }] }, cookieA)).status, 201);
  state = (await request('/workspace', 'GET', undefined, cookieA)).data.data; assert.equal(state.loyalty_entries.filter((e: any) => e.invoiceId === sale.id).reduce((s: number,e: any) => s + e.points,0),5); assert.equal(state.loyalty_entries.filter((e: any) => e.source === 'redemption').length,1);
});

test('offline imports always become unpaid drafts with server numbering and safe retries', async () => {
  const line = billingLine({ productName: 'Offline service', hsnSac: '9983', gstRate: 18 }, 1, 118); delete (line as any).productId;
  const row = { ...invoice, id: 'offline-import', invoiceNo: 'OFF-EXAMPLE', offlineDraft: true, status: 'Paid', amountPaid: 118, items: [line], subtotal: 100, cgstTotal: 9, sgstTotal: 9, grandTotal: 118 };
  const saved = await put('invoices', row); assert.equal(saved.status,200); assert.equal(saved.data.workflow,'draft'); assert.equal(saved.data.status,'Pending'); assert.equal(saved.data.amountPaid,0); assert.notEqual(saved.data.invoiceNo,'OFF-EXAMPLE');
  const again = await put('invoices', { ...row, grandTotal: 999 }); assert.equal(again.data.grandTotal,118); assert.equal(again.data.invoiceNo,saved.data.invoiceNo);
  const viewer = await request('/auth/login','POST',{ email:'viewer@example.test', password:'viewer-password-123' }); assert.equal((await put('invoices',{...row,id:'viewer-offline'},viewer.cookie)).status,403);
});

test('compact formats escape customer data and preserve A5 and thermal widths and tax totals', () => {
  for (const format of ['a5','thermal80','thermal58'] as const) { const html = renderCompactInvoice({ ...referenceInvoice, customerDetails: { ...referenceInvoice.customerDetails, customerName: '<script>unsafe</script>' } }, { ...referenceSettings, printFormat: format }); assert.ok(html.includes('&lt;script&gt;unsafe&lt;/script&gt;')); assert.ok(!html.includes('<script>unsafe')); assert.ok(html.includes('CGST')); assert.ok(html.includes('SGST')); assert.ok(html.includes('Total INR')); }
  assert.equal(printDimensions({ ...referenceSettings, printFormat: 'thermal58' }).width,58); assert.equal(printDimensions({ ...referenceSettings, printFormat:'a5' }).width,148);
});

test('export files balance vouchers, escape XML and keep Shopify products unpublished', () => {
  const xml = tallyVoucherXML([{ ...referenceInvoice, id:'export-1', workflow:'approved', type:'invoice', customerDetails:{...referenceInvoice.customerDetails,customerName:'A & <B>'} }], [], {sales:'Sales',cgst:'CGST',sgst:'SGST',igst:'IGST',rounding:'Rounding'}); assert.ok(xml.includes('A &amp; &lt;B&gt;')); const amounts=[...xml.matchAll(/<AMOUNT>([-\d.]+)<\/AMOUNT>/g)].map(m=>Number(m[1])); assert.ok(Math.abs(amounts.reduce((s,n)=>s+n,0))<.001);
  const rows = shopifyProductRows([{ id:'abc', productName:'Sample', defaultRate:118, gstRate:18, sku:'SKU' }],'Business'); assert.equal(rows[1][6],'FALSE'); assert.equal(rows[1][7],'draft');
  const text = 'gstin,invoiceNumber,date,taxable,cgst,sgst,igst\n29ABCDE1234F1Z5,A-1,2026-10-23,100,9,9,0'; const rowsA = readTaxRegister(text); assert.equal(reconcileTaxRegisters(rowsA,rowsA)[0].status,'Matched'); assert.equal(reconcileTaxRegisters(rowsA,[])[0].status,'Missing from statement'); assert.equal(reconcileTaxRegisters([...rowsA,...rowsA],rowsA)[0].status,'Duplicate reference'); assert.equal(reconcileTaxRegisters(rowsA,[{...rowsA[0],igst:1}])[0].status,'Amount variance');
});

test('SQLite migrates legacy data, rolls back a failed transaction and restores a consistent backup', () => {
  const directory = mkdtempSync(path.join(process.cwd(),'test-results-')); writeFileSync(path.join(directory,'workspace.json'),JSON.stringify({customers:[{id:'c1',orgId:'o1',name:'Original'}]})); const storage=new WorkspaceStorage(directory);
  const data=storage.load(); assert.equal(data.customers[0].name,'Original'); const backup=storage.backup(); assert.ok(backup.bytes>0);
  assert.throws(()=>storage.save({customers:[{id:'duplicate'},{id:'duplicate'}]})); assert.equal(storage.load().customers[0].name,'Original'); storage.close();
  const restoredDir=mkdtempSync(path.join(process.cwd(),'test-results-')); copyFileSync(path.join(directory,'backups',backup.name),path.join(restoredDir,'workspace.sqlite')); const restored=new WorkspaceStorage(restoredDir); assert.equal(restored.load().customers[0].name,'Original'); restored.close();
});

test('paid refund records are capped, idempotent, and keep the customer ledger aligned after a receipt correction', async () => {
  const body = { invoiceId: 'loyalty-sale', amount: 200, date: '2026-10-23', method: 'Bank transfer', reference: 'REFUND-TEST-001', confirmed: true, requestKey: 'refund-request-001' };
  assert.equal((await request('/commerce/refunds','POST',{...body,confirmed:false},cookieA)).status,400);
  assert.equal((await request('/commerce/refunds','POST',body,cookieA)).status,201); assert.equal((await request('/commerce/refunds','POST',body,cookieA)).status,200);
  assert.equal((await request('/commerce/refunds','POST',{...body,requestKey:'refund-request-002',amount:301},cookieA)).status,400);
  const corrected = await put('invoices',{id:'loyalty-sale',status:'Partially Paid',amountPaid:500}); assert.equal(corrected.status,200); assert.equal(outstanding(corrected.data),200);
  const state=(await request('/workspace','GET',undefined,cookieA)).data.data;
  const ledger=customerLedger([corrected.data],state.credit_notes.filter((n:any)=>n.invoiceId==='loyalty-sale'),corrected.data.customerId,state.payment_entries.filter((p:any)=>p.invoiceId==='loyalty-sale'),state.refund_entries);
  assert.equal(ledger.at(-1)?.balance,200); assert.equal(state.refund_entries.length,1);
});

test('automatic numbering is serial, uses the invoice date and retains removed numbers', async () => {
  const base = { ...invoice, invoiceNo: 'STALE-SUGGESTION', invoiceDate: '2035-03-31', dueDate: '2035-04-28', autoInvoiceNumber: true, status: 'Pending', amountPaid: 0 };
  const docs = await Promise.all(['seq-a','seq-b'].map(id => put('invoices', { ...base, id })));
  for (const doc of docs) assert.equal(doc.status, 200);
  assert.deepEqual(docs.map(doc => doc.data.invoiceNo).sort(), ['INV/2034-35/001', 'INV/2034-35/002']);
  const latest = docs.find(doc => doc.data.invoiceNo.endsWith('002'))!;
  assert.equal((await request('/data/invoices/' + latest.data.id, 'DELETE', undefined, cookieA)).status, 200);
  const third = await put('invoices', { ...base, id: 'seq-c' });
  assert.equal(third.data.invoiceNo, 'INV/2034-35/003');
  const later = await put('invoices', { ...base, id: 'seq-d', invoiceDate: '2035-04-01' });
  assert.equal(later.data.invoiceNo, 'INV/2035-36/001');
  const custom = await put('invoices', { ...base, id: 'seq-e', autoInvoiceNumber: false, invoiceNo: 'CUSTOM-501' });
  assert.equal(custom.data.invoiceNo, 'CUSTOM-501');
});
