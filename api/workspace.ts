import express from 'express';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { assertCommerceInvoice, commerceRouter } from './commerce';
import { inventorySnapshot, invoiceDue } from '../shared/commerce';
import { reconciliationRouter } from './reconciliation';
import { seedHistoricalReceipts, syncPaymentHistory } from './paymentRecords';
import { WorkspaceStorage } from './storage';
import { warehouseRouter } from './warehouses';
import { retailRouter, syncLoyalty } from './retail';
import { publicCommerceRouter } from './catalogue';
import { warehouseSnapshot } from '../shared/warehouse';
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

type Row = Record<string, any>;
type Database = Record<string, Row[]>;
const tables = ['organisations', 'users', 'customers', 'products', 'invoices', 'expenses', 'audit_logs', 'events', 'recurring', 'messages', 'portal_tokens', 'sessions', 'webhooks', 'reset_tokens', 'stock_adjustments', 'credit_notes', 'payment_entries', 'bank_transactions', 'reconciliation_events', 'warehouses', 'stock_batches', 'stock_serials', 'stock_transfers', 'store_settings', 'store_orders', 'loyalty_settings', 'loyalty_entries', 'loyalty_rewards', 'refund_entries'];
const dataDir = process.env.INVOZIO_DATA_DIR || path.resolve('.data');
export const workspaceStorage = new WorkspaceStorage(dataDir, process.env.INVOZIO_STORAGE);
const db: Database = workspaceStorage.load();
for (const table of tables) db[table] ||= [];
let failedWrites = 0;
const persist = () => {
  try { syncLoyalty(db, id, now); workspaceStorage.save(db); }
  catch (error) { failedWrites++; const saved = workspaceStorage.load(); for (const table of tables) db[table] = saved[table] || []; throw error; }
};
const id = () => randomUUID();
const now = () => new Date().toISOString();
const businessDate = (date = new Date()) => date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const passwordHash = (password: string) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`; };
const passwordMatches = (password: string, encoded: string) => { try { const [salt, digest] = encoded.split(':'); return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(digest, 'hex')); } catch { return false; } };
const publicUser = (user: Row) => { const { passwordHash: _, password: __, ...safe } = user; return safe; };
const safeOrg = (org: Row) => { const { ...safe } = org; return safe; };
const safeText = (value: any, max = 500) => String(value || '').trim().slice(0, max);
const fail = (status: number, message: string): never => { throw Object.assign(new Error(message), { status }); };
const admin = (user: Row) => ['org_admin', 'super_admin'].includes(user.role);
const editor = (user: Row) => user.role !== 'viewer';
const manager = (user: Row) => ['org_admin', 'super_admin', 'manager'].includes(user.role);
const orgOf = (user: Row) => db.organisations.find(o => o.id === user.assignedOrgId);
const own = (row: Row, user: Row) => row.orgId === user.assignedOrgId;
const invoiceOf = (invoiceId: string, user: Row) => { const invoice = db.invoices.find(i => i.id === invoiceId && own(i, user) && (user.role !== 'staff' || i.createdBy === user.name)); if (!invoice) fail(404, 'Invoice not found.'); return invoice; };
const balance = invoiceDue;
if (seedHistoricalReceipts(db, id, now)) persist();
function paymentConfig(orgId: string): Row | null {
  try {
    const accounts = JSON.parse(process.env.RAZORPAY_ACCOUNTS_JSON || '{}');
    const config = accounts[orgId] || (process.env.RAZORPAY_ORG_ID === orgId ? { keyId: process.env.RAZORPAY_KEY_ID, keySecret: process.env.RAZORPAY_KEY_SECRET, webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET } : null);
    return config?.keyId && config?.keySecret && config?.webhookSecret ? config : null;
  } catch { return null; }
}
const event = (invoice: Row, type: string, detail: string, actor = 'System') => db.events.unshift({ id: id(), orgId: invoice.orgId, invoiceId: invoice.id, type, detail, actor, createdAt: now() });
const audit = (user: Row, detail: string) => db.audit_logs.unshift({ id: id(), orgId: user.assignedOrgId, userName: user.name, organisationName: orgOf(user)?.name || '', action: detail, dateTime: now() });
const cookie = (req: any) => (req.headers.cookie || '').split(';').map((v: string) => v.trim()).find((v: string) => v.startsWith('invozio_session='))?.slice(16);
const sessionUser = (req: any) => { const token = cookie(req); const session = token && db.sessions.find(s => s.tokenHash === hash(token) && s.expiresAt > now()); const user = session && db.users.find(u => u.id === session.userId && u.isActive); return user && orgOf(user)?.isActive ? user : null; };
const openSession = (res: any, user: Row) => {
  const token = randomBytes(32).toString('hex');
  db.sessions = db.sessions.filter(s => s.expiresAt > now());
  db.sessions.push({ tokenHash: hash(token), userId: user.id, expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString() });
  res.cookie('invozio_session', token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 12 * 3600_000 }); persist();
};
const defaults = (name: string, email: string) => ({ id: id(), name, email, gstin: '', pan: '', address: '', phone: '', accountName: '', accountNumber: '', ifsc: '', accountType: 'Current', bankName: '', upiId: '', invoicePrefix: 'INV', receiptPrefix: 'REC', purchaseOrderPrefix: 'PUR', financialYear: fiscalYear(), isActive: true, plan: 'advanced', brandColor: '#635bff', invoiceTemplate: 'modern', reminders: { enabled: false, days: [1, 3, 7], subject: 'Payment reminder: {invoice}', body: 'Hi {customer}, your invoice {invoice} has an outstanding balance of {balance}. Please review your invoice here: {link}' } });
function fiscalYear() { const date = new Date(); const year = date.getMonth() < 3 ? date.getFullYear() - 1 : date.getFullYear(); return `${year}-${String(year + 1).slice(2)}`; }
function nextNumber(org: Row, prefix = org.invoicePrefix || 'INV') {
  const start = `${prefix}/${org.financialYear || fiscalYear()}/`;
  const seq = db.invoices.filter(i => i.orgId === org.id && i.invoiceNo.startsWith(start)).reduce((max, i) => Math.max(max, Number(i.invoiceNo.split('/').pop()) || 0), 0) + 1;
  return `${start}${String(seq).padStart(3, '0')}`;
}
function demoWorkspace() {
  // The demo is a disposable, separate tenant. No real business information is seeded.
  const org = defaults('Acme Design Studio', `demo-${id().slice(0, 8)}@example.test`);
  Object.assign(org, { address: 'Demo workspace · Bengaluru', accountName: 'Acme Design Studio', plan: 'enterprise', demo: true });
  const user = { id: id(), name: 'Alex Morgan', email: org.email, mobile: '', role: 'org_admin', assignedOrgId: org.id, isActive: true, demo: true };
  db.organisations.push(org); db.users.push(user);
  const customer = { id: id(), orgId: org.id, customerName: 'Northstar Creative', contactPerson: 'Jamie', email: 'jamie@example.test', phone: '9000000000', address: 'Sample customer address', gstin: '', pan: '' };
  db.customers.push(customer, { ...customer, id: id(), customerName: 'Orbit Labs', email: 'billing@example.test' });
  db.products.push({ id: id(), orgId: org.id, productName: 'Design consultation', hsnSac: '9983', gstRate: 18, defaultRate: 10000, unitCost: 3000 });
  db.products.push(...[
    { productName: 'Studio essentials kit', sku: 'KIT-001', barcode: '8901000000011', category: 'Studio supplies', defaultRate: 2360, wholesaleRate: 2124, unitCost: 1200, openingStock: 48, reorderLevel: 10 },
    { productName: 'Premium sample book', sku: 'BOOK-002', barcode: '8901000000028', category: 'Materials', defaultRate: 1180, wholesaleRate: 1062, unitCost: 550, openingStock: 4, reorderLevel: 8 },
    { productName: 'Presentation folder', sku: 'FOL-003', barcode: '8901000000035', category: 'Studio supplies', defaultRate: 590, wholesaleRate: 531, unitCost: 250, openingStock: 72, reorderLevel: 20 },
  ].map(p => ({ ...p, id: id(), orgId: org.id, hsnSac: '4820', gstRate: 18, unit: 'pcs', trackStock: true, stockTrackedFrom: now(), createdAt: now(), createdBy: user.name })));
  Object.assign(customer, { creditLimit: 200000, paymentTerms: 14, priceTier: 'standard' });
  for (let n = 0; n < 8; n++) {
    const date = new Date(); date.setDate(date.getDate() - n * 11);
    const due = new Date(date); due.setDate(due.getDate() + 14);
    const inv = { id: id(), orgId: org.id, invoiceNo: nextNumber(org), invoiceDate: businessDate(date), dueDate: businessDate(due), createdAt: date.toISOString(), customerId: customer.id, customerDetails: customer, items: [{ id: id(), productName: 'Design consultation', hsnSac: '9983', gstRate: 18, quantity: n + 1, rate: 10000, amount: (n + 1) * 10000, cgst: (n + 1) * 900, sgst: (n + 1) * 900, igst: 0, total: (n + 1) * 11800 }], subtotal: (n + 1) * 10000, cgstTotal: (n + 1) * 900, sgstTotal: (n + 1) * 900, igstTotal: 0, roundOff: 0, grandTotal: (n + 1) * 11800, status: n % 3 ? 'Paid' : 'Pending', amountPaid: n % 3 ? (n + 1) * 11800 : 0, type: 'invoice', workflow: 'sent', placeOfSupply: 'Karnataka (29)', countryOfSupply: 'India', createdBy: user.name };
    db.invoices.push(inv); event(inv, 'created', 'Sample invoice created', user.name);
  }
  seedHistoricalReceipts(db, id, now);
  return user;
}

export const workspaceRouter = express.Router();
const route = (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) => Promise.resolve().then(() => fn(req, res)).catch(next);
const failures = new Map<string, { count: number; until: number }>();
workspaceRouter.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
    const allowed = process.env.APP_URL && !process.env.APP_URL.startsWith('MY_') ? new URL(process.env.APP_URL).origin : `${req.protocol}://${req.headers.host}`;
    if (req.headers.origin !== allowed) return res.status(403).json({ error: 'Request origin is not allowed.' });
  }
  next();
});

