import { cacheWorkspace, readOfflineWorkspace, offlineSettings, configureOffline, clearOfflineSession, listOfflineDrafts, saveOfflineDraft, removeSyncedDraft } from './offline';
import { User, Organisation, Customer, Product, Invoice, Expense, AuditLog } from '../types';
export async function api<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${url}`, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'The request could not be completed.'), { status: response.status });
  return data;
}
export const post = <T = any>(url: string, data: any = {}) => api<T>(url, { method: 'POST', body: JSON.stringify(data) });
let state: Record<string, any[]> = {};
let user: User | null = null;
let offlineMode = false;
let offlineCachedAt = '';
async function useOfflineCopy() { const snapshot = await readOfflineWorkspace(); if (!snapshot) throw new Error('No enabled offline copy is available. Connect to the server and enable offline drafts first.'); user = snapshot.user; state = snapshot.data; offlineMode = true; offlineCachedAt = snapshot.cachedAt; state.invoices = (await listOfflineDrafts(user!)).filter(d => !d.discarded).map(d => d.invoice); changed(); }
let integrations = { email: false, payments: false, paymentWebhooks: false, appUrl: false, aiExtraction: false };
let pending = Promise.resolve();
const read = <T,>(table: string): T[] => (state[table] || []) as T[];
const changed = () => window.dispatchEvent(new Event('workspace:changed'));
export const notify = (message: string, error = false) => window.dispatchEvent(new CustomEvent('workspace:toast', { detail: { message, error } }));
async function refresh() {
  if (!navigator.onLine) { await useOfflineCopy(); return; }
  const result = await api('/workspace'); state = result.data; user = result.user; integrations = result.integrations; offlineMode = false;
  const queued = await listOfflineDrafts(user!).catch(() => []); state.invoices = [...state.invoices, ...queued.filter(d => !d.discarded && !state.invoices.some(i => i.id === d.id)).map(d => d.invoice)];
  await cacheWorkspace(user!, state).catch(() => notify('Offline copy could not be updated. Check device storage.', true)); changed();
}
function write(table: string, row: any): Promise<void> {
  if (row.offlineLocal || offlineMode || !navigator.onLine) return (async () => {
    if (table !== 'invoices' || !user || (row.type && row.type !== 'invoice')) throw new Error('Only new sales-invoice drafts can be saved offline.');
    if (read<any>('invoices').some(i => i.id === row.id && !i.offlineLocal)) throw new Error('Existing server documents are read-only offline.');
    const config = await offlineSettings();
    const knownDraft = (await listOfflineDrafts(user)).some(d => d.id === row.id);
    if (!knownDraft && (!config?.enabled || config.scope !== `${user.assignedOrgId}:${user.id}`)) throw new Error('Enable offline drafts on this device while connected first.');
    const saved = await saveOfflineDraft(user, row); state.invoices = [saved, ...read<any>('invoices').filter(i => i.id !== row.id)]; changed(); notify('Saved on this device as an unpaid draft. Review and sync when connected.');
  })();
  pending = pending.then(async () => {
    try { await api(`/data/${table}/${encodeURIComponent(row.id)}`, { method: 'PUT', body: JSON.stringify(row) }); await refresh(); }
    catch (error: any) { notify(error.message, true); throw error; }
  });
  const result = pending; pending = pending.catch(() => {}); return result;
}
async function remove(table: string, rowId: string) {
  try { await api(`/data/${table}/${encodeURIComponent(rowId)}`, { method: 'DELETE' }); await refresh(); }
  catch (error: any) { notify(error.message, true); throw error; }
}
// Records are scoped by the authenticated server session. Passwords and session tokens never enter localStorage.
export const SaaSStore = {
  async loadFromDatabase() { try { const result = await api('/session'); user = result.user; if (user) await refresh(); else { state = {}; offlineMode = false; await clearOfflineSession().catch(() => {}); changed(); } } catch (error: any) { if (error.status) throw error; await useOfflineCopy(); } },
  refresh,
  getSessionUser: () => user,
  isOfflineMode: () => offlineMode,
  offlineCachedAt: () => offlineCachedAt,
  async enableOffline(enabled: boolean) { if (!user) throw new Error('Sign in first.'); await configureOffline(user, enabled); if (enabled) await cacheWorkspace(user, state); },
  async syncOfflineDraft(rowId: string) { if (!user || !navigator.onLine) throw new Error('Connect and sign in before syncing.'); const actor = user; const entry = (await listOfflineDrafts(actor)).find(d => d.id === rowId && !d.discarded); if (!entry) throw new Error('Offline draft not found.'); const response = await api('/data/invoices/' + encodeURIComponent(rowId), { method: 'PUT', body: JSON.stringify({ ...entry.invoice, offlineDraft: true }) }); await removeSyncedDraft(actor, rowId); await refresh(); return response; },
  getIntegrations: () => integrations,
  clear() { state = {}; user = null; offlineMode = false; void clearOfflineSession().catch(() => {}); changed(); },
  getOrganisations: (): Organisation[] => read('organisations'),
  getUsers: (): User[] => read('users'),
  getCustomers: (_orgId: string): Customer[] => read('customers'),
  getProducts: (_orgId: string): Product[] => read('products'),
  getInvoices: (_orgId: string): Invoice[] => read('invoices'),
  getExpenses: (_orgId: string): Expense[] => read('expenses'),
  getAuditLogs: (_orgId: string): AuditLog[] => read('audit_logs'),
  getRows: (table: string): any[] => read(table),
  createOrganisation: (row: Organisation, _actor: User): any => write('organisations', row),
  updateOrganisation: (row: Organisation, _actor: User) => write('organisations', row),
  toggleOrganisationActive: (rowId: string, isActive: boolean, _actor: User) => write('organisations', { ...read<any>('organisations').find(o => o.id === rowId), id: rowId, isActive }),
  deleteOrganisation: (rowId: string, _actor: User) => remove('organisations', rowId),
  createUser: (row: User, _actor: User): any => write('users', row),
  updateUser: (row: User, _actor: User) => write('users', row),
  deleteUser: (rowId: string, _actor: User) => remove('users', rowId),
  createCustomer: (row: Customer, _actor: User) => write('customers', row),
  updateCustomer: (row: Customer, _actor: User) => write('customers', row),
  deleteCustomer: (rowId: string, _orgId: string, _actor: User) => remove('customers', rowId),
  createProduct: (row: Product, _actor: User) => write('products', row),
  updateProduct: (row: Product, _actor: User) => write('products', row),
  deleteProduct: (rowId: string, _orgId: string, _actor: User) => remove('products', rowId),
  createInvoice: (row: Invoice, _actor: User) => write('invoices', row),
  updateInvoice: (row: Invoice, _actor: User) => write('invoices', row),
  deleteInvoice: (rowId: string, _orgId: string, _actor: User) => remove('invoices', rowId),
  updateInvoicePaymentStatus(rowId: string, status: any, date: string, mode: string, ref: string, _orgId: string, _actor: User) { return write('invoices', { ...read<any>('invoices').find(i => i.id === rowId), status, paymentDate: date, paymentMode: mode, transactionRef: ref }); },
  createExpense: (row: Expense, _actor: User) => write('expenses', row),
  updateExpense: (row: Expense, _actor: User) => write('expenses', row),
  deleteExpense: (rowId: string, _orgId: string, _actor: User) => remove('expenses', rowId),
  saveInvoices: (_rows: Invoice[]) => { throw new Error('Use individual invoice updates.'); },
  saveOrganisations: (_rows: Organisation[]) => {}, saveUsers: (_rows: User[]) => {}, saveCustomers: (_rows: Customer[]) => {}, saveProducts: (_rows: Product[]) => {}, saveExpenses: (_rows: Expense[]) => {}, saveAuditLogs: (_rows: AuditLog[]) => {},
  addAuditLog(..._args: any[]) { /* The server records audits for every mutation. */ },
  exportAllData: () => JSON.stringify(state, null, 2),
};
