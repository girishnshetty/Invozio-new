import express from 'express';
import { batchQuantity, mainWarehouse, serialState, warehouseQuantity } from '../shared/warehouse';
import { validISODate } from './paymentRecords';
type Row = Record<string, any>;
export type ExpansionContext = { db: Record<string, Row[]>; id: () => string; now: () => string; persist: () => void; fail: (status: number, text: string) => never; manager: (user: Row) => boolean; audit: (user: Row, text: string) => void; nextNumber: (org: Row) => string; event: (invoice: Row, type: string, detail: string, actor: string) => void };
export const textValue = (v: any, max = 200) => String(v || '').trim().slice(0, max);
export const apiRoute = (fn: (req: any, res: any) => any) => (req: any, res: any, next: any) => Promise.resolve().then(() => fn(req, res)).catch(next);
export function warehouseRouter({ db, id, now, persist, fail, manager, audit }: ExpansionContext) {
  const router = express.Router();
  router.use((req: any, _res, next) => { if (!manager(req.user)) return next(Object.assign(new Error('Manager access is required.'), { status: 403 })); next(); });
  const product = (req: any) => { const p = db.products.find(p => p.id === req.body.productId && p.orgId === req.user.assignedOrgId); if (!p?.trackStock) fail(400, 'Choose a stock-tracked product in this workspace.'); return p!; };
  const location = (wid: string, org: string) => { if (wid !== mainWarehouse && !db.warehouses.some(w => w.id === wid && w.orgId === org && w.active)) fail(400, 'Choose an active warehouse in this workspace.'); };
  const quantity = (n: any) => { const value = Number(n); if (!Number.isFinite(value) || value <= 0 || value > 1e8 || Math.abs(Math.round(value * 1000) / 1000 - value) > 1e-7) fail(400, 'Enter a positive quantity with up to three decimals.'); return value; };
  router.post('/warehouses', apiRoute((req, res) => {
    const name = textValue(req.body.name, 100); if (!name || name.toLowerCase() === 'main warehouse' || db.warehouses.some(w => w.orgId === req.user.assignedOrgId && w.name.toLowerCase() === name.toLowerCase())) fail(400, 'Choose a unique warehouse name.');
    const row = { id: id(), orgId: req.user.assignedOrgId, name, address: textValue(req.body.address, 500), active: true, createdAt: now() };
    db.warehouses.push(row); audit(req.user, `Created warehouse ${name}`); persist(); res.status(201).json(row);
  }));
  router.post('/tracking', apiRoute((req, res) => {
    const p = product(req), mode = req.body.mode;
    if (!['none', 'batch', 'serial'].includes(mode)) fail(400, 'Choose a tracking method.');
    if (p.trackingMode && p.trackingMode !== mode && (db.stock_batches.some(b => b.productId === p.id) || db.stock_serials.some(s => s.productId === p.id))) fail(409, 'Tracking mode is fixed after batches or serials have been registered.');
    Object.assign(p, { trackingMode: mode, advancedTrackedFrom: p.advancedTrackedFrom || now() }); audit(req.user, `Set ${p.productName} tracking to ${mode}`); persist(); res.json(p);
  }));
  router.post('/batches', apiRoute((req, res) => {
    const p = product(req), wid = req.body.warehouseId || mainWarehouse; location(wid, p.orgId);
    if (p.trackingMode !== 'batch') fail(400, 'Enable batch tracking first.');
    const number = textValue(req.body.number, 100), qty = Number(req.body.quantity || 0);
    if (!number || !Number.isFinite(qty) || qty < 0 || qty > 1e8 || Math.abs(Math.round(qty * 1000) / 1000 - qty) > 1e-7) fail(400, 'Enter a batch number and a nonnegative allocation quantity.');
    if (req.body.expiryDate && !validISODate(req.body.expiryDate)) fail(400, 'Choose a valid expiry date.');
    if (db.stock_batches.some(b => b.orgId === p.orgId && b.productId === p.id && b.number.toLowerCase() === number.toLowerCase())) fail(409, 'This batch number already exists for the product.');
    const assigned = db.stock_batches.filter(b => b.productId === p.id && b.orgId === p.orgId).reduce((s, b) => s + batchQuantity(db, b, wid), 0);
    if (qty + assigned > warehouseQuantity(db, p, wid) + .0001) fail(409, 'The allocation exceeds unassigned stock at this warehouse. Receive stock first.');
    const row = { id: id(), orgId: p.orgId, productId: p.id, warehouseId: wid, number, expiryDate: req.body.expiryDate || '', openingQuantity: qty, createdAt: now(), createdBy: req.user.name };
    db.stock_batches.push(row); audit(req.user, `Allocated ${qty} ${p.productName} to batch ${number}`); persist(); res.status(201).json(row);
  }));
  router.post('/serials', apiRoute((req, res) => {
    const p = product(req), wid = req.body.warehouseId || mainWarehouse; location(wid, p.orgId);
    const numbers = Array.isArray(req.body.numbers) ? req.body.numbers.map((n: any) => textValue(n, 100)) : [];
    if (p.trackingMode !== 'serial' || !numbers.length || numbers.length > 500 || numbers.some((n: string) => !n || /[\r\n]/.test(n)) || new Set(numbers).size !== numbers.length) fail(400, 'Provide 1–500 unique serial/IMEI values for a serial-tracked product.');
    if (db.stock_serials.some(s => s.orgId === p.orgId && numbers.includes(s.number))) fail(409, 'One of these serials is already registered in this workspace.');
    const registered = db.stock_serials.filter(s => s.orgId === p.orgId && s.productId === p.id).map(s => serialState(db, s)).filter(s => s.available && s.warehouseId === wid).length;
    if (registered + numbers.length > warehouseQuantity(db, p, wid) + .0001) fail(409, 'Receive enough unregistered stock in this warehouse before assigning serials.');
    const rows = numbers.map((number: string) => ({ id: id(), orgId: p.orgId, productId: p.id, warehouseId: wid, number, createdAt: now(), createdBy: req.user.name }));
    db.stock_serials.push(...rows); audit(req.user, `Registered ${rows.length} serials for ${p.productName}`); persist(); res.status(201).json(rows);
  }));
  router.post('/stock-receipts', apiRoute((req, res) => {
    const p = product(req), qty = quantity(req.body.quantity), wid = req.body.warehouseId || mainWarehouse; location(wid, p.orgId);
    const reason = textValue(req.body.reason, 500); if (!reason || !validISODate(req.body.date)) fail(400, 'Provide a stock receipt date and source/reason.');
    if (req.body.batchId && !db.stock_batches.some(b => b.id === req.body.batchId && b.orgId === p.orgId && b.productId === p.id)) fail(400, 'Choose a valid batch.');
    if (p.trackingMode === 'batch' && !req.body.batchId) fail(400, 'Create a batch with zero opening allocation, then choose it for the receipt.');
    const key = textValue(req.body.requestKey, 100); if (!/^[\w-]{8,100}$/.test(key)) fail(400, 'A receipt request key is required.');
    const old = db.stock_adjustments.find(r => r.orgId === p.orgId && r.requestKey === key); if (old) { if (old.productId !== p.id || old.quantity !== qty || old.warehouseId !== wid) fail(409, 'Request key belongs to another stock receipt.'); return res.json(old); }
    const row = { id: id(), orgId: p.orgId, productId: p.id, warehouseId: wid, batchId: req.body.batchId || undefined, quantity: qty, reason, date: req.body.date, requestKey: key, createdAt: now(), createdBy: req.user.name };
    db.stock_adjustments.push(row); audit(req.user, `Received ${qty} ${p.productName} into ${wid}: ${reason}`); persist(); res.status(201).json(row);
  }));
  router.post('/stock-transfers', apiRoute((req, res) => {
    const p = product(req), qty = quantity(req.body.quantity), fromId = req.body.fromId, toId = req.body.toId;
    location(fromId, p.orgId); location(toId, p.orgId);
    if (fromId === toId || !textValue(req.body.reason, 500) || !validISODate(req.body.date)) fail(400, 'Choose different warehouses, a valid date and a transfer reason.');
    const key = textValue(req.body.requestKey, 100); if (!/^[\w-]{8,100}$/.test(key)) fail(400, 'A transfer request key is required.');
    const previous = db.stock_transfers.find(t => t.orgId === p.orgId && t.requestKey === key);
    if (previous) { if (previous.productId !== p.id || previous.quantity !== qty || previous.fromId !== fromId || previous.toId !== toId) fail(409, 'This request key belongs to another transfer.'); return res.json(previous); }
    if (warehouseQuantity(db, p, fromId) + .0001 < qty) fail(409, 'Insufficient stock in the source warehouse.');
    if (p.trackingMode === 'batch') { const b = db.stock_batches.find(b => b.id === req.body.batchId && b.orgId === p.orgId && b.productId === p.id); if (!b || batchQuantity(db, b, fromId) + .0001 < qty) fail(409, 'Choose a batch with sufficient stock at the source.'); }
    if (p.trackingMode === 'serial') {
      const numbers = req.body.serialNumbers;
      if (!Number.isInteger(qty) || !Array.isArray(numbers) || numbers.length !== qty || new Set(numbers).size !== numbers.length) fail(400, 'Choose exactly one unique serial per transferred unit.');
      for (const n of numbers) { const s = db.stock_serials.find(s => s.orgId === p.orgId && s.productId === p.id && s.number === n); const state = s && serialState(db, s); if (!state?.available || state.warehouseId !== fromId) fail(409, 'A selected serial is unavailable at the source warehouse.'); }
    }
    const row = { id: id(), orgId: p.orgId, productId: p.id, quantity: qty, fromId, toId, batchId: p.trackingMode === 'batch' ? req.body.batchId : undefined, serialNumbers: p.trackingMode === 'serial' ? req.body.serialNumbers : undefined, date: req.body.date, reason: textValue(req.body.reason, 500), requestKey: key, createdAt: now(), createdBy: req.user.name };
    db.stock_transfers.push(row); audit(req.user, `Transferred ${qty} ${p.productName} between warehouses`); persist(); res.status(201).json(row);
  }));
  return router;
}
