import { invoiceTemplates, effectivePrintFormat } from '../shared/invoiceTemplates';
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
import { gstCollections, migrateGSTCollections, gstRecordLocked, validGSTIN, gstRegistration } from '../shared/gst';
import { gstRouter, supplyTypes } from './gst/router';
import { billingCollections, initializeBilling, startTrial, subscriptionQuote, subscriptionState } from '../shared/subscriptions';
import { enforceBilling, subscriptionService } from './subscriptions';
import { integrationRouter } from './integrations';
import { createRecoveryBundle, recoveryBundles, verifyRecoveryBundle } from './recovery';
import { isOperator,assertOperatorAccounts } from './productionConfig';
import { runtimeError, logEvent } from './productionHttp';
import { isDraining } from './lifecycle';
import Decimal from 'decimal.js';
import { premiumService } from './premium';
import {enterpriseService} from './enterprise';
import {enterpriseAuth} from './enterpriseAuth';
import {enterpriseCollections,branchOf,branchAccess,restrictedBranches,visibleBranch,selectedBranch,needsAutomationApproval} from '../shared/enterprise';
import { premiumCollections,openPeriod,approvalPolicy,approvalStep,decimalMoney,validDate } from '../shared/premium';
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: '.env.local', quiet: true });
  dotenv.config({ quiet: true });
}