// This route must receive the original bytes, before any JSON body parser.
workspaceRouter.post('/webhooks/razorpay', express.raw({ type: 'application/json', limit: '1mb' }), route((req, res) => {
  let payload: Row;
  try { payload = JSON.parse(req.body.toString()); } catch { fail(400, 'Invalid webhook payload.'); }
  const linkedInvoice = db.invoices.find(i => i.paymentLinkId === payload.payload?.payment_link?.entity?.id);
  const config = linkedInvoice && paymentConfig(linkedInvoice.orgId);
  if (!config) fail(401, 'This webhook does not match a configured merchant invoice.');
  const signature = String(req.headers['x-razorpay-signature'] || '');
  const expected = createHmac('sha256', config.webhookSecret).update(req.body).digest('hex');
  if (!/^[a-f0-9]{64}$/i.test(signature) || !timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) fail(401, 'Invalid webhook signature.');
  const eventId = String(req.headers['x-razorpay-event-id'] || hash(req.body));
  if (db.webhooks.some(e => e.id === eventId)) return res.json({ received: true });
  if (payload.event === 'payment_link.paid') {
    const link = payload.payload?.payment_link?.entity;
    const invoice = db.invoices.find(i => i.paymentLinkId === link?.id);
    if (invoice && link.currency === 'INR' && link.status === 'paid' && Number(link.amount_paid) >= Math.round(balance(invoice) * 100)) {
      const old = { ...invoice };
      invoice.status = 'Paid'; invoice.amountPaid = invoice.grandTotal; invoice.paymentDate = businessDate(); invoice.paymentMode = 'Razorpay'; invoice.transactionRef = payload.payload?.payment?.entity?.id || link.id;
      syncPaymentHistory(db, invoice, old, 'Signed Razorpay webhook', id, now, { source: 'razorpay', providerEventId: eventId });
      event(invoice, 'paid', 'Payment confirmed by signed Razorpay webhook');
    }
  }
  db.webhooks.push({ id: eventId, createdAt: now() }); persist(); res.json({ received: true });
}));
workspaceRouter.use(express.json({ limit: '15mb' }));
workspaceRouter.get('/health', (req, res) => res.json({ status: 'ok', service: 'Invozio', timestamp: now() }));
workspaceRouter.get('/session', route((req, res) => { const user = sessionUser(req); res.json({ user: user ? publicUser(user) : null, demoAvailable: process.env.NODE_ENV !== 'production' && process.env.INVOZIO_DEMO !== 'false' }); }));
workspaceRouter.post('/auth/demo', route((req, res) => { if (process.env.NODE_ENV === 'production' || process.env.INVOZIO_DEMO === 'false') fail(404, 'Demo is unavailable.'); const user = demoWorkspace(); openSession(res, user); res.json({ user: publicUser(user) }); }));
workspaceRouter.post('/auth/login', route((req, res) => {
  const key = req.ip || 'local'; const limit = failures.get(key); if (limit && limit.until > Date.now() && limit.count >= 8) fail(429, 'Too many sign-in attempts. Try again in 15 minutes.');
  const email = safeText(req.body.email).toLowerCase();
  const user = db.users.find(u => !u.demo && (u.email === email || u.mobile === email));
  if (!user || !passwordMatches(String(req.body.password || ''), user.passwordHash || '') || !user.isActive || !orgOf(user)?.isActive) {
    failures.set(key, { count: limit && limit.until > Date.now() ? limit.count + 1 : 1, until: Date.now() + 900_000 }); fail(401, 'Email or password is incorrect, or this account is inactive.');
  }
  failures.delete(key); audit(user, 'Signed in'); openSession(res, user); res.json({ user: publicUser(user) });
}));
workspaceRouter.post('/auth/signup', route((req, res) => {
  const email = safeText(req.body.email).toLowerCase(); const password = String(req.body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 200 || !safeText(req.body.name) || !safeText(req.body.businessName)) fail(400, 'Enter your name, business name, a valid email, and a password of 8–200 characters.');
  if (db.users.some(u => u.email === email)) fail(409, 'An account already exists for this email.');
  const org = defaults(safeText(req.body.businessName), email);
  const user = { id: id(), assignedOrgId: org.id, name: safeText(req.body.name), email, mobile: safeText(req.body.mobile), passwordHash: passwordHash(password), role: 'org_admin', isActive: true };
  db.organisations.push(org); db.users.push(user); audit(user, 'Created workspace'); openSession(res, user); res.status(201).json({ user: publicUser(user) });
}));
workspaceRouter.post('/auth/logout', route((req, res) => { const token = cookie(req); db.sessions = db.sessions.filter(s => s.tokenHash !== hash(token || '')); persist(); res.clearCookie('invozio_session', { path: '/' }); res.json({ ok: true }); }));
workspaceRouter.post('/auth/reset-request', route(async (req, res) => {
  const email = safeText(req.body.email).toLowerCase(); const user = db.users.find(u => u.email === email && !u.demo);
  if (user && process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.APP_URL) {
    const token = randomBytes(32).toString('hex'); db.reset_tokens.push({ tokenHash: hash(token), userId: user.id, expiresAt: new Date(Date.now() + 1800_000).toISOString() }); persist();
    await sendEmail(user.email, 'Reset your Invozio password', `Reset your password using this link within 30 minutes: ${process.env.APP_URL}/?reset=${token}`, `reset-${id()}`);
  }
  res.json({ message: 'If this account exists and email delivery is connected, a reset link will be sent.' });
}));
workspaceRouter.post('/auth/reset', route((req, res) => {
  const token = db.reset_tokens.find(t => t.tokenHash === hash(String(req.body.token || '')) && t.expiresAt > now());
  if (!token || String(req.body.password || '').length < 8) fail(400, 'This reset link is invalid or expired, or the password is too short.');
  const user = db.users.find(u => u.id === token.userId); user.passwordHash = passwordHash(req.body.password); db.reset_tokens = db.reset_tokens.filter(t => t.userId !== user.id); db.sessions = db.sessions.filter(s => s.userId !== user.id); persist(); res.json({ ok: true });
}));
function portalFor(token: string) { const record = db.portal_tokens.find(t => t.tokenHash === hash(token) && t.expiresAt > now()); if (!record) fail(401, 'This secure link has expired or is invalid. Ask the business for a new link.'); const invoice = db.invoices.find(i => i.id === record.invoiceId && i.orgId === record.orgId); if (!invoice) fail(404, 'Invoice not found.'); return invoice; }
workspaceRouter.get('/portal/:token', route((req, res) => { const invoice = portalFor(req.params.token); const org = db.organisations.find(o => o.id === invoice.orgId); if (!db.events.some(e => e.invoiceId === invoice.id && e.type === 'viewed')) { event(invoice, 'viewed', 'Customer opened the secure invoice link', 'Customer'); persist(); } const settings = { businessName: org?.name, logoUrl: org?.logoUrl, brandColor: org?.brandColor, email: org?.email, phone: org?.phone, address: org?.address, gstin: org?.gstin, pan: org?.pan, contactPerson: org?.contactPerson, tagline: org?.tagline, accountName: org?.accountName, accountNumber: org?.accountNumber, accountType: org?.accountType, bankName: org?.bankName, ifsc: org?.ifsc, upiId: org?.upiId, signatureUrl: org?.signatureUrl, invoiceTemplate: org?.invoiceTemplate, printFormat: org?.printFormat }; res.json({ invoice, settings, paymentConnected: !org?.demo && !!paymentConfig(invoice.orgId), events: db.events.filter(e => e.invoiceId === invoice.id).map(({ type, createdAt }) => ({ type, createdAt })) }); }));
workspaceRouter.post('/portal/:token/accept', route((req, res) => { const invoice = portalFor(req.params.token); if (invoice.type !== 'proforma') fail(400, 'Only estimates can be accepted.'); if (!invoice.acceptedAt) { invoice.acceptedAt = now(); event(invoice, 'accepted', 'Customer accepted the estimate', 'Customer'); persist(); } res.json({ ok: true }); }));
workspaceRouter.post('/portal/:token/payment-link', route(async (req, res) => { const invoice = portalFor(req.params.token); const org = db.organisations.find(o => o.id === invoice.orgId); if (org?.demo) fail(409, 'Live payments are disabled in the demo.'); res.json(await paymentLink(invoice)); }));

