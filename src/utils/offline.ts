type Row = Record<string, any>;
const databaseName = 'invozio-offline-v1';
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open(databaseName, 1); request.onupgradeneeded = () => { for (const name of ['settings','snapshot','drafts']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'id' }); }; request.onsuccess = () => resolve(request.result); request.onerror = () => reject(new Error('This browser could not open offline storage.')); });
}
async function transaction<T>(store: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await database(); return new Promise<T>((resolve, reject) => { const tx = db.transaction(store, mode), request = action(tx.objectStore(store)); let value: T; request.onsuccess = () => { value = request.result; }; tx.oncomplete = () => { db.close(); resolve(value); }; tx.onerror = () => { db.close(); reject(new Error('Offline storage failed. Check available disk space.')); }; tx.onabort = () => { db.close(); reject(new Error('Offline storage transaction was interrupted.')); }; });
}
export const offlineScope = (user: Row) => `${user.assignedOrgId}:${user.id}`;
export async function offlineSettings(): Promise<any> { return transaction('settings','readonly',s => s.get('device')); }
export async function configureOffline(user: Row, enabled: boolean) { await transaction('settings','readwrite',s => s.put({ id: 'device', enabled, scope: offlineScope(user) })); if (!enabled) await transaction('snapshot','readwrite',s => s.clear()); }
export async function cacheWorkspace(user: Row, data: Record<string, any[]>) {
  const config = await offlineSettings(); if (!config?.enabled || config.scope !== offlineScope(user)) return;
  const selected = Object.fromEntries(['organisations','customers','products','inventory','warehouses','warehouse_stock','stock_batches','stock_serials'].map(table => [table, data[table] || []]));
  await transaction('snapshot','readwrite',s => s.put({ id: 'device', scope: config.scope, user, data: selected, cachedAt: new Date().toISOString(), expiresAt: Date.now() + 12 * 3600000 }));
}
export async function readOfflineWorkspace() { const config = await offlineSettings(); if (!config?.enabled) return null; const snapshot: any = await transaction('snapshot','readonly',s => s.get('device')); return snapshot?.scope === config.scope && snapshot.expiresAt > Date.now() ? snapshot : null; }
export async function clearOfflineSession() { await transaction('settings','readwrite',s => s.clear()); await transaction('snapshot','readwrite',s => s.clear()); }
export async function listOfflineDrafts(user: Row) { const rows: any[] = await transaction('drafts','readonly',s => s.getAll()); return rows.filter(r => r.scope === offlineScope(user)); }
export async function saveOfflineDraft(user: Row, invoice: Row) { const row = { id: invoice.id, scope: offlineScope(user), invoice: { ...invoice, offlineLocal: true, offlineDraft: true, workflow: 'draft', amountPaid: 0, status: 'Pending', invoiceNo: invoice.offlineLocal ? invoice.invoiceNo : `OFF-${invoice.id.slice(0,8).toUpperCase()}` }, savedAt: new Date().toISOString(), discarded: false }; await transaction('drafts','readwrite',s => s.put(row)); return row.invoice; }
export async function discardOfflineDraft(user: Row, rowId: string, discarded = true) { const own = (await listOfflineDrafts(user)).find(r => r.id === rowId); if (!own) throw new Error('Offline draft not found in this account.'); await transaction('drafts','readwrite',s => s.put({ ...own, discarded })); }
export async function removeSyncedDraft(user: Row, rowId: string) { const own = (await listOfflineDrafts(user)).find(r => r.id === rowId); if (own) await transaction('drafts','readwrite',s => s.delete(rowId)); }