type Row = Record<string, any>;
type Database = Record<string, Row[]>;
const tables = ['organisations', 'users', 'customers', 'products', 'invoices', 'expenses', 'audit_logs', 'events', 'recurring', 'messages', 'portal_tokens', 'sessions', 'webhooks', 'reset_tokens', 'stock_adjustments', 'credit_notes', 'payment_entries', 'bank_transactions', 'reconciliation_events', 'warehouses', 'stock_batches', 'stock_serials', 'stock_transfers', 'store_settings', 'store_orders', 'loyalty_settings', 'loyalty_entries', 'loyalty_rewards', 'refund_entries'];
const dataDir = process.env.INVOZIO_DATA_DIR || path.resolve('.data');
export const workspaceStorage = new WorkspaceStorage(dataDir, process.env.INVOZIO_STORAGE);
const db: Database = workspaceStorage.load();
tables.push('invoice_number_history','integration_checks',...premiumCollections,...enterpriseCollections);
for (const table of tables) db[table] ||= [];
const gstMigrationNeeded = migrateGSTCollections(db, new Date().toISOString());
const billingMigrationNeeded = initializeBilling(db, new Date().toISOString());
tables.push(...gstCollections);
tables.push(...billingCollections);
if (gstMigrationNeeded || billingMigrationNeeded) {
  if (workspaceStorage.mode === 'sqlite') workspaceStorage.backup(true);
  workspaceStorage.save(db);
}
export const validateWorkspaceOperators=(ids:string[])=>{assertOperatorAccounts(db,ids);for(const user of db.users.filter(u=>u.mfaEnabled))premium.vault.open(user.mfaSecret);for(const endpoint of db.api_endpoints.filter(e=>!e.revokedAt))premium.vault.open(endpoint.secret);};
let failedWrites = 0;
const persist = () => {
  try { syncLoyalty(db, id, now); if(typeof enterprise!=='undefined')enterprise.syncLedger(); if(typeof premium!=='undefined')premium.captureChanges(); workspaceStorage.save(db); }
  catch (error) { failedWrites++; const saved = workspaceStorage.load(); for (const table of tables) db[table] = saved[table] || []; throw error; }
};
const id = () => randomUUID();
const now = () => new Date().toISOString();
const businessDate = (date = new Date()) => date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const passwordHash = (password: string) => { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`; };
const passwordMatches = (password: string, encoded: string) => { try { const [salt, digest] = encoded.split(':'); return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(digest, 'hex')); } catch { return false; } };
const publicUser = (user: Row) => ({...Object.fromEntries(Object.entries(user).filter(([key])=>!['passwordHash','password'].includes(key)&&(!key.startsWith('mfa')||key==='mfaEnabled'))),branchRestricted:restrictedBranches(db,user),...(user.currentBranchId?{currentBranchId:user.currentBranchId}:{})});
const safeOrg = (org: Row) => { const { ...safe } = org; return safe; };
const safeText = (value: any, max = 500) => String(value || '').trim().slice(0, max);
const fail = (status: number, message: string): never => { throw Object.assign(new Error(message), { status }); };
const admin = (user: Row) => ['org_admin', 'super_admin'].includes(user.role);
const editor = (user: Row) => !['viewer','accountant'].includes(user.role);
const manager = (user: Row) => ['org_admin', 'super_admin', 'manager'].includes(user.role);
const orgOf = (user: Row) => db.organisations.find(o => o.id === user.assignedOrgId);
const own = (row: Row, user: Row) => row.orgId === user.assignedOrgId;
function canAccessAuthor(invoice: Row, user: Row) {
  if (user.role !== 'staff') return true;
  if (invoice.createdById) return invoice.createdById === user.id;
  // Older invoices only stored a display name. Ambiguous ones require manager review.
  const matches = db.users.filter(u => u.assignedOrgId === invoice.orgId && u.name === invoice.createdBy && u.createdAt && u.createdAt <= invoice.createdAt);
  return matches.length === 1 && matches[0].id === user.id;
}

function revokeAccountAccess(userId: string) {
  db.sessions = db.sessions.filter(session => session.userId !== userId);
  db.reset_tokens = db.reset_tokens.filter(token => token.userId !== userId);
}

const invoiceOf = (invoiceId: string, user: Row) => { const invoice = db.invoices.find(i => i.id === invoiceId && visibleBranch(db,user,i) && canAccessAuthor(i, user)); if (!invoice) fail(404, 'Invoice not found.'); return invoice; };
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
const sessionUser = (req: any) => { const token=cookie(req),session=token&&db.sessions.find(s=>s.tokenHash===hash(token)&&s.expiresAt>now()),user=session&&db.users.find(u=>u.id===session.userId&&u.isActive);if(!user||!orgOf(user)?.isActive||user.mfaEnabled&&!session.mfaVerified)return null;const membership=db.branch_memberships.find(m=>m.orgId===user.assignedOrgId&&m.userId===user.id);let bid=session.branchId||(!restrictedBranches(db,user)?'*':membership?.branchIds[0]||'__none__');if(bid!=='*'&&!branchAccess(db,user,bid)||bid==='*'&&restrictedBranches(db,user))bid=membership?.branchIds[0]||'__none__';return new Proxy(user,{get(target,key){return key==='currentBranchId'?bid:target[key as string];},set(target,key,value){if(key==='currentBranchId')return false;target[key as string]=value;return true;}}); };
const openSession = (res: any, user: Row,authInfo:Row={}) => {
  const token = randomBytes(32).toString('hex');
  db.sessions = db.sessions.filter(s => s.expiresAt > now());
  const previous=db.sessions.filter(s=>s.userId===user.id);if(previous.length>=20){const keep=new Set(previous.slice(-19));db.sessions=db.sessions.filter(s=>s.userId!==user.id||keep.has(s));}
  db.sessions.push({ ...authInfo,tokenHash: hash(token), userId: user.id, mfaVerified:!!user.mfaEnabled, createdAt:now(), expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString() });
  res.cookie('invozio_session', token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 12 * 3600_000 }); persist();
};
const defaults = (name: string, email: string) => ({ id: id(), name, email, gstin: '', pan: '', address: '', phone: '', accountName: '', accountNumber: '', ifsc: '', accountType: 'Current', bankName: '', upiId: '', invoicePrefix: 'INV', receiptPrefix: 'REC', purchaseOrderPrefix: 'PUR', financialYear: fiscalYear(), isActive: true, plan: 'advanced', brandColor: '#635bff', invoiceTemplate: 'modern', reminders: { enabled: false, days: [1, 3, 7], subject: 'Payment reminder: {invoice}', body: 'Hi {customer}, your invoice {invoice} has an outstanding balance of {balance}. Please review your invoice here: {link}' } });
function fiscalYear(date = businessDate()) {
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${year}-${String(year + 1).slice(2)}`;
}
function nextNumber(org: Row, prefix = org.invoicePrefix || 'INV', year = org.financialYear || fiscalYear()) {
  const start = `${prefix}/${year}/`.toUpperCase();
  const highest = [...db.invoices, ...db.invoice_number_history].reduce((max, row) => {
    if (row.orgId !== org.id || !String(row.invoiceNo).toUpperCase().startsWith(start)) return max;
    return Math.max(max, Number(row.invoiceNo.slice(start.length)) || 0);
  }, 0);
  return `${prefix}/${year}/${String(highest + 1).padStart(3, '0')}`;
}
function rememberInvoiceNumber(invoice: Row) {
  if (!invoice.invoiceNo) return;
  db.invoice_number_history.push({ id: id(), orgId: invoice.orgId, invoiceNo: invoice.invoiceNo });
}
function demoWorkspace() {
  // The demo is a disposable, separate tenant. No real business information is seeded.
  const org = defaults('Acme Design Studio', `demo-${id().slice(0, 8)}@example.test`);
  Object.assign(org, { address: 'Demo workspace · Bengaluru', accountName: 'Acme Design Studio', plan: 'enterprise', demo: true });
  const user = { id: id(), name: 'Alex Morgan', email: org.email, mobile: '', role: 'org_admin', assignedOrgId: org.id, isActive: true, demo: true };
  db.organisations.push(org); db.users.push(user);
  initializeBilling(db, now());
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
const billing = subscriptionService({ db, id, now, persist, fail, manager, audit, nextNumber, event });
const route = (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) => Promise.resolve().then(() => fn(req, res)).catch(next);
// The service is initialized before requests. A var avoids the startup receipt-migration TDZ.
var premium = premiumService({db,id,now,persist,fail,manager,audit,invoiceOf,event,dataDir,passwordMatches,cookie,createDraft:createPremiumDraft,paymentLink});
var enterprise=enterpriseService({db,id,now,persist,fail,manager,audit,invoiceOf,event,cookie,isOperator,createDraft:createPremiumDraft});
var identity=enterpriseAuth({db,id,now,persist,fail,audit,passwordMatches,passwordHash,cookie,openSession,publicUser,verifyFactor:premium.verifyFactor,vault:premium.vault,isOperator});
function createPremiumDraft(input:Row,user:Row):Row {
  const customer=db.customers.find(c=>c.id===input.customerId&&own(c,user));if(!customer)fail(400,'Choose a customer in this workspace.');
  let bid:string;try{bid=selectedBranch(db,user,input.branchId);}catch(e:any){fail(403,e.message);}
  const date=businessDate(),due=input.dueDate||date;if(!validDate(due))fail(400,'Choose a valid due date.');openPeriod(db,user.assignedOrgId,date,fail);
  if(!Array.isArray(input.items)||!input.items.length||input.items.length>100)fail(400,'Provide one to 100 invoice lines.');
  const issuer=orgOf(user)!,interstate=!!(issuer.gstin&&customer.gstin&&issuer.gstin.slice(0,2)!==customer.gstin.slice(0,2));
  const items=input.items.map((line:Row)=>{const product=line.productId&&db.products.find(p=>p.id===line.productId&&own(p,user));if(line.productId&&!product)fail(400,'Product not found in this workspace.');const name=safeText(product?.productName||line.productName),hsn=safeText(product?.hsnSac||line.hsnSac,8),quantity=Number(line.quantity),rate=Number(line.rate??product?.defaultRate),gstRate=Number(product?.gstRate??line.gstRate??0);if(!name||!Number.isFinite(quantity)||quantity<=0||quantity>1e8||!Number.isFinite(rate)||rate<0||rate>1e10||![0,5,12,18,28].includes(gstRate)||gstRate>0&&!/^\d{4,8}$/.test(hsn))fail(400,'Provide valid product names, positive quantities, pretax rates and HSN/SAC codes.');const amount=decimalMoney(new Decimal(quantity).mul(rate)),tax=decimalMoney(new Decimal(amount).mul(gstRate).div(100)),cgst=interstate?0:decimalMoney(new Decimal(tax).div(2));return {id:id(),...(product?{productId:product.id}:{}),productName:name,hsnSac:hsn,quantity,rate,gstRate,amount,cgst,sgst:interstate?0:decimalMoney(tax-cgst),igst:interstate?tax:0,total:decimalMoney(amount+tax),unitCost:product?.unitCost||0};});
  const sum=(key:string)=>decimalMoney(items.reduce((s:number,i:Row)=>s+i[key],0));
  const branchPrefix=bid==='main'?issuer.invoicePrefix:(issuer.invoicePrefix||'INV')+'/'+db.branches.find(b=>b.id===bid)?.code;
  const row:Row={id:id(),orgId:user.assignedOrgId,branchId:bid,customerId:customer.id,customerDetails:{...customer},invoiceNo:nextNumber(issuer,branchPrefix),invoiceDate:date,dueDate:due,items,subtotal:sum('amount'),cgstTotal:sum('cgst'),sgstTotal:sum('sgst'),igstTotal:sum('igst'),grandTotal:sum('total'),roundOff:0,status:'Pending',amountPaid:0,type:'invoice',workflow:'draft',countryOfSupply:'India',placeOfSupply:interstate?`Supply (${customer.gstin.slice(0,2)})`:`Supply (${issuer.gstin?.slice(0,2)||'29'})`,notes:safeText(input.notes,2000),createdAt:now(),createdBy:user.name,createdById:user.id};
  if(input.projectId){const p=db.projects.find(p=>p.id===input.projectId&&own(p,user)&&p.customerId===customer.id);if(!p)fail(400,'Choose a valid project for this customer.');row.projectId=p.id;}if(input.milestoneId)row.milestoneId=input.milestoneId;
  if(bid!=='main'){const wid=db.branches.find(b=>b.id===bid)?.warehouseId;row.items=row.items.map((i:Row)=>({...i,warehouseId:wid}));}
  assertCommerceInvoice(db,row,undefined,fail);return row;
}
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
workspaceRouter.post('/webhooks/subscriptions/razorpay', express.raw({ type: 'application/json', limit: '1mb' }), billing.webhook);
workspaceRouter.use(express.json({ limit: '15mb' }));
workspaceRouter.use(identity.publicRouter);
workspaceRouter.use('/scim/v2',identity.scimRouter);
workspaceRouter.get('/health', (req, res) => res.json({ status: 'ok', service: 'Invozio', timestamp: now() }));
workspaceRouter.get('/session', route((req, res) => { const user = sessionUser(req); res.json({ user: user ? publicUser(user) : null, demoAvailable: process.env.NODE_ENV !== 'production' && process.env.INVOZIO_DEMO !== 'false' }); }));
workspaceRouter.post('/auth/demo', route((req, res) => { if (process.env.NODE_ENV === 'production' || process.env.INVOZIO_DEMO === 'false') fail(404, 'Demo is unavailable.'); const user = demoWorkspace(); openSession(res, user); res.json({ user: publicUser(user) }); }));
workspaceRouter.post('/auth/login', route((req, res) => {
  const key = req.ip || 'local'; const limit = failures.get(key); if (limit && limit.until > Date.now() && limit.count >= 8) fail(429, 'Too many sign-in attempts. Try again in 15 minutes.');
  const email = safeText(req.body.email).toLowerCase();
  if(String(req.body.password||'').length>200)fail(400,'Password exceeds the supported length.');
  const user = db.users.find(u => !u.demo && (u.email === email || u.mobile === email));
  const verified=passwordMatches(String(req.body.password||''),user?.passwordHash||('00112233445566778899aabbccddeeff:'+ '00'.repeat(64)))&&!user?.ssoOnly;
  const factorVerified=!!(user&&verified&&user.isActive&&orgOf(user)?.isActive&&(!user.mfaEnabled||premium.verifyFactor(user,safeText(req.body.code,50))));
  if (!factorVerified) {
    if(failures.size>=10000&&!failures.has(key)){for(const[k,v]of failures)if(v.until<=Date.now())failures.delete(k);if(failures.size>=10000)fail(429,'Sign-in capacity reached. Retry later.');}
    failures.set(key, { count: limit && limit.until > Date.now() ? limit.count + 1 : 1, until: Date.now() + 900_000 }); fail(401, 'Sign-in details or authenticator code are incorrect, or this account is inactive.');
  }
  failures.delete(key); audit(user, 'Signed in'); openSession(res, user); res.json({ user: publicUser(user) });
}));
workspaceRouter.post('/auth/signup', route((req, res) => {
  const email = safeText(req.body.email).toLowerCase(); const password = String(req.body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 200 || !safeText(req.body.name) || !safeText(req.body.businessName)) fail(400, 'Enter your name, business name, a valid email, and a password of 8–200 characters.');
  if (db.users.some(u => u.email === email)) fail(409, 'An account already exists for this email.');
  let selection:any; if(req.body.planSelection){try{selection=subscriptionQuote(req.body.planSelection.planId,req.body.planSelection.cycle);}catch{fail(400,'Choose a valid plan and billing period.');}}
  const org = defaults(safeText(req.body.businessName), email);
  const user = { id: id(), assignedOrgId: org.id, name: safeText(req.body.name), email, mobile: safeText(req.body.mobile), passwordHash: passwordHash(password), role: 'org_admin', isActive: true };
  db.organisations.push(org); db.users.push(user); startTrial(db, org.id, now()); if(selection)db.billing_preferences.push({id:org.id,orgId:org.id,planId:selection.id,cycle:selection.cycle,updatedAt:now(),updatedBy:user.name}); audit(user, 'Created workspace'); openSession(res, user); res.status(201).json({ user: publicUser(user) });
}));
workspaceRouter.post('/auth/logout', route((req, res) => { const token = cookie(req); db.sessions = db.sessions.filter(s => s.tokenHash !== hash(token || '')); persist(); res.clearCookie('invozio_session', { path: '/' }); res.json({ ok: true }); }));
workspaceRouter.post('/auth/reset-request', route(async (req, res) => {
  const email = safeText(req.body.email).toLowerCase(); const user = db.users.find(u => u.email === email && !u.demo && !u.ssoOnly);
  db.reset_tokens=db.reset_tokens.filter(t=>t.expiresAt>now());
  if (user && user.isActive && db.reset_tokens.filter(t=>t.userId===user.id).length<3 && process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.APP_URL) {
    const token = randomBytes(32).toString('hex'); db.reset_tokens.push({ tokenHash: hash(token), userId: user.id, expiresAt: new Date(Date.now() + 1800_000).toISOString() }); persist();
    try{await sendEmail(user.email, 'Reset your Invozio password', `Reset your password using this link within 30 minutes: ${process.env.APP_URL}/?reset=${token}`, `reset-${id()}`);}catch{logEvent('password_reset_delivery_failed',{code:'EMAIL_DELIVERY_FAILURE'});}
  }
  res.json({ message: 'If this account exists and email delivery is connected, a reset link will be sent.' });
}));
workspaceRouter.post('/auth/reset', route((req, res) => {
  const token = db.reset_tokens.find(t => t.tokenHash === hash(String(req.body.token || '')) && t.expiresAt > now());
  if (!token || String(req.body.password || '').length < 8 || String(req.body.password||'').length>200) fail(400, 'This reset link is invalid or expired, or the password is too short.');
  const user = db.users.find(u => u.id === token.userId && u.isActive && !u.demo);if(!user||user.ssoOnly)fail(400,'This reset link is invalid or expired.');if(user.mfaEnabled&&!premium.verifyFactor(user,safeText(req.body.code,50)))fail(400,'Enter a current authenticator or unused recovery code to reset this account.'); user.passwordHash = passwordHash(req.body.password); db.reset_tokens = db.reset_tokens.filter(t => t.userId !== user.id); db.sessions = db.sessions.filter(s => s.userId !== user.id); persist(); res.json({ ok: true });
}));
function portalFor(token: string) { const record = db.portal_tokens.find(t => t.tokenHash === hash(token) && t.expiresAt > now()); if (!record) fail(401, 'This secure link has expired or is invalid. Ask the business for a new link.'); const invoice = db.invoices.find(i => i.id === record.invoiceId && i.orgId === record.orgId); if (!invoice) fail(404, 'Invoice not found.'); return invoice; }
workspaceRouter.get('/portal/:token', route((req, res) => { const invoice = portalFor(req.params.token); const org = db.organisations.find(o => o.id === invoice.orgId); if (!db.events.some(e => e.invoiceId === invoice.id && e.type === 'viewed')) { event(invoice, 'viewed', 'Customer opened the secure invoice link', 'Customer'); persist(); } const settings = { businessName: org?.name, logoUrl: org?.logoUrl, brandColor: org?.brandColor, invoiceThemeColor: org?.invoiceThemeColor, invoicePrintConfig: org?.invoicePrintConfig, email: org?.email, phone: org?.phone, address: org?.address, gstin: org?.gstin, pan: org?.pan, contactPerson: org?.contactPerson, tagline: org?.tagline, accountName: org?.accountName, accountNumber: org?.accountNumber, accountType: org?.accountType, bankName: org?.bankName, ifsc: org?.ifsc, upiId: org?.upiId, signatureUrl: org?.signatureUrl, invoiceTemplate: org?.invoiceTemplate, printFormat: org?.printFormat }; res.json({ invoice, settings, paymentConnected: !org?.demo && !!paymentConfig(invoice.orgId), events: db.events.filter(e => e.invoiceId === invoice.id).map(({ type, createdAt }) => ({ type, createdAt })) }); }));
workspaceRouter.post('/portal/:token/accept', route((req, res) => { const invoice = portalFor(req.params.token); if (invoice.type !== 'proforma') fail(400, 'Only estimates can be accepted.'); if (!invoice.acceptedAt) { invoice.acceptedAt = now(); event(invoice, 'accepted', 'Customer accepted the estimate', 'Customer'); persist(); } res.json({ ok: true }); }));
workspaceRouter.post('/portal/:token/payment-link', route(async (req, res) => { const invoice = portalFor(req.params.token); const org = db.organisations.find(o => o.id === invoice.orgId); if (org?.demo) fail(409, 'Live payments are disabled in the demo.'); res.json(await paymentLink(invoice)); }));

const expansionContext = { db, id, now, persist, fail, manager, audit, nextNumber, event };
workspaceRouter.use(publicCommerceRouter(expansionContext));
workspaceRouter.use(premium.publicRouter);
workspaceRouter.use('/v1',premium.apiRouter);
workspaceRouter.use((req: any, res, next) => { req.user = sessionUser(req); if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' }); next(); });
workspaceRouter.use(premium.enrollmentGate);
workspaceRouter.use(identity.privateRouter);
workspaceRouter.use((req:any,_res,next)=>{const readonly=req.user.role==='accountant'&&!['GET','HEAD','OPTIONS'].includes(req.method)&&!/^\/(auth\/|enterprise\/)/.test(req.path);const restricted=restrictedBranches(db,req.user)&&!/^\/(workspace$|session$|auth\/|billing(?:\/|$)|enterprise(?:\/|$)|invoices\/|data\/(invoices|expenses)\/)/.test(req.path);if(readonly||restricted)return next(Object.assign(new Error(readonly?'Accountant access cannot alter operational records. Use correction requests and journal tools.':'This operation requires organization-wide access. Use the branch workspaces available to your account.'),{status:403}));next();});
workspaceRouter.use((req,res,next)=>req.path.startsWith('/auth/mfa')?premium.router(req,res,next):next());
workspaceRouter.use((req:any,_res,next)=>{try{
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  if(req.user.role==='viewer')return next(); // Route handlers return the original permission error before validating input.
  const dates:string[]=[];const scoped=(table:string,rowId:any)=>db[table]?.find(r=>r.id===rowId&&r.orgId===req.user.assignedOrgId);
  const document=req.path.match(/^\/data\/(invoices|expenses)\/([^/]+)$/);
  if(document){const old=scoped(document[1],document[2]);if(old)dates.push(old.invoiceDate||old.date);if(req.method!=='DELETE')dates.push(req.body.invoiceDate||req.body.date||old?.invoiceDate||old?.date);if(req.body.paymentDate)dates.push(req.body.paymentDate);}
  const workflow=req.path.match(/^\/invoices\/([^/]+)\/(workflow|convert)$/);if(workflow){const i=scoped('invoices',workflow[1]);if(i)dates.push(i.invoiceDate);}
  if(/^\/commerce\/(payments|credit-notes|refunds|stock-adjustments)$/.test(req.path)){dates.push(req.body.date);if(req.body.invoiceId){const i=scoped('invoices',req.body.invoiceId);if(i?.fx)fail(409,'Use Currency invoicing to record settlements. Foreign-currency credit notes and refunds require manual accountant review.');}}
  const match=req.path.match(/^\/commerce\/bank-transactions\/([^/]+)\/(match|unmatch)$/);if(match){const t=scoped('bank_transactions',match[1]);if(t){dates.push(t.date);if(match[2]==='unmatch')dates.push(businessDate());const receipt=scoped('payment_entries',req.body.paymentEntryId),i=scoped('invoices',req.body.invoiceId||t.invoiceId||receipt?.invoiceId);if(i?.fx)fail(409,'Currency settlements cannot be recorded or reversed through statement matching.');}}
  if(/^\/operations\/stock-(receipts|transfers)$/.test(req.path))dates.push(req.body.date||businessDate());
  for(const date of dates)openPeriod(db,req.user.assignedOrgId,date,fail);next();
}catch(e){next(e);}});
const sessionId=(s:Row)=>hash('session:'+s.userId+':'+s.tokenHash).slice(0,32);
workspaceRouter.get('/auth/sessions',route((req,res)=>res.json({sessions:db.sessions.filter(s=>s.userId===req.user.id&&s.expiresAt>now()).map(s=>({id:sessionId(s),current:s.tokenHash===hash(cookie(req)||''),createdAt:s.createdAt||null,expiresAt:s.expiresAt}))})));
workspaceRouter.post('/auth/sessions/revoke-others',route((req,res)=>{const current=hash(cookie(req)||''),count=db.sessions.filter(s=>s.userId===req.user.id&&s.tokenHash!==current).length;db.sessions=db.sessions.filter(s=>s.userId!==req.user.id||s.tokenHash===current);audit(req.user,'Revoked other sign-in sessions');persist();res.json({revoked:count});}));
workspaceRouter.delete('/auth/sessions/:id',route((req,res)=>{const target=db.sessions.find(s=>s.userId===req.user.id&&sessionId(s)===req.params.id);if(!target)fail(404,'Session not found.');if(target.tokenHash===hash(cookie(req)||''))fail(409,'Use Sign out to end the current session.');db.sessions=db.sessions.filter(s=>s!==target);audit(req.user,'Revoked a sign-in session');persist();res.json({ok:true});}));
workspaceRouter.use('/billing', billing.router);
workspaceRouter.use(billing.gate);
workspaceRouter.use('/enterprise',enterprise.router);
workspaceRouter.use(premium.router);
workspaceRouter.use('/operations/integrations', integrationRouter(expansionContext));
workspaceRouter.use(['/operations/status','/operations/backup','/operations/recovery'],(req:any,_res,next)=>{if(!isOperator(req.user))return next(Object.assign(new Error('Server diagnostics and backups are restricted to configured operators.'),{status:403}));next();});
workspaceRouter.get('/operations/recovery', route((req,res) => { if(!admin(req.user)) fail(403,'Administrator access required.');res.json({bundles:recoveryBundles(dataDir),restoreMode:'offline-operator',includesOriginals:true}); }));
workspaceRouter.post('/operations/recovery', route(async(req,res) => { if(!admin(req.user)) fail(403,'Administrator access required.');const result=await createRecoveryBundle(workspaceStorage);audit(req.user,'Created a complete recovery bundle including invoice originals');persist();res.status(201).json(result); }));
workspaceRouter.post('/operations/recovery/:id/verify', route(async(req,res) => {if(!admin(req.user)) fail(403,'Administrator access required.');if(!/^recovery-[\w.-]+$/.test(req.params.id)) fail(400,'Choose a server-created recovery bundle.');try{const {manifest,...result}=await verifyRecoveryBundle(path.join(dataDir,'recovery',req.params.id),req.user.assignedOrgId);audit(req.user,'Verified complete recovery bundle integrity');persist();res.json(result);}catch{fail(409,'Recovery verification failed. Check missing or altered database/original files on the server.');}}));
workspaceRouter.use('/commerce', commerceRouter({ db, id, now, persist, fail, manager, audit, invoiceOf, event }));
workspaceRouter.use('/commerce', reconciliationRouter({ db, id, now, persist, fail, manager, audit, invoiceOf, event }));
workspaceRouter.use('/operations', warehouseRouter(expansionContext));
workspaceRouter.use('/operations', retailRouter(expansionContext));
workspaceRouter.use('/gst', gstRouter({ ...expansionContext, dataDir }));
workspaceRouter.get('/operations/status', route((req, res) => { if (!admin(req.user)) fail(403, 'Administrator access required.'); res.json({ runtime:req.app.locals.runtime?.()||null, operator:true, storage: workspaceStorage.status(), uptimeSeconds: Math.floor(process.uptime()), failedWrites, pendingOrders: db.store_orders.filter(o => own(o, req.user) && o.status === 'requested').length, failedEmails: db.messages.filter(m => own(m, req.user) && m.status === 'failed').length }); }));
workspaceRouter.post('/operations/backup', route((req, res) => { if (!admin(req.user)) fail(403, 'Administrator access required.'); const backup = workspaceStorage.backup(); audit(req.user, 'Created an operator database backup'); persist(); res.json(backup); }));
workspaceRouter.get('/workspace', route((req, res) => {
  const user = req.user; const data: Row = {};
  if(orgOf(user)?.mfaRequired&&!user.mfaEnabled)return res.json({user:publicUser(user),data:{organisations:[safeOrg(orgOf(user))],users:[publicUser(user)],invoices:[],customers:[],products:[],expenses:[]},integrations:{},enrollmentRequired:true});
  const allowedInvoices = new Set(db.invoices.filter(i => visibleBranch(db,user,i) && canAccessAuthor(i, user)).map(i => i.id));
  for (const table of ['customers', 'products', 'invoices', 'expenses', 'audit_logs', 'events', 'recurring', 'messages']) data[table] = db[table].filter(r => own(r, user) && (!['invoices','expenses'].includes(table)||visibleBranch(db,user,r)) && (!['events','messages','recurring'].includes(table)||allowedInvoices.has(r.invoiceId)) && (table !== 'audit_logs' || admin(user)) && (user.role !== 'staff' || !['invoices', 'events', 'messages'].includes(table) || allowedInvoices.has(table === 'invoices' ? r.id : r.invoiceId)));
  data.users = admin(user) ? db.users.filter(u => u.assignedOrgId === user.assignedOrgId).map(publicUser) : [publicUser(user)];
  data.inventory = inventorySnapshot(db, user.assignedOrgId);
  const stock = warehouseSnapshot(db, user.assignedOrgId);
  if(restrictedBranches(db,user)||user.currentBranchId&&user.currentBranchId!=='*'){const allowed=new Set(['main',...db.branches.filter(b=>b.orgId===user.assignedOrgId).map(b=>b.id)].filter(bid=>branchAccess(db,user,bid)&&(!user.currentBranchId||user.currentBranchId==='*'||bid===user.currentBranchId)).map(bid=>bid==='main'?'main':db.branches.find(b=>b.id===bid)?.warehouseId));stock.locations=stock.locations.filter(w=>allowed.has(w.id));stock.stock=stock.stock.filter(w=>allowed.has(w.warehouseId)).map(w=>({...w,totalQuantity:undefined}));stock.batches=stock.batches.map(b=>({...b,locations:b.locations.filter((w:Row)=>allowed.has(w.warehouseId)),quantity:b.locations.filter((w:Row)=>allowed.has(w.warehouseId)).reduce((s:number,w:Row)=>s+w.quantity,0)}));stock.serials=stock.serials.filter(s=>allowed.has(s.warehouseId));data.inventory=data.inventory.map((p:Row)=>({...p,quantity:stock.stock.filter(s=>s.productId===p.productId).reduce((n,s)=>n+s.quantity,0)}));}
  data.warehouses = stock.locations; data.warehouse_stock = stock.stock; data.stock_batches = stock.batches; data.stock_serials = stock.serials;
  for (const table of ['stock_transfers','store_settings','store_orders','loyalty_settings','loyalty_entries','loyalty_rewards']) data[table] = manager(user) ? db[table].filter(r => own(r, user)) : [];
  data.credit_notes = user.role !== 'staff' ? db.credit_notes.filter(n => own(n, user) && allowedInvoices.has(n.invoiceId)) : [];
  data.refund_entries = db.refund_entries.filter(r => own(r, user) && allowedInvoices.has(r.invoiceId));
  data.payment_entries = db.payment_entries.filter(p => own(p, user) && allowedInvoices.has(p.invoiceId));
  data.bank_transactions = manager(user) ? db.bank_transactions.filter(t => own(t, user)) : [];
  data.reconciliation_events = manager(user) ? db.reconciliation_events.filter(t => own(t, user)) : [];
  data.organisations = [safeOrg(orgOf(user))]; res.json({ user: publicUser(user), data, integrations: { email: !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM), payments: !!paymentConfig(user.assignedOrgId), paymentWebhooks: !!paymentConfig(user.assignedOrgId), aiExtraction: !!process.env.GEMINI_API_KEY, appUrl: !!process.env.APP_URL && !process.env.APP_URL.startsWith('MY_') } });
}));
const fields: Record<string, string[]> = {
  organisations: ['name', 'tagline', 'contactPerson', 'logoUrl', 'gstin', 'pan', 'address', 'email', 'phone', 'accountName', 'accountNumber', 'ifsc', 'accountType', 'bankName', 'upiId', 'invoicePrefix', 'receiptPrefix', 'purchaseOrderPrefix', 'financialYear', 'termsAndConditions', 'signatureUrl', 'theme', 'compactMode', 'invoiceTemplate', 'invoiceCopies', 'invoicePrintConfig', 'invoiceThemeColor', 'brandColor', 'customFields', 'defaultNotes', 'approvalRequired', 'reminders', 'printFormat'],
  customers: ['customerName', 'address', 'gstin', 'pan', 'contactPerson', 'email', 'phone', 'creditLimit', 'paymentTerms', 'priceTier'],
  products: ['productName', 'hsnSac', 'gstRate', 'unitCost', 'defaultRate', 'sku', 'barcode', 'category', 'unit', 'trackStock', 'openingStock', 'reorderLevel', 'wholesaleRate'],
  invoices: ['invoiceNo', 'poNumber', 'invoiceDate', 'dueDate', 'customerId', 'customerDetails', 'items', 'countryOfSupply', 'placeOfSupply', 'subtotal', 'cgstTotal', 'sgstTotal', 'igstTotal', 'cessTotal', 'roundOff', 'grandTotal', 'status', 'paymentDate', 'paymentMode', 'transactionRef', 'type', 'notes', 'attachmentUrl', 'amountPaid', 'gstRegistrationId', 'gstSupplyType', 'supplierInvoiceNo', 'reverseCharge','projectId'],
  expenses: ['date', 'category', 'amount', 'description', 'paymentMode', 'referenceNo'],
  users: ['name', 'email', 'mobile', 'role', 'isActive'],
};
workspaceRouter.put('/data/:table/:id', route((req, res) => {
  const { table, id: rowId } = req.params; const user = req.user;
  if (!Object.hasOwn(fields, table) || !editor(user)) fail(403, 'You do not have permission to change this data.');
  if (['users', 'organisations'].includes(table) && !admin(user)) fail(403, 'Administrator access is required.');
  const old = db[table].find(r => r.id === rowId);
  if(table==='users'&&process.env.NODE_ENV==='production'&&!isOperator(user)&&(isOperator({id:rowId,role:'org_admin'})||(old&&isOperator(old))))fail(403,'Only a server operator can change an operator account.');
  if (old && (table === 'organisations' ? old.id !== user.assignedOrgId : table === 'users' ? old.assignedOrgId !== user.assignedOrgId : !own(old, user))) fail(403, 'This record belongs to another workspace.');
  if (table === 'organisations' && rowId !== user.assignedOrgId) fail(403, 'This workspace cannot be changed.');
  if (table === 'invoices' && old && !canAccessAuthor(old, user)) fail(403, 'You can only edit your own invoices.');
  const clean = Object.fromEntries(fields[table].filter(key => req.body[key] !== undefined).map(key => [key, req.body[key]]));
  const row: Row = { ...old, ...clean, id: rowId, orgId: user.assignedOrgId, createdBy: old?.createdBy || user.name, createdAt: old?.createdAt || now() };
  if (table === 'users') {
    if (!['org_admin', 'manager', 'staff', 'viewer','accountant'].includes(row.role)) fail(400, 'Invalid role.');
    if (rowId === user.id && (!row.isActive || row.role !== user.role)) fail(400, 'You cannot deactivate yourself or change your own role.');
    row.email = safeText(row.email).toLowerCase(); if (!row.email || db.users.some(u => u.id !== rowId && u.email === row.email)) fail(409, 'This email is unavailable.');
    row.assignedOrgId = user.assignedOrgId;
    if (req.body.password) { if(old?.ssoOnly)fail(409,'Company-managed accounts use identity-provider authentication.');if (String(req.body.password).length < 8 || String(req.body.password).length>200) fail(400, 'Use a password of at least 8 characters.'); row.passwordHash = passwordHash(req.body.password); }
    if (!row.passwordHash && !old) fail(400, 'A password is required for a new team member.');
  }
  if (table === 'organisations') {
    if (row.gstin && row.gstin !== old?.gstin && !validGSTIN(row.gstin)) fail(400, 'GSTIN format or checksum is invalid.');
    if (row.gstin !== old?.gstin && db.gst_returns.some(r => r.orgId === user.assignedOrgId && r.registrationId === 'primary' && ['Filed','Amended'].includes(r.status))) fail(409, 'The primary GSTIN has filed returns. Add a separate GST registration instead.');
    if (row.invoiceTemplate && !invoiceTemplates.some(theme => theme.id === row.invoiceTemplate)) fail(400, 'Choose a valid invoice template.');
    if (row.printFormat && !['a4','a5','thermal80','thermal58'].includes(row.printFormat)) fail(400, 'Choose a valid print format.');
    if (row.invoiceCopies !== undefined && !['original', 'duplicate', 'both'].includes(row.invoiceCopies)) fail(400, 'Choose a valid invoice copy preference.');
    if (row.invoicePrintConfig !== undefined && (!row.invoicePrintConfig || typeof row.invoicePrintConfig !== 'object' || Array.isArray(row.invoicePrintConfig) || Object.entries(row.invoicePrintConfig).some(([key, value]) => !['showBankDetails','showUpiQr','showNotes','showSignature','showFooter','showCoverTheme'].includes(key) || typeof value !== 'boolean'))) fail(400, 'Choose valid invoice display options.');
    if (row.invoiceThemeColor && !/^#[0-9a-f]{6}$/i.test(row.invoiceThemeColor)) fail(400, 'Choose a valid invoice accent colour.');
    if (row.invoiceTemplate && row.printFormat !== 'thermal58' && row.printFormat !== 'thermal80') row.printFormat = effectivePrintFormat(row);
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
  if(table==='expenses'&&old?.projectId)fail(409,'Project costs are immutable expense records. Record a separate correcting expense through your accountant.');
  if(['invoices','expenses'].includes(table)){if(old&&!visibleBranch(db,user,old))fail(404,'Record not found in this branch.');let bid:string;try{bid=selectedBranch(db,user,old?branchOf(old):user.currentBranchId&&user.currentBranchId!=='*'?user.currentBranchId:'main');}catch(e:any){fail(403,e.message);}row.branchId=bid;if(table==='invoices'&&!old&&bid!=='main'){const org=orgOf(user)!,code=db.branches.find(b=>b.id===bid)?.code;row.invoiceNo=nextNumber(org,(row.type==='proforma'?'EST':row.type==='purchase_order'?org.purchaseOrderPrefix||'PUR':row.type==='receipt'?org.receiptPrefix||'REC':org.invoicePrefix||'INV')+'/'+code);}}
  if (table === 'invoices') {
    if (!old) row.createdById = user.id;
    if (!old && row.branchId === 'main' && row.type !== 'purchase_order' && req.body.autoInvoiceNumber === true) {
      if (!validDate(row.invoiceDate)) fail(400, 'Enter a valid invoice date.');
      const org = orgOf(user)!;
      const prefix = row.type === 'receipt' ? org.receiptPrefix || 'REC' : row.type === 'proforma' ? 'PRO' : org.invoicePrefix || 'INV';
      row.invoiceNo = nextNumber(org, prefix, fiscalYear(row.invoiceDate));
    }
    if(req.body.offlineDraft&&row.branchId!=='main')fail(409,'Branch invoice drafts must be reviewed online before saving.');
    if(row.branchId!=='main'){const wid=db.branches.find(b=>b.id===row.branchId)?.warehouseId;if(!wid)fail(400,'Choose a valid branch warehouse.');if(row.items?.some((i:Row)=>i.warehouseId&&i.warehouseId!==wid))fail(403,'This invoice can consume only its branch warehouse stock.');row.items=(row.items||[]).map((i:Row)=>({...i,warehouseId:wid}));}
    if(row.projectId&&!db.projects.some(p=>p.id===row.projectId&&own(p,user)&&p.customerId===row.customerId))fail(400,'Choose a project belonging to this invoice customer.');
    if(old?.fx&&['items','invoiceNo','invoiceDate','customerId','customerDetails','subtotal','grandTotal','cgstTotal','sgstTotal','igstTotal','cessTotal','placeOfSupply','countryOfSupply','gstRegistrationId','gstSupplyType','reverseCharge','roundOff','status','amountPaid','type'].some(k=>JSON.stringify(row[k])!==JSON.stringify(old[k])))fail(409,'Currency snapshots are fixed. Use currency settlements for payments and keep the original financial lines.');
    if (old && gstRecordLocked(db, user.assignedOrgId, rowId) && ['invoiceNo','supplierInvoiceNo','invoiceDate','customerDetails','items','subtotal','cgstTotal','sgstTotal','igstTotal','cessTotal','roundOff','grandTotal','placeOfSupply','type','gstRegistrationId','gstSupplyType','reverseCharge'].some(k => JSON.stringify(old[k]) !== JSON.stringify(row[k])) || old && gstRecordLocked(db, user.assignedOrgId, rowId) && row.status === 'Cancelled' && old.status !== 'Cancelled') fail(409, 'This invoice is protected by a filed GST snapshot. Create a linked amendment or note.');
    if (row.gstSupplyType && !supplyTypes.includes(row.gstSupplyType)) fail(400, 'Choose a valid GST supply classification.');
    if (row.gstRegistrationId && row.gstRegistrationId !== 'primary' && !db.gst_registrations.some(r => r.orgId === user.assignedOrgId && r.registrationId === row.gstRegistrationId)) fail(400, 'Choose a GST registration belonging to this business.');
    if (!old || old.gstRegistrationId !== row.gstRegistrationId) row.gstIssuerGSTIN = gstRegistration(db, user.assignedOrgId, row.gstRegistrationId || 'primary').gstin;
    if (req.body.offlineDraft === true) {
      if (old) { if (old.offlineRequestId === rowId) return res.json(old); fail(409, 'A server document already uses this ID. Review it before removing the device copy.'); }
      if (!db.customers.some(c => c.id === row.customerId && own(c, user))) fail(409, 'Choose an existing workspace customer before syncing this draft.');
      row.invoiceNo = nextNumber(orgOf(user)!); row.offlineRequestId = rowId; row.offlineSourceNo = safeText(req.body.invoiceNo); row.status = 'Pending'; row.amountPaid = 0; row.paymentDate = undefined; row.paymentMode = undefined; row.transactionRef = undefined;
    }
    if (!['invoice', 'receipt', 'purchase_order', 'proforma', undefined].includes(row.type)) fail(400, 'Invalid document type.');
    for (const key of ['invoiceDate', 'dueDate']) if (!/^\d{4}-\d{2}-\d{2}$/.test(row[key] || '') || !Number.isFinite(Date.parse(`${row[key]}T12:00:00Z`))) fail(400, 'Enter valid invoice and due dates.');
    if (!safeText(row.invoiceNo) || !row.customerDetails?.customerName || !Array.isArray(row.items) || !row.items.length || !Number.isFinite(row.grandTotal) || row.grandTotal < 0) fail(400, 'Invoice number, customer, line items, and a valid total are required.');
    const invoiceNoKey = safeText(row.invoiceNo).toUpperCase();
    if (db.invoices.some(i => i.orgId === user.assignedOrgId && i.id !== rowId && safeText(i.invoiceNo).toUpperCase() === invoiceNoKey)) fail(409, 'This invoice number already exists.');
    if (!['Paid', 'Pending', 'Partially Paid', 'Cancelled'].includes(row.status)) fail(400, 'Invalid payment status.');
    if (!Number.isFinite(row.amountPaid ?? 0) || row.amountPaid < 0 || row.amountPaid > row.grandTotal) fail(400, 'Payment amount must be between zero and the invoice total.');
    if (row.items.some((i: Row) => !i || !Number.isFinite(i.total) || i.total < 0)) fail(400, 'Invalid line item totals.');
    const sum = row.items.reduce((total: number, item: Row) => total + item.total, 0) + (row.roundOff || 0);
    if (!Number.isFinite(row.roundOff ?? 0) || Math.round(sum * 100) !== Math.round(row.grandTotal * 100)) fail(400, 'Invoice total does not match the line items.');
    const policy=approvalPolicy(db,user.assignedOrgId,row.grandTotal);
    row.workflow = old?.workflow || (orgOf(user)?.approvalRequired || policy || needsAutomationApproval(db,row) || req.body.offlineDraft === true ? 'draft' : 'approved');
    if (row.status === 'Paid') row.amountPaid = row.grandTotal;
    if (['approved', 'sent'].includes(old?.workflow) && orgOf(user)?.approvalRequired && ['invoiceNo', 'invoiceDate', 'dueDate', 'customerDetails', 'items', 'grandTotal', 'notes'].some(key => JSON.stringify(old?.[key]) !== JSON.stringify(row[key]))) row.workflow = 'draft';
    if(old&&['review','approved','sent'].includes(old.workflow)&&(policy||old.approvalRequiredCount||orgOf(user)?.approvalRequired||needsAutomationApproval(db,row))&&['invoiceNo','invoiceDate','dueDate','customerDetails','items','grandTotal','notes','projectId'].some(key=>JSON.stringify(old[key])!==JSON.stringify(row[key]))){row.workflow='draft';row.approvalVotes=[];}
    if(!['approved','sent'].includes(row.workflow)&&(Number(row.amountPaid||0)>0||row.status==='Paid'))fail(409,'Approve the invoice before recording a payment.');
    assertCommerceInvoice(db, row, old, fail);
    if (db.bank_transactions.some(t => t.invoiceId === row.id && t.status === 'matched') && (row.status === 'Cancelled' || Number(row.amountPaid || 0) < Number(old?.amountPaid || 0))) fail(409, 'Unmatch statement receipts before cancelling this invoice or reducing its received amount.');
    syncPaymentHistory(db, row, old, user.name, id, now);
    event(row, old ? old.status !== row.status ? 'payment_recorded' : 'updated' : 'created', old ? old.status !== row.status ? `Payment status changed to ${row.status}` : 'Invoice details updated' : 'Invoice created', user.name);
  }
  if (table === 'users' && old && (req.body.password || !row.isActive || old.email !== row.email || old.role !== row.role)) {
    revokeAccountAccess(rowId);
  }
  if (table === 'invoices' && old && old.invoiceNo !== row.invoiceNo) rememberInvoiceNumber(old);
  if (old) Object.assign(old, row); else db[table].unshift(row);
  audit(user, `${old ? 'Updated' : 'Created'} ${table === 'invoices' ? row.invoiceNo : table === 'users' ? row.name : table}`); persist(); res.json(table === 'users' ? publicUser(row) : row);
}));
workspaceRouter.delete('/data/:table/:id', route((req, res) => {
  const { table, id: rowId } = req.params; const user = req.user;
  if (!Object.hasOwn(fields, table) || !manager(user) || table === 'organisations') fail(403, 'You cannot delete this record.');
  if(table==='users'&&process.env.NODE_ENV==='production'&&!isOperator(user)&&(isOperator({id:rowId,role:'org_admin'})||isOperator(db.users.find(u=>u.id===rowId))))fail(403,'Only a server operator can remove an operator account.');
  if (table === 'users' && (!admin(user) || rowId === user.id)) fail(403, 'You cannot delete this user.');
  const row = db[table].find(r => r.id === rowId && (table === 'users' ? r.assignedOrgId === user.assignedOrgId : own(r, user))); if (!row||['invoices','expenses'].includes(table)&&!visibleBranch(db,user,row)) fail(404, 'Record not found.');
  if (table === 'invoices') {
    if(row.milestoneId||db.project_costs.some(c=>c.invoiceId===row.id))fail(409,'Keep project billing documents for their project history.');
    if (gstRecordLocked(db, user.assignedOrgId, rowId)) fail(409, 'Invoices referenced by filed GST snapshots cannot be deleted.');
    if (db.payment_entries.some(p => p.invoiceId === row.id && p.orgId === row.orgId)) fail(409, 'This invoice has a receipt history. Keep it for your accounting records.');
    if (row.creditAmount) fail(409, 'Invoices with credit notes must remain in the ledger.');
    assertCommerceInvoice(db, { ...row, status: 'Cancelled' }, row, fail);
  }
  if(table==='expenses'&&row.projectId)fail(409,'Keep project expense records for the project history.');
  if (table === 'products' && (db.stock_batches.some(b => b.productId === row.id) || db.stock_serials.some(s => s.productId === row.id) || db.stock_transfers.some(t => t.productId === row.id) || db.invoices.some(i => own(i, user) && i.items?.some((item: Row) => item.productId === row.id)) || db.stock_adjustments.some(a => a.productId === row.id))) fail(409, 'This product has a stock or document history. Keep it for your records.');
  if (table === 'customers' && db.invoices.some(i => own(i, user) && i.customerId === row.id)) fail(409, 'This customer has documents. Keep the customer for your ledger records.');
  if (table === 'invoices') rememberInvoiceNumber(row);
  if (table === 'users') revokeAccountAccess(rowId);
  db[table] = db[table].filter(r => r.id !== rowId); audit(user, `Deleted ${table} record ${rowId}`); persist(); res.json({ ok: true });
}));
workspaceRouter.post('/invoices/:id/workflow', route((req, res) => {
  const invoice = invoiceOf(req.params.id, req.user); const action = req.body.action;
  if (!editor(req.user) || !canAccessAuthor(invoice, req.user)) fail(403, 'You cannot change this invoice.');
  const change=approvalStep(db,invoice,req.user,action,safeText(req.body.comment,1000),fail);
  assertCommerceInvoice(db, { ...invoice, ...change }, invoice, fail);
  Object.assign(invoice,change);
  event(invoice, invoice.workflow, safeText(req.body.comment) || `Invoice moved to ${invoice.workflow}`, req.user.name); persist(); res.json(invoice);
}));
workspaceRouter.post('/invoices/:id/comment', route((req, res) => { const invoice = invoiceOf(req.params.id, req.user); if (!editor(req.user) || !safeText(req.body.comment)) fail(400, 'Enter a comment.'); event(invoice, 'comment', safeText(req.body.comment, 2000), req.user.name); persist(); res.json({ ok: true }); }));
function createPortal(invoice: Row) { const token = randomBytes(32).toString('hex'); db.portal_tokens.push({ tokenHash: hash(token), invoiceId: invoice.id, orgId: invoice.orgId, expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString() }); return token; }
workspaceRouter.post('/invoices/:id/portal-link', route((req, res) => { const invoice = invoiceOf(req.params.id, req.user); if (!editor(req.user)) fail(403, 'Read-only access.'); if (['draft', 'review'].includes(invoice.workflow)) fail(409, 'Approve the invoice before sharing.'); const token = createPortal(invoice); event(invoice, 'link_created', 'Secure link created; expires in 7 days', req.user.name); persist(); res.json({ path: `/?portal=${token}` }); }));
workspaceRouter.post('/invoices/:id/convert', route((req, res) => {
  const source = invoiceOf(req.params.id, req.user); if (!editor(req.user) || source.type !== 'proforma') fail(403, 'Only estimates can be converted.');
  const existing = db.invoices.find(i => own(i, req.user) && i.estimateSourceId === source.id);
  if (existing) return res.json(invoiceOf(existing.id, req.user));
  if (source.status === 'Cancelled') fail(409, 'Cancelled estimates cannot be converted.');
  const invoice: Row = { ...source, id: id(), type: 'invoice', invoiceNo: nextNumber(orgOf(req.user),branchOf(source)==='main'?orgOf(req.user)?.invoicePrefix:(orgOf(req.user)?.invoicePrefix||'INV')+'/'+db.branches.find(b=>b.id===branchOf(source))?.code), createdAt: now(), invoiceDate: businessDate(), status: 'Pending', amountPaid: 0, workflow: orgOf(req.user)?.approvalRequired ? 'draft' : 'approved', estimateSourceId: source.id };
  for (const key of ['paymentLink', 'paymentLinkId', 'paymentLinkAmount', 'paymentDate', 'paymentMode', 'transactionRef', 'acceptedAt', 'creditAmount', 'refundedAmount', 'approvalVotes', 'approvalRequiredCount', 'approvalPolicyId', 'approvalNoSelf', 'stockPostedAt']) delete invoice[key];
  if (approvalPolicy(db, invoice.orgId, invoice.grandTotal) || needsAutomationApproval(db, invoice)) invoice.workflow = 'draft';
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
  if(invoice.fx)fail(409,'This invoice is billed in foreign currency. Arrange payment with the business; INR checkout is not offered for this document.');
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
  if(invoice.fx||invoice.projectId)fail(409,'Create a separate draft for each project or foreign-currency billing period.');
  if (![1, 3, 12].includes(Number(req.body.intervalMonths)) || !validDate(req.body.nextDate)) fail(400, 'Choose a valid frequency and next invoice date.');
  const schedule = { id: id(), orgId: req.user.assignedOrgId, invoiceId: invoice.id, invoiceName: invoice.invoiceNo, customerName: invoice.customerDetails.customerName, intervalMonths: Number(req.body.intervalMonths), nextDate: req.body.nextDate, anchorDay: Number(req.body.nextDate.slice(-2)), active: true, requireApproval: req.body.requireApproval !== false, createdBy: req.user.name };
  db.recurring.push(schedule); event(invoice, 'recurring', 'Recurring schedule created', req.user.name); persist(); res.status(201).json(schedule);
}));
workspaceRouter.patch('/recurring/:id', route((req, res) => { if (!manager(req.user)) fail(403, 'Manager access required.'); const schedule = db.recurring.find(r => r.id === req.params.id && own(r, req.user)); if (!schedule) fail(404, 'Schedule not found.'); invoiceOf(schedule.invoiceId, req.user); schedule.active = !!req.body.active; persist(); res.json(schedule); }));
function advanceDate(date: string, months: number, day: number) { const value = new Date(`${date}T12:00:00Z`); value.setUTCDate(1); value.setUTCMonth(value.getUTCMonth() + months); const lastDay = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0)).getUTCDate(); value.setUTCDate(Math.min(day, lastDay)); return value.toISOString().slice(0, 10); }
let jobsBusy = false;
export async function runWorkspaceJobs() {
  if (jobsBusy || isDraining()) return; jobsBusy = true;
  try {
    for (const schedule of db.recurring.filter(s => s.active)) {
      if(isDraining())break;
      const org = db.organisations.find(o => o.id === schedule.orgId); const source = db.invoices.find(i => i.id === schedule.invoiceId && i.orgId === schedule.orgId);
      if (!org?.isActive || !source || !subscriptionState(db,org.id,now(),enforceBilling()).businessFeatures) continue;
      // Limit catch-up per pass to prevent long blocking work after extended downtime.
      let count = 0;
      while (schedule.nextDate <= businessDate() && count++ < 12) {
        try{openPeriod(db,org.id,schedule.nextDate,fail);}catch{schedule.lastError='The next occurrence is in a closed accounting period.';persist();break;}
        const occurrence = `${schedule.id}:${schedule.nextDate}`;
        if (!db.invoices.some(i => i.recurringOccurrence === occurrence)) {
          const due = new Date(`${schedule.nextDate}T12:00:00Z`); due.setUTCDate(due.getUTCDate() + 14);
          const invoice:Row = { ...source, id: id(), invoiceNo: nextNumber(org,branchOf(source)==='main'?org.invoicePrefix:(org.invoicePrefix||'INV')+'/'+db.branches.find(b=>b.id===branchOf(source))?.code), invoiceDate: schedule.nextDate, dueDate: due.toISOString().slice(0, 10), createdAt: now(), status: 'Pending', amountPaid: 0, workflow: schedule.requireApproval || org.approvalRequired || needsAutomationApproval(db, source) || approvalPolicy(db,org.id,source.grandTotal) ? 'draft' : 'approved', recurringSourceId: schedule.id, recurringOccurrence: occurrence };
          for(const key of ['fx','projectId','milestoneId','approvalVotes','approvalRequiredCount','approvalPolicyId','approvalNoSelf'])delete invoice[key];
          if(schedule.projectId)invoice.projectId=schedule.projectId;
          for (const key of ['paymentLink', 'paymentLinkId', 'paymentLinkAmount', 'paymentDate', 'paymentMode', 'transactionRef', 'reminderSentDate', 'acceptedAt', 'creditAmount', 'refundedAmount', 'stockPostedAt', 'estimateSourceId']) delete invoice[key];
          try { assertCommerceInvoice(db, invoice, undefined, fail); }
          catch { invoice.workflow = 'draft'; }
          db.invoices.unshift(invoice); event(invoice, 'created', `Generated from recurring schedule ${source.invoiceNo}`);
        }
        schedule.nextDate = advanceDate(schedule.nextDate, schedule.intervalMonths, schedule.anchorDay); persist();
      }
    }
    if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.APP_URL) {
      for (const invoice of db.invoices.filter(i => i.type === 'invoice' && balance(i) > 0 && ['approved', 'sent'].includes(i.workflow))) {
        if(isDraining())break;
        const org = db.organisations.find(o => o.id === invoice.orgId); if (!org?.isActive || org.demo || !org.reminders?.enabled || !invoice.customerDetails?.email || !subscriptionState(db,org.id,now(),enforceBilling()).businessFeatures) continue;
        const days = Math.floor((Date.parse(`${businessDate()}T00:00:00Z`) - Date.parse(`${invoice.dueDate}T00:00:00Z`)) / 86400_000);
        // One reminder per day; skip missed historical reminders rather than sending a burst.
        const milestone = [...org.reminders.days].sort((a, b) => b - a).find(d => days >= d);
        if (milestone === undefined) continue;
        const key = `reminder-${invoice.id}-${invoice.dueDate}-${milestone}`;
        if (db.messages.some(m => m.invoiceId === invoice.id && m.kind === 'reminder' && m.status === 'accepted' && m.createdAt.slice(0, 10) === now().slice(0, 10))) continue;
        if (!db.messages.some(m => m.id === key && m.status === 'accepted')) { try { await sendInvoice(invoice, { name: 'Scheduled reminder' }, 'reminder', key); } catch { /* Persisted as failed for review and retry. */ } }
      }
    }
    if(!isDraining()){enterprise.runLocalJobs();await premium.runWebhooks();}
  } finally { jobsBusy = false; }
}
workspaceRouter.post('/jobs/run', route(async (req, res) => { if (!manager(req.user)) fail(403, 'Manager access required.'); await runWorkspaceJobs(); res.json({ ok: true }); }));
workspaceRouter.use(runtimeError);