const expansionContext = { db, id, now, persist, fail, manager, audit, nextNumber, event };
workspaceRouter.use(publicCommerceRouter(expansionContext));
workspaceRouter.use((req: any, res, next) => { req.user = sessionUser(req); if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' }); next(); });
workspaceRouter.use('/commerce', commerceRouter({ db, id, now, persist, fail, manager, audit, invoiceOf, event }));
workspaceRouter.use('/commerce', reconciliationRouter({ db, id, now, persist, fail, manager, audit, invoiceOf, event }));
workspaceRouter.use('/operations', warehouseRouter(expansionContext));
workspaceRouter.use('/operations', retailRouter(expansionContext));
workspaceRouter.get('/operations/status', route((req, res) => { if (!admin(req.user)) fail(403, 'Administrator access required.'); res.json({ storage: workspaceStorage.status(), uptimeSeconds: Math.floor(process.uptime()), failedWrites, pendingOrders: db.store_orders.filter(o => own(o, req.user) && o.status === 'requested').length, failedEmails: db.messages.filter(m => own(m, req.user) && m.status === 'failed').length }); }));
workspaceRouter.post('/operations/backup', route((req, res) => { if (!admin(req.user)) fail(403, 'Administrator access required.'); const backup = workspaceStorage.backup(); audit(req.user, 'Created an operator database backup'); persist(); res.json(backup); }));
workspaceRouter.get('/workspace', route((req, res) => {
  const user = req.user; const data: Row = {};
  const allowedInvoices = new Set(db.invoices.filter(i => own(i, user) && (user.role !== 'staff' || i.createdBy === user.name)).map(i => i.id));
  for (const table of ['customers', 'products', 'invoices', 'expenses', 'audit_logs', 'events', 'recurring', 'messages']) data[table] = db[table].filter(r => own(r, user) && (table !== 'audit_logs' || admin(user)) && (user.role !== 'staff' || !['invoices', 'events', 'messages'].includes(table) || allowedInvoices.has(table === 'invoices' ? r.id : r.invoiceId)));
  data.users = admin(user) ? db.users.filter(u => u.assignedOrgId === user.assignedOrgId).map(publicUser) : [publicUser(user)];
  data.inventory = inventorySnapshot(db, user.assignedOrgId);
  const stock = warehouseSnapshot(db, user.assignedOrgId);
  data.warehouses = stock.locations; data.warehouse_stock = stock.stock; data.stock_batches = stock.batches; data.stock_serials = stock.serials;
  for (const table of ['stock_transfers','store_settings','store_orders','loyalty_settings','loyalty_entries','loyalty_rewards']) data[table] = manager(user) ? db[table].filter(r => own(r, user)) : [];
  data.credit_notes = user.role !== 'staff' ? db.credit_notes.filter(n => own(n, user)) : [];
  data.refund_entries = db.refund_entries.filter(r => own(r, user) && allowedInvoices.has(r.invoiceId));
  data.payment_entries = db.payment_entries.filter(p => own(p, user) && allowedInvoices.has(p.invoiceId));
  data.bank_transactions = manager(user) ? db.bank_transactions.filter(t => own(t, user)) : [];
  data.reconciliation_events = manager(user) ? db.reconciliation_events.filter(t => own(t, user)) : [];
  data.organisations = [safeOrg(orgOf(user))]; res.json({ user: publicUser(user), data, integrations: { email: !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM), payments: !!paymentConfig(user.assignedOrgId), paymentWebhooks: !!paymentConfig(user.assignedOrgId), aiExtraction: !!process.env.GEMINI_API_KEY, appUrl: !!process.env.APP_URL && !process.env.APP_URL.startsWith('MY_') } });
}));
const fields: Record<string, string[]> = {
  organisations: ['name', 'tagline', 'contactPerson', 'logoUrl', 'gstin', 'pan', 'address', 'email', 'phone', 'accountName', 'accountNumber', 'ifsc', 'accountType', 'bankName', 'upiId', 'invoicePrefix', 'receiptPrefix', 'purchaseOrderPrefix', 'financialYear', 'termsAndConditions', 'signatureUrl', 'theme', 'compactMode', 'invoiceTemplate', 'brandColor', 'customFields', 'defaultNotes', 'approvalRequired', 'reminders', 'printFormat'],
  customers: ['customerName', 'address', 'gstin', 'pan', 'contactPerson', 'email', 'phone', 'creditLimit', 'paymentTerms', 'priceTier'],
  products: ['productName', 'hsnSac', 'gstRate', 'unitCost', 'defaultRate', 'sku', 'barcode', 'category', 'unit', 'trackStock', 'openingStock', 'reorderLevel', 'wholesaleRate'],
  invoices: ['invoiceNo', 'poNumber', 'invoiceDate', 'dueDate', 'customerId', 'customerDetails', 'items', 'countryOfSupply', 'placeOfSupply', 'subtotal', 'cgstTotal', 'sgstTotal', 'igstTotal', 'roundOff', 'grandTotal', 'status', 'paymentDate', 'paymentMode', 'transactionRef', 'type', 'notes', 'attachmentUrl', 'amountPaid'],
  expenses: ['date', 'category', 'amount', 'description', 'paymentMode', 'referenceNo'],
  users: ['name', 'email', 'mobile', 'role', 'isActive'],
};
workspaceRouter.put('/data/:table/:id', route((req, res) => {
  const { table, id: rowId } = req.params; const user = req.user;
  if (!fields[table] || !editor(user)) fail(403, 'You do not have permission to change this data.');
  if (['users', 'organisations'].includes(table) && !admin(user)) fail(403, 'Administrator access is required.');
  const old = db[table].find(r => r.id === rowId);
  if (old && (table === 'organisations' ? old.id !== user.assignedOrgId : table === 'users' ? old.assignedOrgId !== user.assignedOrgId : !own(old, user))) fail(403, 'This record belongs to another workspace.');
  if (table === 'organisations' && rowId !== user.assignedOrgId) fail(403, 'This workspace cannot be changed.');
  if (table === 'invoices' && old && user.role === 'staff' && old.createdBy !== user.name) fail(403, 'You can only edit your own invoices.');
  const clean = Object.fromEntries(fields[table].filter(key => req.body[key] !== undefined).map(key => [key, req.body[key]]));
  const row: Row = { ...old, ...clean, id: rowId, orgId: user.assignedOrgId, createdBy: old?.createdBy || user.name, createdAt: old?.createdAt || now() };
  if (table === 'users') {
    if (!['org_admin', 'manager', 'staff', 'viewer'].includes(row.role)) fail(400, 'Invalid role.');
    if (rowId === user.id && (!row.isActive || row.role !== user.role)) fail(400, 'You cannot deactivate yourself or change your own role.');
    row.email = safeText(row.email).toLowerCase(); if (!row.email || db.users.some(u => u.id !== rowId && u.email === row.email)) fail(409, 'This email is unavailable.');
    row.assignedOrgId = user.assignedOrgId;
    if (req.body.password) { if (String(req.body.password).length < 8) fail(400, 'Use a password of at least 8 characters.'); row.passwordHash = passwordHash(req.body.password); }
    if (!row.passwordHash && !old) fail(400, 'A password is required for a new team member.');
  }
  if (table === 'organisations') {
    if (row.invoiceTemplate && !['advanced-gst','luxury','modern','minimal','professional'].includes(row.invoiceTemplate)) fail(400, 'Choose a valid invoice template.');
    if (row.printFormat && !['a4','a5','thermal80','thermal58'].includes(row.printFormat)) fail(400, 'Choose a valid print format.');
    if (row.brandColor && !/^#[0-9a-f]{6}$/i.test(row.brandColor)) fail(400, 'Choose a valid brand colour.');
    if (row.reminders) {
      const days = row.reminders.days;
      if (!Array.isArray(days) || days.length > 10 || days.some((d: any) => !Number.isInteger(d) || d < 0 || d > 90)) fail(400, 'Reminder days must be whole numbers from 0 to 90.');
      row.reminders = { enabled: !!row.reminders.enabled, days: [...new Set(days)].sort((a: any, b: any) => a - b), subject: safeText(row.reminders.subject, 200), body: safeText(row.reminders.body, 3000) };
    }
  }
  if (table === 'customers' && !safeText(row.customerName)) fail(400, 'Customer name is required.');
  if (table === 'customers') {
    for (const key of ['creditLimit', 'paymentTerms']) if (row[key] !== undefined && (!Number.isFinite(Number(row[key])) || row[key] < 0 || (key === 'paymentTerms' && row[key] > 365))) fail(400, 'Enter a valid credit limit and payment terms from 0 to 365 days.');
    if (row.priceTier && !['standard', 'wholesale'].includes(row.priceTier)) fail(400, 'Choose a valid price tier.');
    if (!manager(user) && ['creditLimit', 'paymentTerms', 'priceTier'].some(key => row[key] !== old?.[key])) fail(403, 'Manager access is required to change customer credit and pricing terms.');
  }
  if (table === 'products' && (!safeText(row.productName) || !Number.isFinite(Number(row.defaultRate)) || Number(row.defaultRate) < 0)) fail(400, 'Enter a product name and a valid rate.');
  if (table === 'products') {
    if (old?.trackingMode && old.trackingMode !== 'none' && !row.trackStock) fail(409, 'Batch/serial tracking requires stock tracking to remain enabled.');
    if (!Number.isFinite(Number(row.gstRate)) || row.gstRate < 0 || row.gstRate > 100) fail(400, 'Enter a valid GST rate.');
    if (Number(row.gstRate) > 0 && !/^\d{4,8}$/.test(row.hsnSac || '')) fail(400, 'Enter a 4 to 8 digit HSN or SAC for a taxable product.');
    for (const key of ['defaultRate', 'wholesaleRate', 'unitCost', 'openingStock', 'reorderLevel']) if (row[key] !== undefined && (!Number.isFinite(Number(row[key])) || Number(row[key]) < 0)) fail(400, 'Product prices, cost and quantities cannot be negative.');
    for (const key of ['sku', 'barcode']) if (row[key] && db.products.some(p => p.orgId === row.orgId && p.id !== row.id && p[key] === row[key])) fail(409, `This ${key} already belongs to another product.`);
    if (!manager(user) && ['trackStock', 'openingStock', 'reorderLevel', 'wholesaleRate'].some(key => row[key] !== old?.[key])) fail(403, 'Manager access is required to change stock and pricing controls.');
    if (old?.stockTrackedFrom && Number(row.openingStock || 0) !== Number(old.openingStock || 0)) fail(409, 'Opening stock is fixed after tracking starts. Use a stock adjustment with a reason.');
    if (row.trackStock && !old?.stockTrackedFrom) row.stockTrackedFrom = now();
  }
  if (table === 'expenses' && (!Number.isFinite(Number(row.amount)) || Number(row.amount) < 0)) fail(400, 'Enter a valid expense amount.');
  if (table === 'invoices') {
    if (req.body.offlineDraft === true) {
      if (old) { if (old.offlineRequestId === rowId) return res.json(old); fail(409, 'A server document already uses this ID. Review it before removing the device copy.'); }
      if (!db.customers.some(c => c.id === row.customerId && own(c, user))) fail(409, 'Choose an existing workspace customer before syncing this draft.');
      row.invoiceNo = nextNumber(orgOf(user)!); row.offlineRequestId = rowId; row.offlineSourceNo = safeText(req.body.invoiceNo); row.status = 'Pending'; row.amountPaid = 0; row.paymentDate = undefined; row.paymentMode = undefined; row.transactionRef = undefined;
    }
    if (!['invoice', 'receipt', 'purchase_order', 'proforma', undefined].includes(row.type)) fail(400, 'Invalid document type.');
    for (const key of ['invoiceDate', 'dueDate']) if (!/^\d{4}-\d{2}-\d{2}$/.test(row[key] || '') || !Number.isFinite(Date.parse(`${row[key]}T12:00:00Z`))) fail(400, 'Enter valid invoice and due dates.');
    if (!safeText(row.invoiceNo) || !row.customerDetails?.customerName || !Array.isArray(row.items) || !row.items.length || !Number.isFinite(row.grandTotal) || row.grandTotal < 0) fail(400, 'Invoice number, customer, line items, and a valid total are required.');
    if (db.invoices.some(i => i.orgId === user.assignedOrgId && i.id !== rowId && i.invoiceNo === row.invoiceNo)) fail(409, 'This invoice number already exists.');
    if (!['Paid', 'Pending', 'Partially Paid', 'Cancelled'].includes(row.status)) fail(400, 'Invalid payment status.');
    if (row.amountPaid < 0 || row.amountPaid > row.grandTotal) fail(400, 'Payment amount must be between zero and the invoice total.');
    if (row.items.some((i: Row) => !Number.isFinite(i.total) || i.total < 0)) fail(400, 'Invalid line item totals.');
    const sum = row.items.reduce((total: number, item: Row) => total + item.total, 0) + (row.roundOff || 0);
    if (Math.abs(sum - row.grandTotal) > 1) fail(400, 'Invoice total does not match the line items.');
    row.workflow = old?.workflow || (orgOf(user)?.approvalRequired || req.body.offlineDraft === true ? 'draft' : 'approved');
    if (row.status === 'Paid') row.amountPaid = row.grandTotal;
    if (['approved', 'sent'].includes(old?.workflow) && orgOf(user)?.approvalRequired && ['invoiceNo', 'invoiceDate', 'dueDate', 'customerDetails', 'items', 'grandTotal', 'notes'].some(key => JSON.stringify(old?.[key]) !== JSON.stringify(row[key]))) row.workflow = 'draft';
    assertCommerceInvoice(db, row, old, fail);
    if (db.bank_transactions.some(t => t.invoiceId === row.id && t.status === 'matched') && (row.status === 'Cancelled' || Number(row.amountPaid || 0) < Number(old?.amountPaid || 0))) fail(409, 'Unmatch statement receipts before cancelling this invoice or reducing its received amount.');
    syncPaymentHistory(db, row, old, user.name, id, now);
    event(row, old ? old.status !== row.status ? 'payment_recorded' : 'updated' : 'created', old ? old.status !== row.status ? `Payment status changed to ${row.status}` : 'Invoice details updated' : 'Invoice created', user.name);
  }
  if (old) Object.assign(old, row); else db[table].unshift(row);
  audit(user, `${old ? 'Updated' : 'Created'} ${table === 'invoices' ? row.invoiceNo : table === 'users' ? row.name : table}`); persist(); res.json(table === 'users' ? publicUser(row) : row);
}));
workspaceRouter.delete('/data/:table/:id', route((req, res) => {
  const { table, id: rowId } = req.params; const user = req.user;
  if (!fields[table] || !manager(user) || table === 'organisations') fail(403, 'You cannot delete this record.');
  if (table === 'users' && (!admin(user) || rowId === user.id)) fail(403, 'You cannot delete this user.');
  const row = db[table].find(r => r.id === rowId && (table === 'users' ? r.assignedOrgId === user.assignedOrgId : own(r, user))); if (!row) fail(404, 'Record not found.');
  if (table === 'invoices') {
    if (db.payment_entries.some(p => p.invoiceId === row.id && p.orgId === row.orgId)) fail(409, 'This invoice has a receipt history. Keep it for your accounting records.');
    if (row.creditAmount) fail(409, 'Invoices with credit notes must remain in the ledger.');
    assertCommerceInvoice(db, { ...row, status: 'Cancelled' }, row, fail);
  }
  if (table === 'products' && (db.stock_batches.some(b => b.productId === row.id) || db.stock_serials.some(s => s.productId === row.id) || db.stock_transfers.some(t => t.productId === row.id) || db.invoices.some(i => own(i, user) && i.items?.some((item: Row) => item.productId === row.id)) || db.stock_adjustments.some(a => a.productId === row.id))) fail(409, 'This product has a stock or document history. Keep it for your records.');
  if (table === 'customers' && db.invoices.some(i => own(i, user) && i.customerId === row.id)) fail(409, 'This customer has documents. Keep the customer for your ledger records.');
  db[table] = db[table].filter(r => r.id !== rowId); audit(user, `Deleted ${table} record ${rowId}`); persist(); res.json({ ok: true });
}));
workspaceRouter.post('/invoices/:id/workflow', route((req, res) => {
  const invoice = invoiceOf(req.params.id, req.user); const action = req.body.action;
  if (!editor(req.user) || (req.user.role === 'staff' && invoice.createdBy !== req.user.name)) fail(403, 'You cannot change this invoice.');
  let workflow: string;
  if (action === 'submit' && invoice.workflow === 'draft') workflow = 'review';
  else if (action === 'approve' && manager(req.user) && invoice.workflow === 'review') workflow = 'approved';
  else if (action === 'return' && manager(req.user) && invoice.workflow === 'review') workflow = 'draft';
  else fail(400, 'This workflow transition is not allowed.');
  assertCommerceInvoice(db, { ...invoice, workflow }, invoice, fail);
  invoice.workflow = workflow;
  event(invoice, invoice.workflow, safeText(req.body.comment) || `Invoice moved to ${invoice.workflow}`, req.user.name); persist(); res.json(invoice);
}));
workspaceRouter.post('/invoices/:id/comment', route((req, res) => { const invoice = invoiceOf(req.params.id, req.user); if (!editor(req.user) || !safeText(req.body.comment)) fail(400, 'Enter a comment.'); event(invoice, 'comment', safeText(req.body.comment, 2000), req.user.name); persist(); res.json({ ok: true }); }));
function createPortal(invoice: Row) { const token = randomBytes(32).toString('hex'); db.portal_tokens.push({ tokenHash: hash(token), invoiceId: invoice.id, orgId: invoice.orgId, expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString() }); return token; }
workspaceRouter.post('/invoices/:id/portal-link', route((req, res) => { const invoice = invoiceOf(req.params.id, req.user); if (!editor(req.user)) fail(403, 'Read-only access.'); if (['draft', 'review'].includes(invoice.workflow)) fail(409, 'Approve the invoice before sharing.'); const token = createPortal(invoice); event(invoice, 'link_created', 'Secure link created; expires in 7 days', req.user.name); persist(); res.json({ path: `/?portal=${token}` }); }));
workspaceRouter.post('/invoices/:id/convert', route((req, res) => {
  const source = invoiceOf(req.params.id, req.user); if (!editor(req.user) || source.type !== 'proforma') fail(403, 'Only estimates can be converted.');
  const existing = db.invoices.find(i => i.estimateSourceId === source.id); if (existing) return res.json(existing);
  const invoice: Row = { ...source, id: id(), type: 'invoice', invoiceNo: nextNumber(orgOf(req.user)), createdAt: now(), invoiceDate: businessDate(), status: 'Pending', amountPaid: 0, workflow: orgOf(req.user)?.approvalRequired ? 'draft' : 'approved', estimateSourceId: source.id };
  delete invoice.paymentLink; delete invoice.paymentLinkId; delete invoice.creditAmount;
  assertCommerceInvoice(db, invoice, undefined, fail);
  db.invoices.unshift(invoice); event(invoice, 'created', `Converted from ${source.invoiceNo}`, req.user.name); persist(); res.json(invoice);
}));
async function sendEmail(to: string, subject: string, text: string, key: string) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) fail(503, 'Email is not connected. Configure RESEND_API_KEY and EMAIL_FROM on the server.');
  const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }), signal: AbortSignal.timeout(15000) });
  if (!response.ok) fail(502, 'The email provider rejected this message. Check your sender domain and service configuration.');
  return response.json() as Promise<Row>;
}
async function sendInvoice(invoice: Row, user: Row, kind: string, key: string = id()) {
  const org = db.organisations.find(o => o.id === invoice.orgId);
  if (org?.demo) fail(409, 'Email delivery is disabled in the sample workspace.');
  if (!['approved', 'sent'].includes(invoice.workflow)) fail(409, 'Approve this invoice before sending it.');
  if (kind === 'reminder' && balance(invoice) <= 0) fail(409, 'This invoice has no outstanding balance.');
  if (!invoice.customerDetails?.email) fail(400, 'Add a customer email address first.');
  if (!process.env.APP_URL || process.env.APP_URL.startsWith('MY_')) fail(503, 'Configure APP_URL before sending secure invoice links.');
  const token = createPortal(invoice); const link = `${process.env.APP_URL.replace(/\/$/, '')}/?portal=${token}`;
  const template = (value: string) => value.replaceAll('{invoice}', invoice.invoiceNo).replaceAll('{customer}', invoice.customerDetails.customerName).replaceAll('{balance}', `INR ${balance(invoice).toFixed(2)}`).replaceAll('{link}', link);
  const subject = kind === 'reminder' ? template(org?.reminders?.subject || 'Payment reminder: {invoice}') : `Invoice ${invoice.invoiceNo} from ${org?.name}`;
  const text = kind === 'reminder' ? template(org?.reminders?.body || 'Please review your outstanding invoice: {link}') : `Hello ${invoice.customerDetails.customerName},\n\nView invoice ${invoice.invoiceNo} and payment details here: ${link}\n\n${org?.name}`;
  const message = { id: key, orgId: invoice.orgId, invoiceId: invoice.id, recipient: invoice.customerDetails.email, kind, status: 'sending', createdAt: now(), subject, text } as Row;
  const previous = db.messages.find(m => m.id === key); if (previous?.status === 'accepted') return previous;
  if (!previous) db.messages.unshift(message); persist();
  try { const result = await sendEmail(invoice.customerDetails.email, previous?.subject || subject, previous?.text || text, key); Object.assign(previous || message, { status: 'accepted', providerId: result.id }); invoice.workflow = 'sent'; event(invoice, kind === 'reminder' ? 'reminder_sent' : 'sent', 'Email accepted by provider; delivery is not yet confirmed', user.name); persist(); return previous || message; }
  catch (error: any) { Object.assign(previous || message, { status: 'failed', error: error.message }); persist(); throw error; }
}
workspaceRouter.post('/invoices/:id/send', route(async (req, res) => { const invoice = invoiceOf(req.params.id, req.user); if (!editor(req.user)) fail(403, 'Read-only access.'); res.json(await sendInvoice(invoice, req.user, req.body.kind === 'reminder' ? 'reminder' : 'invoice')); }));
const paymentLocks = new Map<string, Promise<Row>>();
async function paymentLink(invoice: Row): Promise<Row> {
  if (paymentLocks.has(invoice.id)) return paymentLocks.get(invoice.id)!;
  const task = (async () => {
    const config = paymentConfig(invoice.orgId);
    if (!config) fail(503, 'Payments are not connected for this workspace. Configure its merchant keys and webhook secret on the server.');
    if (invoice.type === 'proforma' || ['draft', 'review'].includes(invoice.workflow) || balance(invoice) <= 0) fail(409, 'This invoice is not available for payment.');
    const amount = Math.round(balance(invoice) * 100);
    if (invoice.paymentLink && invoice.paymentLinkAmount === amount) return { url: invoice.paymentLink };
    const response = await fetch('https://api.razorpay.com/v1/payment_links', { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, currency: 'INR', accept_partial: false, reference_id: `${invoice.id.slice(0, 25)}-${Date.now()}`, description: `Invoice ${invoice.invoiceNo}`, notify: { sms: false, email: false }, notes: { invoice_id: invoice.id } }), signal: AbortSignal.timeout(15000) });
    if (!response.ok) fail(502, 'Payment provider could not create a link. Please check the server configuration.');
    const result: any = await response.json(); invoice.paymentLink = result.short_url; invoice.paymentLinkId = result.id; invoice.paymentLinkAmount = amount; event(invoice, 'payment_link', 'Verified payment link created'); persist(); return { url: result.short_url };
  })();
  paymentLocks.set(invoice.id, task); try { return await task; } finally { paymentLocks.delete(invoice.id); }
}
workspaceRouter.post('/invoices/:id/payment-link', route(async (req, res) => { const invoice = invoiceOf(req.params.id, req.user); if (!editor(req.user) || orgOf(req.user)?.demo) fail(409, 'Live payments are disabled for this workspace or role.'); res.json(await paymentLink(invoice)); }));
workspaceRouter.post('/recurring', route((req, res) => {
  const invoice = invoiceOf(req.body.invoiceId, req.user); if (!manager(req.user) || invoice.type !== 'invoice') fail(403, 'Choose a sales invoice and use a manager account.');
  if (![1, 3, 12].includes(Number(req.body.intervalMonths)) || !/^\d{4}-\d{2}-\d{2}$/.test(req.body.nextDate || '')) fail(400, 'Choose a valid frequency and next invoice date.');
  const schedule = { id: id(), orgId: req.user.assignedOrgId, invoiceId: invoice.id, invoiceName: invoice.invoiceNo, customerName: invoice.customerDetails.customerName, intervalMonths: Number(req.body.intervalMonths), nextDate: req.body.nextDate, anchorDay: Number(req.body.nextDate.slice(-2)), active: true, requireApproval: req.body.requireApproval !== false, createdBy: req.user.name };
  db.recurring.push(schedule); event(invoice, 'recurring', 'Recurring schedule created', req.user.name); persist(); res.status(201).json(schedule);
}));
workspaceRouter.patch('/recurring/:id', route((req, res) => { if (!manager(req.user)) fail(403, 'Manager access required.'); const schedule = db.recurring.find(r => r.id === req.params.id && own(r, req.user)); if (!schedule) fail(404, 'Schedule not found.'); schedule.active = !!req.body.active; persist(); res.json(schedule); }));
function advanceDate(date: string, months: number, day: number) { const value = new Date(`${date}T12:00:00Z`); value.setUTCDate(1); value.setUTCMonth(value.getUTCMonth() + months); const lastDay = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0)).getUTCDate(); value.setUTCDate(Math.min(day, lastDay)); return value.toISOString().slice(0, 10); }
let jobsBusy = false;
export async function runWorkspaceJobs() {
  if (jobsBusy) return; jobsBusy = true;
  try {
    for (const schedule of db.recurring.filter(s => s.active)) {
      const org = db.organisations.find(o => o.id === schedule.orgId); const source = db.invoices.find(i => i.id === schedule.invoiceId && i.orgId === schedule.orgId);
      if (!org?.isActive || !source) continue;
      // Limit catch-up per pass to prevent long blocking work after extended downtime.
      let count = 0;
      while (schedule.nextDate <= businessDate() && count++ < 12) {
        const occurrence = `${schedule.id}:${schedule.nextDate}`;
        if (!db.invoices.some(i => i.recurringOccurrence === occurrence)) {
          const due = new Date(`${schedule.nextDate}T12:00:00Z`); due.setUTCDate(due.getUTCDate() + 14);
          const invoice = { ...source, id: id(), invoiceNo: nextNumber(org), invoiceDate: schedule.nextDate, dueDate: due.toISOString().slice(0, 10), createdAt: now(), status: 'Pending', amountPaid: 0, workflow: schedule.requireApproval || org.approvalRequired ? 'draft' : 'approved', recurringSourceId: schedule.id, recurringOccurrence: occurrence };
          for (const key of ['paymentLink', 'paymentLinkId', 'paymentLinkAmount', 'paymentDate', 'paymentMode', 'transactionRef', 'reminderSentDate', 'acceptedAt', 'creditAmount']) delete invoice[key];
          try { assertCommerceInvoice(db, invoice, undefined, fail); }
          catch { invoice.workflow = 'draft'; }
          db.invoices.unshift(invoice); event(invoice, 'created', `Generated from recurring schedule ${source.invoiceNo}`);
        }
        schedule.nextDate = advanceDate(schedule.nextDate, schedule.intervalMonths, schedule.anchorDay); persist();
      }
    }
    if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.APP_URL) {
      for (const invoice of db.invoices.filter(i => i.type === 'invoice' && balance(i) > 0 && ['approved', 'sent'].includes(i.workflow))) {
        const org = db.organisations.find(o => o.id === invoice.orgId); if (!org?.isActive || org.demo || !org.reminders?.enabled || !invoice.customerDetails?.email) continue;
        const days = Math.floor((Date.parse(`${businessDate()}T00:00:00Z`) - Date.parse(`${invoice.dueDate}T00:00:00Z`)) / 86400_000);
        // One reminder per day; skip missed historical reminders rather than sending a burst.
        const milestone = [...org.reminders.days].sort((a, b) => b - a).find(d => days >= d);
        if (milestone === undefined) continue;
        const key = `reminder-${invoice.id}-${invoice.dueDate}-${milestone}`;
        if (db.messages.some(m => m.invoiceId === invoice.id && m.kind === 'reminder' && m.status === 'accepted' && m.createdAt.slice(0, 10) === now().slice(0, 10))) continue;
        if (!db.messages.some(m => m.id === key && m.status === 'accepted')) { try { await sendInvoice(invoice, { name: 'Scheduled reminder' }, 'reminder', key); } catch { /* Persisted as failed for review and retry. */ } }
      }
    }
  } finally { jobsBusy = false; }
}
workspaceRouter.post('/jobs/run', route(async (req, res) => { if (!manager(req.user)) fail(403, 'Manager access required.'); await runWorkspaceJobs(); res.json({ ok: true }); }));
workspaceRouter.use((error: any, req: any, res: any, next: any) => { if (res.headersSent) return next(error); if (!error.status) console.error('Workspace error:', error.message); res.status(error.status || 500).json({ error: error.status ? error.message : 'The server could not complete this request. Please try again.' }); });



