import express from 'express';
import { cash, billingLine, postedDocument, saleDocument } from '../shared/commerce';
import { ExpansionContext, apiRoute, textValue as clean } from './warehouses';
type Row = Record<string, any>;
export function syncLoyalty(db: ExpansionContext['db'], id: ExpansionContext['id'], now: ExpansionContext['now']) {
  for (const config of db.loyalty_settings || []) {
    if (!config.enabled) continue;
    for (const invoice of db.invoices.filter(i => i.orgId === config.orgId && i.createdAt >= config.startedAt && (!i.type || i.type === 'invoice'))) {
      const net = saleDocument(invoice) && postedDocument(invoice) ? Math.max(0, Math.min((invoice.status === 'Paid' ? invoice.grandTotal : Number(invoice.amountPaid || 0)) - Number(invoice.refundedAmount || 0), invoice.grandTotal - Number(invoice.creditAmount || 0))) : 0;
      const target = Math.floor(net / config.rupeesPerPoint);
      const previous = db.loyalty_entries.filter(e => e.orgId === config.orgId && e.invoiceId === invoice.id).reduce((s, e) => s + e.points, 0);
      if (previous !== target) db.loyalty_entries.push({ id: id(), orgId: config.orgId, customerId: invoice.customerId, invoiceId: invoice.id, points: target - previous, source: 'invoice', reason: `${invoice.invoiceNo}: received value adjusted`, createdAt: now(), createdBy: 'System' });
    }
  }
}
export function retailRouter({ db, id, now, persist, fail, manager, audit, nextNumber, event }: ExpansionContext) {
  const router = express.Router();
  router.use((req: any, _res, next) => { if (!manager(req.user)) return next(Object.assign(new Error('Manager access is required.'), { status: 403 })); next(); });
  const owned = (table: string, rowId: string, req: any) => { const row = db[table].find(r => r.id === rowId && r.orgId === req.user.assignedOrgId); if (!row) fail(404, 'Record not found.'); return row; };
  router.post('/store-settings', apiRoute((req, res) => {
    const old = db.store_settings.find(s => s.orgId === req.user.assignedOrgId);
    const productIds = Array.isArray(req.body.productIds) ? [...new Set(req.body.productIds)] : [];
    if (productIds.length > 500 || productIds.some(pid => !db.products.some(p => p.id === pid && p.orgId === req.user.assignedOrgId))) fail(400, 'Choose products from this workspace.');
    if (!clean(req.body.title, 120)) fail(400, 'Enter a catalogue title.');
    const row = { ...old, id: old?.id || id(), orgId: req.user.assignedOrgId, slug: old?.slug || id(), title: clean(req.body.title, 120), description: clean(req.body.description, 1000), published: !!req.body.published, productIds, updatedAt: now() };
    if (old) Object.assign(old, row); else db.store_settings.push(row);
    audit(req.user, `${row.published ? 'Published' : 'Saved private'} product catalogue`); persist(); res.json(row);
  }));
  router.post('/store-orders/:id/review', apiRoute((req, res) => {
    const order = owned('store_orders', req.params.id, req);
    if (order.status !== 'requested') { if (order.status === 'accepted' && req.body.action === 'accept') return res.json(order); fail(409, 'This order was already reviewed.'); }
    if (req.body.action === 'reject') { if (!clean(req.body.reason)) fail(400, 'Provide a rejection reason.'); Object.assign(order, { status: 'rejected', reason: clean(req.body.reason, 500), reviewedBy: req.user.name, reviewedAt: now() }); }
    else if (req.body.action === 'accept') {
      const org = db.organisations.find(o => o.id === order.orgId);
      const customer = { id: id(), orgId: order.orgId, customerName: order.customer.name, phone: order.customer.phone, email: order.customer.email, address: order.customer.address, createdAt: now(), createdBy: req.user.name };
      const lines = order.items.map((item: Row) => { const p = db.products.find(p => p.id === item.productId && p.orgId === order.orgId); if (!p) fail(409, 'A product is unavailable. Review the order before accepting it.'); return { ...billingLine(p, item.quantity, item.rate, false), id: id() }; });
      const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const invoice = { id: id(), orgId: order.orgId, invoiceNo: nextNumber(org!), invoiceDate: date, dueDate: date, createdAt: now(), customerId: customer.id, customerDetails: customer, items: lines, subtotal: cash(lines.reduce((s: number, i: Row) => s + i.amount, 0)), cgstTotal: cash(lines.reduce((s: number, i: Row) => s + i.cgst, 0)), sgstTotal: cash(lines.reduce((s: number, i: Row) => s + i.sgst, 0)), igstTotal: 0, grandTotal: order.total, roundOff: 0, amountPaid: 0, status: 'Pending', workflow: 'draft', type: 'invoice', placeOfSupply: `State (${org?.gstin?.slice(0, 2) || '29'})`, countryOfSupply: 'India', notes: `Catalogue order ${order.number}. Confirm GST, supply state, stock allocations and customer details before approval.`, createdBy: req.user.name };
      db.customers.push(customer); db.invoices.unshift(invoice); event(invoice, 'created', `Draft from catalogue order ${order.number}`, req.user.name);
      Object.assign(order, { status: 'accepted', invoiceId: invoice.id, reviewedBy: req.user.name, reviewedAt: now() });
    } else fail(400, 'Choose accept or reject.');
    audit(req.user, `Reviewed catalogue order ${order.number}: ${order.status}`); persist(); res.json(order);
  }));
  router.post('/loyalty/settings', apiRoute((req, res) => {
    const amount = Number(req.body.rupeesPerPoint);
    if (!Number.isFinite(amount) || amount < 1 || amount > 100000) fail(400, 'Choose a valid rupee value per point.');
    const old = db.loyalty_settings.find(s => s.orgId === req.user.assignedOrgId);
    if (old && old.rupeesPerPoint !== amount && db.loyalty_entries.some(e => e.orgId === old.orgId && e.source === 'invoice')) fail(409, 'The earning rate is fixed after points have accrued.');
    const row = { id: old?.id || id(), orgId: req.user.assignedOrgId, enabled: !!req.body.enabled, rupeesPerPoint: amount, startedAt: old?.startedAt || now() };
    if (old) Object.assign(old, row); else db.loyalty_settings.push(row); audit(req.user, 'Updated loyalty programme'); persist(); res.json(row);
  }));
  router.post('/loyalty/rewards', apiRoute((req, res) => {
    const points = Number(req.body.points), title = clean(req.body.title, 120);
    if (!title || !Number.isInteger(points) || points <= 0 || points > 1000000) fail(400, 'Provide a reward title and positive whole point cost.');
    const reward = { id: id(), orgId: req.user.assignedOrgId, title, points, active: true, createdAt: now() }; db.loyalty_rewards.push(reward); audit(req.user, `Created loyalty reward ${title}`); persist(); res.status(201).json(reward);
  }));
  router.post('/loyalty/redeem', apiRoute((req, res) => {
    const customer = owned('customers', req.body.customerId, req), reward = owned('loyalty_rewards', req.body.rewardId, req);
    const requestKey = clean(req.body.requestKey, 100); if (!/^[\w-]{8,100}$/.test(requestKey)) fail(400, 'A redemption request key is required.');
    const previous = db.loyalty_entries.find(e => e.orgId === customer.orgId && e.requestKey === requestKey); if (previous) { if (previous.customerId !== customer.id || previous.rewardId !== reward.id) fail(409, 'Request key was used for a different redemption.'); return res.json(previous); }
    if (!db.loyalty_settings.some(s => s.orgId === customer.orgId && s.enabled) || !reward.active) fail(409, 'The programme or reward is unavailable.');
    const balance = db.loyalty_entries.filter(e => e.orgId === customer.orgId && e.customerId === customer.id).reduce((s, e) => s + e.points, 0);
    if (balance < reward.points) fail(409, 'This customer has insufficient points.');
    const row = { id: id(), orgId: customer.orgId, customerId: customer.id, rewardId: reward.id, points: -reward.points, source: 'redemption', reason: reward.title, code: `REWARD-${id().slice(0, 8).toUpperCase()}`, status: 'issued', requestKey, createdAt: now(), createdBy: req.user.name };
    db.loyalty_entries.push(row); audit(req.user, `Redeemed ${reward.points} points for ${customer.customerName}`); persist(); res.status(201).json(row);
  }));
  router.post('/loyalty/redemptions/:id/fulfil', apiRoute((req, res) => { const row = owned('loyalty_entries', req.params.id, req); if (row.source !== 'redemption') fail(400, 'Choose a reward redemption.'); row.status = 'fulfilled'; row.fulfilledAt = now(); row.fulfilledBy = req.user.name; audit(req.user, `Fulfilled ${row.code}`); persist(); res.json(row); }));
  return router;
}
