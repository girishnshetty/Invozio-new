import { postedDocument, saleDocument, stockQuantity } from './commerce';
type Row = Record<string, any>;
type DB = Record<string, Row[]>;
export const mainWarehouse = 'main';
const round = (n: number) => Math.round(n * 1000) / 1000;
export function warehouseMovements(db: DB, product: Row): Row[] {
  const rows: Row[] = [{ warehouseId: mainWarehouse, quantity: Number(product.openingStock || 0), kind: 'Opening stock' }];
  for (const a of db.stock_adjustments || []) if (a.orgId === product.orgId && a.productId === product.id) rows.push({ ...a, warehouseId: a.warehouseId || mainWarehouse });
  for (const invoice of db.invoices || []) {
    if (invoice.orgId !== product.orgId || !postedDocument(invoice) || (product.stockTrackedFrom && invoice.createdAt < product.stockTrackedFrom) || !['invoice', 'purchase_order', undefined].includes(invoice.type)) continue;
    for (const item of invoice.items || []) if (item.productId === product.id) rows.push({ ...item, warehouseId: item.warehouseId || mainWarehouse, quantity: item.quantity * (invoice.type === 'purchase_order' ? 1 : -1), invoiceId: invoice.id });
  }
  for (const note of db.credit_notes || []) if (note.orgId === product.orgId && note.restock) for (const item of note.items || []) if (item.productId === product.id) rows.push({ ...item, warehouseId: item.warehouseId || mainWarehouse });
  for (const t of db.stock_transfers || []) if (t.orgId === product.orgId && t.productId === product.id) { rows.push({ ...t, warehouseId: t.fromId, quantity: -t.quantity }); rows.push({ ...t, warehouseId: t.toId, quantity: t.quantity }); }
  return rows;
}
export const warehouseQuantity = (db: DB, product: Row, warehouseId = mainWarehouse) => round(warehouseMovements(db, product).filter(r => r.warehouseId === warehouseId).reduce((s, r) => s + Number(r.quantity), 0));
export const batchQuantity = (db: DB, batch: Row, warehouseId?: string) => round(Number(!warehouseId || warehouseId === batch.warehouseId ? batch.openingQuantity : 0) + warehouseMovements(db, db.products.find(p => p.id === batch.productId && p.orgId === batch.orgId) || {}).filter(r => r.batchId === batch.id && (!warehouseId || r.warehouseId === warehouseId)).reduce((s, r) => s + Number(r.quantity), 0));
export function serialState(db: DB, serial: Row): Row {
  let warehouseId = serial.warehouseId, available = true;
  const movements: Row[] = [];
  for (const t of db.stock_transfers || []) if (t.orgId === serial.orgId && t.productId === serial.productId && t.serialNumbers?.includes(serial.number)) movements.push({ date: t.createdAt, warehouseId: t.toId, available: true });
  for (const i of db.invoices || []) if (i.orgId === serial.orgId && saleDocument(i) && postedDocument(i) && i.items?.some((r: Row) => r.productId === serial.productId && r.serialNumbers?.includes(serial.number))) movements.push({ date: i.stockPostedAt || i.createdAt, available: false });
  for (const n of db.credit_notes || []) if (n.orgId === serial.orgId && n.restock && n.items?.some((r: Row) => r.productId === serial.productId && r.serialNumbers?.includes(serial.number))) movements.push({ date: n.createdAt, warehouseId: n.items.find((r: Row) => r.serialNumbers?.includes(serial.number))?.warehouseId || mainWarehouse, available: true });
  for (const move of movements.sort((a, b) => a.date.localeCompare(b.date))) { if (move.warehouseId) warehouseId = move.warehouseId; available = move.available; }
  return { ...serial, warehouseId, available };
}
export function assertWarehouseStock(db: DB, invoice: Row, old: Row | undefined, fail: (s: number, m: string) => never) {
  const projected = { ...db, invoices: [...db.invoices.filter(i => i.id !== invoice.id), invoice] };
  const productIds = new Set([...(old?.items || []), ...(invoice.items || [])].map(i => i.productId));
  for (const product of db.products.filter(p => p.orgId === invoice.orgId && p.trackStock && productIds.has(p.id))) {
    const warehouses = [mainWarehouse, ...(db.warehouses || []).filter(w => w.orgId === invoice.orgId).map(w => w.id)];
    for (const wid of warehouses) if (warehouseQuantity(projected, product, wid) < -.0001) fail(409, `${product.productName}: insufficient stock in the selected warehouse.`);
    for (const b of (db.stock_batches || []).filter(b => b.productId === product.id && b.orgId === invoice.orgId)) {
      for (const wid of warehouses) if (batchQuantity(projected, b, wid) < -.0001) fail(409, `${product.productName}: insufficient stock in batch ${b.number}.`);
      // Unassigned stock must stay nonnegative when lot allocations exist.
    }
    for (const wid of warehouses) {
      const allocated = (db.stock_batches || []).filter(b => b.productId === product.id && b.orgId === invoice.orgId).reduce((s, b) => s + batchQuantity(projected, b, wid), 0);
      if (allocated > warehouseQuantity(projected, product, wid) + .0001) fail(409, `${product.productName}: select its batch instead of consuming stock allocated to a batch.`);
      const registered = (db.stock_serials || []).filter(s => s.orgId === product.orgId && s.productId === product.id).map(s => serialState(projected, s)).filter(s => s.available && s.warehouseId === wid).length;
      if (registered > warehouseQuantity(projected, product, wid) + .0001) fail(409, `${product.productName}: select its serials instead of consuming registered units.`);
    }
  }
  for (const item of invoice.items || []) {
    if (item.warehouseId && item.warehouseId !== mainWarehouse && !(db.warehouses || []).some(w => w.id === item.warehouseId && w.orgId === invoice.orgId && w.active)) fail(400, 'Choose an active warehouse in this workspace.');
    if (item.batchId && !(db.stock_batches || []).some(b => b.id === item.batchId && b.orgId === invoice.orgId && b.productId === item.productId)) fail(400, 'Invalid batch.');
  }
  if (!saleDocument(invoice) || !postedDocument(invoice)) return;
  const seenSerials = new Set<string>();
  const without = { ...db, invoices: db.invoices.filter(i => i.id !== invoice.id) };
  for (const item of invoice.items || []) {
    const p = db.products.find(p => p.id === item.productId && p.orgId === invoice.orgId); if (!p?.trackStock) continue;
    const wid = item.warehouseId || mainWarehouse;
    if (wid !== mainWarehouse && !(db.warehouses || []).some(w => w.id === wid && w.orgId === invoice.orgId && w.active)) fail(400, 'Choose an active warehouse in this workspace.');
    const historical = old && postedDocument(old) && old.createdAt < p.advancedTrackedFrom;
    if (p.trackingMode === 'batch' && !historical) {
      const batch = (db.stock_batches || []).find(b => b.id === item.batchId && b.productId === p.id && b.orgId === p.orgId);
      if (!batch) fail(400, `${p.productName}: choose a batch in Quick billing.`);
      if (batch.expiryDate && batch.expiryDate < invoice.invoiceDate) fail(409, `Batch ${batch.number} expired on ${batch.expiryDate}.`);
    }
    if (item.batchId && !(db.stock_batches || []).some(b => b.id === item.batchId && b.orgId === p.orgId && b.productId === p.id)) fail(400, 'Invalid batch.');
    if (p.trackingMode === 'serial' && !historical) {
      if (!Number.isInteger(item.quantity) || !Array.isArray(item.serialNumbers) || item.serialNumbers.length !== item.quantity) fail(400, `${p.productName}: select one serial/IMEI for each unit in Quick billing.`);
      for (const number of item.serialNumbers) {
        const serial = (db.stock_serials || []).find(s => s.orgId === p.orgId && s.productId === p.id && s.number === number);
        const status = serial && serialState(without, serial);
        if (!status?.available || status.warehouseId !== wid || seenSerials.has(`${p.id}:${number}`)) fail(409, `Serial ${number} is unavailable or selected twice.`);
        seenSerials.add(`${p.id}:${number}`);
      }
    }
  }
}
export function warehouseSnapshot(db: DB, orgId: string) {
  const locations = [{ id: mainWarehouse, orgId, name: 'Main warehouse', active: true }, ...(db.warehouses || []).filter(w => w.orgId === orgId)];
  return { locations, stock: db.products.filter(p => p.orgId === orgId && p.trackStock).flatMap(p => locations.map(w => ({ productId: p.id, warehouseId: w.id, quantity: warehouseQuantity(db, p, w.id), totalQuantity: stockQuantity(db, p) }))), batches: (db.stock_batches || []).filter(b => b.orgId === orgId).map(b => ({ ...b, quantity: batchQuantity(db, b), locations: locations.map(w => ({ warehouseId: w.id, quantity: batchQuantity(db, b, w.id) })) })), serials: (db.stock_serials || []).filter(s => s.orgId === orgId).map(s => serialState(db, s)) };
}
