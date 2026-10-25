import express from 'express';
import { cash } from '../shared/commerce';
import { ExpansionContext, apiRoute, textValue as clean } from './warehouses';
import { subscriptionState } from '../shared/subscriptions';
import { enforceBilling } from './subscriptions';
type Row = Record<string, any>;
export function publicCommerceRouter({ db, id, now, persist, fail }: ExpansionContext) {
  const router = express.Router(), limits = new Map<string, { count: number; until: number }>();
  const storeOf = (slug: string) => { const store = db.store_settings.find(s => s.slug === slug && s.published && db.organisations.some(o => o.id === s.orgId && o.isActive)); if (!store) fail(404, 'This catalogue is unavailable.'); return store; };
  router.get('/catalogue/:slug', apiRoute((req, res) => {
    const store = storeOf(req.params.slug);
    res.json({ title: store.title, description: store.description, products: db.products.filter(p => p.orgId === store.orgId && store.productIds.includes(p.id)).map(p => ({ id: p.id, name: p.productName, category: p.category, sku: p.sku, unit: p.unit, price: Number(p.defaultRate), gstRate: p.gstRate })), orderNotice: 'Submit an order request for business review. Availability, tax and payment arrangements are confirmed by the seller. No payment is taken here.' });
  }));
  router.post('/catalogue/:slug/orders', apiRoute((req, res) => {
    const store = storeOf(req.params.slug), key = clean(req.body.requestKey, 100);
    const access=subscriptionState(db,store.orgId,now(),enforceBilling());
    if(!access.canWrite||!access.businessFeatures)fail(409,'This catalogue is temporarily not accepting new requests. Please contact the seller.');
    if (!/^[\w-]{8,100}$/.test(key)) fail(400, 'A valid order request key is required.');
    const old = db.store_orders.find(o => o.orgId === store.orgId && o.requestKey === key);
    if (old) return res.json({ number: old.number, total: old.total, status: old.status });
    const rateKey = `${req.ip}:${store.id}`, limit = limits.get(rateKey), time = Date.now();
    if (limit && limit.until > time && limit.count >= 5) fail(429, 'Too many order requests. Please try again later.');
    const customer = { name: clean(req.body.customer?.name, 120), phone: clean(req.body.customer?.phone, 30), email: clean(req.body.customer?.email, 150), address: clean(req.body.customer?.address, 500) };
    if (!customer.name || !/^[+\d ()-]{8,30}$/.test(customer.phone) || (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email))) fail(400, 'Enter your name, contact number and a valid email if provided.');
    if (!Array.isArray(req.body.items) || !req.body.items.length || req.body.items.length > 50) fail(400, 'Choose between 1 and 50 items.');
    const seen = new Set();
    const items = req.body.items.map((item: Row) => { const p = db.products.find(p => p.id === item.productId && p.orgId === store.orgId && store.productIds.includes(p.id)); const qty = Number(item.quantity); if (!p || seen.has(p.id) || !Number.isInteger(qty) || qty <= 0 || qty > 1000) fail(400, 'Choose valid, unique products and quantities from 1 to 1,000.'); seen.add(p.id); return { productId: p.id, name: p.productName, quantity: qty, rate: Number(p.defaultRate), total: cash(qty * Number(p.defaultRate)) }; });
    const row = { id: id(), orgId: store.orgId, number: `WEB-${String(db.store_orders.filter(o => o.orgId === store.orgId).length + 1).padStart(5, '0')}`, storeId: store.id, customer, items, total: cash(items.reduce((s: number, i: Row) => s + i.total, 0)), status: 'requested', requestKey: key, createdAt: now() };
    db.store_orders.push(row); limits.set(rateKey, { count: limit && limit.until > time ? limit.count + 1 : 1, until: time + 60_000 });
    if (limits.size > 10000) for (const [key, value] of limits) if (value.until < time) limits.delete(key);
    persist(); res.status(201).json({ number: row.number, total: row.total, status: row.status });
  }));
  return router;
}
