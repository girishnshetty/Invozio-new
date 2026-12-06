import React, { useEffect, useMemo, useState } from 'react';
import { LayoutDashboard, FileText, Users, Package, CreditCard, BarChart3, Settings, Search, Bell, Menu, X, LogOut, Repeat2, Upload, ChevronDown, ArrowUpRight, Plus, Receipt, ShieldCheck, MessageCircle, RotateCcw } from 'lucide-react';
import { Invoice, CompanySettings, User } from './types';
import { SaaSStore, api, post, notify } from './utils/saasStore';
import { DEFAULT_COMPANY_SETTINGS } from './utils/helpers';
import { readPref, prefKey, money, today } from './utils/billing';
import { Brand, Dialog, Empty, Pill } from './components/StudioUI';
import { StudioLanding } from './components/StudioLanding';
import { PricingPage } from './components/PricingPage';
import { StudioAuth } from './components/StudioAuth';
import { StudioRegister } from './components/StudioRegister';
import { StudioInvoice, SecurePortal } from './components/StudioInvoice';
import { StudioSettings, RecurringView, ImportView } from './components/StudioTools';
import { PlanSelection } from '../shared/pricing';
import './studio.css';
import './enterprise-theme.css';
import './operations.css';
import './ui-refinements.css';
import './expansion.css';
import './premium.css';
const EnterpriseWorkspace=React.lazy(()=>import('./components/EnterpriseWorkspace').then(m=>({default:m.EnterpriseWorkspace})));
const ProjectWorkspace=React.lazy(()=>import('./components/PremiumWorkspace').then(m=>({default:m.ProjectWorkspace})));
const ForecastWorkspace=React.lazy(()=>import('./components/PremiumWorkspace').then(m=>({default:m.ForecastWorkspace})));
const ControlsWorkspace=React.lazy(()=>import('./components/PremiumWorkspace').then(m=>({default:m.ControlsWorkspace})));
const CustomerAccessWorkspace=React.lazy(()=>import('./components/PremiumWorkspace').then(m=>({default:m.CustomerAccessWorkspace})));
const CurrencyWorkspace=React.lazy(()=>import('./components/PremiumWorkspace').then(m=>({default:m.CurrencyWorkspace})));
const DeveloperWorkspace=React.lazy(()=>import('./components/PremiumWorkspace').then(m=>({default:m.DeveloperWorkspace})));
const CustomerWorkspacePortal=React.lazy(()=>import('./components/PremiumWorkspace').then(m=>({default:m.CustomerWorkspacePortal})));
import './components/pricing.css';
const RefundRegister = React.lazy(() => import('./components/RefundRegister').then(m => ({ default: m.RefundRegister })));
const GSTWorkspace = React.lazy(() => import('./components/GSTWorkspace').then(m => ({ default: m.GSTWorkspace })));
const SecuritySessions = React.lazy(() => import('./components/SecuritySessions').then(m => ({ default: m.SecuritySessions })));
const BillingWorkspace = React.lazy(() => import('./components/LaunchWorkspace').then(m => ({ default: m.BillingWorkspace })));
const OperationsHub = React.lazy(() => import('./components/OperationsHub').then(m => ({ default: m.OperationsHub })));
const OperationalHealth = React.lazy(() => import('./components/OperationsHub').then(m => ({ default: m.OperationalHealth })));
const OfflineWorkspace = React.lazy(() => import('./components/OfflineWorkspace').then(m => ({ default: m.OfflineWorkspace })));
const WarehouseOperations = React.lazy(() => import('./components/WarehouseOperations').then(m => ({ default: m.WarehouseOperations })));
const CatalogueManager = React.lazy(() => import('./components/RetailWorkspace').then(m => ({ default: m.CatalogueManager })));
const LoyaltyWorkspace = React.lazy(() => import('./components/RetailWorkspace').then(m => ({ default: m.LoyaltyWorkspace })));
const PublicCatalogue = React.lazy(() => import('./components/RetailWorkspace').then(m => ({ default: m.PublicCatalogue })));
const PrintStudio = React.lazy(() => import('./components/PrintStudio').then(m => ({ default: m.PrintStudio })));
const InventoryHub = React.lazy(() => import('./components/InventoryHub').then(m => ({ default: m.InventoryHub })));
const CustomerHub = React.lazy(() => import('./components/CustomerHub').then(m => ({ default: m.CustomerHub })));
const BillingDesk = React.lazy(() => import('./components/BillingDesk').then(m => ({ default: m.BillingDesk })));
const CreditNotes = React.lazy(() => import('./components/BusinessIntelligence').then(m => ({ default: m.CreditNotes })));
const BusinessIntelligence = React.lazy(() => import('./components/BusinessIntelligence').then(m => ({ default: m.BusinessIntelligence })));

const StudioOverview = React.lazy(() => import('./components/StudioOverview').then(module => ({ default: module.StudioOverview })));
const PaymentsLedger = React.lazy(() => import('./components/PaymentWorkspace').then(module => ({ default: module.PaymentWorkspace })));
const BankReconciliation = React.lazy(() => import('./components/BankReconciliation').then(module => ({ default: module.BankReconciliation })));
const Receivables = React.lazy(() => import('./components/StudioOverview').then(module => ({ default: module.Receivables })));
const InvoiceFormView = React.lazy(() => import('./components/InvoiceFormView').then(module => ({ default: module.InvoiceFormView })));
const CustomerMasterView = React.lazy(() => import('./components/CustomerMasterView').then(module => ({ default: module.CustomerMasterView })));
const ProductMasterView = React.lazy(() => import('./components/ProductMasterView').then(module => ({ default: module.ProductMasterView })));
const ExpenseListView = React.lazy(() => import('./components/ExpenseListView').then(module => ({ default: module.ExpenseListView })));
const ReportsView = React.lazy(() => import('./components/ReportsView').then(module => ({ default: module.ReportsView })));
const GstToGovtView = React.lazy(() => import('./components/GstToGovtView').then(module => ({ default: module.GstToGovtView })));
const OrgUserManager = React.lazy(() => import('./components/OrgUserManager').then(module => ({ default: module.OrgUserManager })));

export default function App() {
  const [loaded, setLoaded] = useState(false); const [user, setUser] = useState<User | null>(null); const [version, setVersion] = useState(0); const [page, setPage] = useState('dashboard'); const [publicPage, setPublicPage] = useState('landing'); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [planSelection, setPlanSelection] = useState<PlanSelection | undefined>();
  const [mobile, setMobile] = useState(false); const [search, setSearch] = useState(false); const [query, setQuery] = useState(''); const [alerts, setAlerts] = useState(false); const [profile, setProfile] = useState(false); const [selectedId, setSelectedId] = useState<string | null>(null); const [editing, setEditing] = useState<Invoice | undefined>(); const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const [online, setOnline] = useState(navigator.onLine); const params = new URLSearchParams(location.search); const clientToken=params.get('client'); const portalToken = params.get('portal'); const resetToken = params.get('reset');const ssoVerify=params.get('sso')==='verify';
  async function signedIn() { await SaaSStore.refresh(); setUser(SaaSStore.getSessionUser()); setSelectedId(null); setPage((SaaSStore.getOrganisations()[0] as any)?.mfaRequired&&!(SaaSStore.getSessionUser() as any)?.mfaEnabled?'security':'dashboard'); setPublicPage('landing'); }
  async function startDemo() { setBusy(true); setError(''); try { await post('/auth/demo'); if (location.pathname !== '/') { location.assign('/'); return; } await signedIn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } }
  useEffect(() => {
    SaaSStore.loadFromDatabase().then(() => { setUser(SaaSStore.getSessionUser()); setLoaded(true); }).catch(e => { setError(e.message); setLoaded(true); });
    const changed = () => { setVersion(v => v + 1); if (SaaSStore.isOfflineMode()) setPage('offline'); }; const toastEvent = (e: Event) => setToast((e as CustomEvent).detail); const connected = () => setOnline(navigator.onLine);
    window.addEventListener('workspace:changed', changed); window.addEventListener('workspace:toast', toastEvent); window.addEventListener('online', connected); window.addEventListener('offline', connected);
    if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(async registrations => {
      await Promise.all(registrations.filter(r => !r.active?.scriptURL.endsWith('/offline-worker.js')).map(r => r.unregister()));
      if (import.meta.env.PROD) await navigator.serviceWorker.register('/offline-worker.js', { scope: '/' });
    }).catch(() => {});
    return () => { window.removeEventListener('workspace:changed', changed); window.removeEventListener('workspace:toast', toastEvent); window.removeEventListener('online', connected); window.removeEventListener('offline', connected); };
  }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 6500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 1024px)');
    const resize = () => { if (!breakpoint.matches) setMobile(false); };
    breakpoint.addEventListener('change', resize);
    return () => breakpoint.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    if (!mobile) return;
    const drawer = document.getElementById('workspace-drawer');
    const previous = document.activeElement as HTMLElement, overflow = document.body.style.overflow;
    const items = () => Array.from(drawer?.querySelectorAll<HTMLElement>('button,a[href]') || []);
    const focusFrame = requestAnimationFrame(() => drawer?.querySelector<HTMLElement>('[aria-label="Close menu"]')?.focus());
    document.body.style.overflow = 'hidden';
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = items(), first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    drawer?.addEventListener('keydown', trap);
    return () => { cancelAnimationFrame(focusFrame); drawer?.removeEventListener('keydown', trap); document.body.style.overflow = overflow; previous?.focus(); };
  }, [mobile]);
  useEffect(() => { const handler = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && user) { e.preventDefault(); setSearch(s => !s); } if (e.key === 'Escape') { setMobile(false); setAlerts(false); setProfile(false); } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler); }, [user]);
  useEffect(() => { if (!user) return; const timer = setInterval(() => { if (document.visibilityState === 'visible') SaaSStore.refresh().catch(error => { if (error.status === 401) { SaaSStore.clear(); setUser(null); setPublicPage('login'); notify('Your session has expired. Please sign in again.'); } }); }, 30000); return () => clearInterval(timer); }, [user]);
  const org: any = SaaSStore.getOrganisations()[0]; const orgId = org?.id || ''; const settings: CompanySettings = { ...DEFAULT_COMPANY_SETTINGS, ...org, businessName: org?.name || '', id: orgId };
  useEffect(()=>{if(org?.mfaRequired&&user&&!(user as any).mfaEnabled)setPage('security');},[org?.mfaRequired,user]);
  const invoices = SaaSStore.getInvoices('all'); const customers = SaaSStore.getCustomers('all'); const products = SaaSStore.getProducts('all'); const expenses = SaaSStore.getExpenses('all'); const selected = invoices.find(i => i.id === selectedId); const admin = !!user && ['org_admin', 'super_admin'].includes(user.role); const manager = !!user && ['org_admin', 'super_admin', 'manager'].includes(user.role); const editable = !!user&&!['viewer','accountant'].includes(user.role);const financialAccess=!!user&&['org_admin','super_admin','manager','accountant'].includes(user.role);
  const [lastRead, setLastRead] = useState(''); const activity = SaaSStore.getRows('events').filter(e => ['paid', 'sent', 'reminder_sent', 'review', 'viewed', 'accepted'].includes(e.type));
  useEffect(() => setLastRead(readPref('notifications-read', orgId, '')), [orgId]);
  const results = useMemo(() => {
    if (!query.trim()) return [];
    const needle = query.toLowerCase().trim();
    return [ ...invoices.map(i => ({ id: i.id, title: i.invoiceNo, detail: `${i.customerDetails.customerName} · ${money(i.grandTotal)}`, type: 'Invoice', tab: 'invoices', invoice: i })), ...customers.map(c => ({ id: c.id, title: c.customerName, detail: c.email, type: 'Customer', tab: 'customers' })), ...products.map(p => ({ id: p.id, title: p.productName, detail: p.hsnSac, type: 'Product', tab: 'products' })), ...expenses.map(e => ({ id: e.id, title: e.description || e.category, detail: `${e.date} · ${money(e.amount)}`, type: 'Expense', tab: 'expenses' })) ].filter(r => `${r.title} ${r.detail}`.toLowerCase().includes(needle)).slice(0, 15);
  }, [query, version]);
  const [recent, setRecent] = useState<string[]>([]); useEffect(() => setRecent(readPref('recent-search', orgId, [])), [orgId]);
  const navigate = (tab: string) => { if(org?.mfaRequired&&!(user as any)?.mfaEnabled)tab='security'; setPage(tab); setSelectedId(null); setEditing(undefined); setMobile(false); setProfile(false); window.scrollTo(0, 0); };
  const pick = (invoice: Invoice) => { setSelectedId(invoice.id); setMobile(false); setSearch(false); };
  async function logout() { try { await post('/auth/logout'); SaaSStore.clear(); setUser(null); setSelectedId(null); setPublicPage('landing'); setProfile(false); } catch (e: any) { notify(e.message, true); } }
  async function saveInvoice(invoice: Invoice) {
    if (!user) return;
    const value = { ...invoice, ...(editing?.offlineLocal ? { offlineLocal: true } : {}), createdBy: user.name };
    if (editing?.id) await SaaSStore.updateInvoice(value, user); else await SaaSStore.createInvoice(value, user);
    if (!customers.some(c => c.id === value.customerId)) await SaaSStore.createCustomer(value.customerDetails, user);
    setPage(value.type === 'proforma' ? 'proforma' : value.type === 'receipt' ? 'receipts' : value.type === 'purchase_order' ? 'purchase_orders' : 'invoices'); setSelectedId(value.id); setEditing(undefined); notify('Invoice saved.');
  }
  const toastNode = toast && <div className={`studio-toast ${toast.error ? 'error' : ''}`} role={toast.error ? 'alert' : 'status'}><span>{toast.message}</span><button aria-label="Dismiss notification" onClick={() => setToast(null)}><X size={16} /></button></div>;
  const catalogueSlug = location.pathname.match(/^\/shop\/([^/]+)$/)?.[1];
  if (catalogueSlug) return <React.Suspense fallback={<div className="studio-loading">Opening catalogue…</div>}><PublicCatalogue slug={catalogueSlug} /></React.Suspense>;
  if(clientToken)return <React.Suspense fallback={<div className="studio-loading">Opening customer workspace…</div>}><CustomerWorkspacePortal token={clientToken} home={()=>location.assign('/')} /></React.Suspense>;
  if (portalToken) return <><SecurePortal token={portalToken} home={() => { history.replaceState({}, '', '/'); location.reload(); }} />{toastNode}</>;
  if (!loaded) return <div className="studio-loading"><Brand /><span className="loading-line" /><p>Getting your workspace ready…</p></div>;
  if (!user || ['/pricing', '/website'].includes(location.pathname)) {
    const publicNavigate = (value: string, selection?: PlanSelection) => { if (selection) setPlanSelection(selection); if (user && ['signup', 'login'].includes(value)) { location.assign('/'); return; } setPublicPage(value); window.scrollTo(0, 0); };
    const mode = resetToken ? 'reset' : ssoVerify?'sso':publicPage;
    if (['login', 'signup', 'forgot', 'reset','sso'].includes(mode)) return <><StudioAuth key={mode} mode={mode} resetToken={resetToken || ''} onMode={value => {if(ssoVerify){history.replaceState({},'','/');location.assign('/');return;} if (resetToken) history.replaceState({}, '', '/'); publicNavigate(value); }} planSelection={planSelection} onDone={async () => { if (location.pathname !== '/') { location.assign('/'); return; } await signedIn(); }} />{toastNode}</>;
    if (['privacy', 'terms', 'contact'].includes(publicPage)) return <PublicInfo page={publicPage} back={() => publicNavigate('landing')} />;
    if (location.pathname === '/pricing') return <><PricingPage onNavigate={publicNavigate} planSelection={planSelection} />{toastNode}</>;
    return <><StudioLanding onNavigate={publicNavigate} onDemo={user ? () => location.assign('/') : startDemo} busy={busy} error={error} pricingFocus={publicPage === 'pricing' || location.pathname === '/pricing'} planSelection={planSelection} />{toastNode}</>;
  }
  const sections = [
    { name: 'WORKSPACE', links: [[LayoutDashboard, 'Overview', 'dashboard'], ...(editable ? [[Plus, 'Quick billing', 'billing']] : []), [FileText, 'Invoices', 'invoices'], [Receipt, 'Estimates', 'proforma'], [Users, 'Customers', 'customers'], [Package, 'Inventory & catalogue', 'products']] },
    {name:'CONNECTED OPERATIONS',links:[...(financialAccess?[[BarChart3,'Business operations','enterprise-suppliers']]:[]),...(editable?[[Repeat2,'Timesheets','enterprise-time']]:[]),[ShieldCheck,'Branch workspace','enterprise-branches'],[FileText,'My follow-up tasks','enterprise-tasks']]},
    { name: 'BUSINESS', links: [[CreditCard, 'Payments', 'payments'], [Receipt, 'Receipts', 'receipts'], [Upload, 'Purchases', 'purchase_orders'], [Receipt, 'Expenses', 'expenses'], ...(manager ? [[FileText,'Projects & billing','projects'],[BarChart3,'Cash-flow forecast','forecast'],[Users,'Customer workspace','customer-access'],[ShieldCheck,'Approvals & period locks','controls'],[CreditCard,'Currency invoicing','currencies'],[BarChart3, 'Command center', 'command'], [Package, 'Warehouses & traceability', 'warehouses'], [MessageCircle, 'Online catalogue & orders', 'catalogue'], [Users, 'Loyalty & rewards', 'loyalty'], [RotateCcw, 'Credit notes & returns', 'credits'], [CreditCard, 'Refund register', 'refunds'], [CreditCard, 'Bank reconciliation', 'reconciliation'], [BarChart3, 'Receivables', 'insights'], [Repeat2, 'Recurring invoices', 'recurring'], [BarChart3, 'Reports', 'reports']] : [])] },
    ...(manager ? [{ name: 'GST MANAGEMENT', links: [[BarChart3, 'GST Overview', 'gst-overview'], [Upload, 'Purchase Invoice Upload', 'gst-upload'], [FileText, 'Sales GST Summary', 'gst-sales'], [ShieldCheck, 'GSTR-2B Reconciliation', 'gst-2b'], [CreditCard, 'GST Calculator', 'gst-calculator'], [FileText, 'Quarterly GSTR-1', 'gst-gstr1'], [BarChart3, 'GSTR-3B Working', 'gst-3b'], [Repeat2, 'GST Filing History', 'gst-history']] }] : []),
    { name: 'MANAGE', links: [[FileText, 'Print studio', 'print'], [ShieldCheck, 'Security & sessions', 'security'], ...(editable ? [[Upload, 'Offline drafts & app', 'offline']] : []), ...(manager ? [[Package, 'Integrations & exports', 'integrations']] : []), ...(admin ? [[Settings,'Developer connections','developer'],[CreditCard, 'Billing & plan', 'billing-plan'], [ShieldCheck, 'System & backups', 'system']] : []), ...(editable ? [[Upload, 'Import data', 'imports']] : []), ...(admin ? [[Users, 'Team members', 'users'], [ShieldCheck, 'Activity log', 'audits'], [Settings, 'Settings', 'settings']] : [])] },
  ];
  const scopedSections=(user as any)?.branchRestricted?sections.map(s=>({...s,links:s.links.filter((l:any)=>String(l[2]).startsWith('enterprise-')||['dashboard','billing','invoices','proforma','receipts','expenses','print','security'].includes(String(l[2])))})).filter(s=>s.links.length):sections;
  const title = scopedSections.flatMap(s => s.links).find(l => l[2] === page)?.[1] || 'Workspace';
  return <div className="studio-app" style={{ '--brand-color': org?.brandColor || '#635bff' } as any}>
    {mobile && <div className="sidebar-backdrop" onClick={() => setMobile(false)} />}
    <aside id="workspace-drawer" role={mobile ? 'dialog' : undefined} aria-modal={mobile || undefined} aria-label={mobile ? 'Workspace menu' : undefined} className={`studio-sidebar ${mobile ? 'open' : ''}`}><div className="sidebar-brand"><Brand /><button className="icon-button mobile-menu" aria-label="Close menu" onClick={() => setMobile(false)}><X size={18} /></button></div><div className="workspace-identity"><span>{org?.name?.slice(0, 2).toUpperCase()}</span><div><strong>{org?.name}</strong><small>{org?.demo ? 'Sample workspace' : 'Your workspace'}</small></div><ChevronDown size={15} /></div><nav aria-label="Workspace navigation">{scopedSections.map(section => <div className="nav-section" key={section.name}><span>{section.name}</span>{section.links.map(([Icon, label, key]: any) => <button key={key} className={page === key && !selected ? 'active' : ''} onClick={() => navigate(key)}><Icon size={18} strokeWidth={1.7} /><span>{label}</span>{key === 'invoices' && <small>{invoices.filter(i => !i.type || i.type === 'invoice').length}</small>}</button>)}</div>)}</nav><div className="sidebar-bottom"><div><span className="status-dot" /><span>{org?.demo ? 'Explore freely. This is sample data.' : 'Your business, in balance.'}</span></div><button onClick={() => navigate('automations')}><MessageCircle size={16} />Services & automation<ArrowUpRight size={13} /></button></div></aside>
    <div className="studio-main"><header className="studio-topbar"><div className="row"><button className="icon-button mobile-menu" aria-label="Open menu" aria-controls="workspace-drawer" aria-expanded={mobile} onClick={() => setMobile(true)}><Menu size={21} /></button><span className="breadcrumb">Workspace<span>/</span><strong>{String(title)}</strong></span></div><div className="topbar-actions"><button className="global-search-button" onClick={() => setSearch(true)} aria-label="Search workspace"><Search size={17} /><span>Search anything…</span><kbd>⌘ K</kbd></button><div className="relative"><button className="icon-button notification-button" aria-label="Notifications" onClick={() => { setAlerts(!alerts); setProfile(false); }}>{activity.some(e => e.createdAt > lastRead) && <i />}<Bell size={19} /></button>{alerts && <div className="studio-popover notification-popover"><div className="popover-heading"><strong>Activity notifications</strong><button className="text-button" onClick={() => { const date = new Date().toISOString(); setLastRead(date); localStorage.setItem(prefKey('notifications-read', orgId), JSON.stringify(date)); }}>Mark read</button></div>{activity.length ? activity.slice(0, 7).map(e => <button key={e.id} onClick={() => { setSelectedId(e.invoiceId); setAlerts(false); }}><div><strong>{e.type.replaceAll('_', ' ')}</strong><p>{e.detail}</p><small>{new Date(e.createdAt).toLocaleString('en-IN')}</small></div>{e.createdAt > lastRead && <i className="status-dot" />}</button>) : <div className="popover-empty">You’re all caught up. Real invoice activity will appear here.</div>}</div>}</div><div className="relative"><button className="profile-button" aria-label="Account menu" onClick={() => { setProfile(!profile); setAlerts(false); }}><span>{user.name.slice(0, 2).toUpperCase()}</span><ChevronDown size={14} /></button>{profile && <div className="studio-popover profile-popover"><div><strong>{user.name}</strong><small>{user.email}</small></div>{admin && <button onClick={() => navigate('settings')}><Settings size={15} />Workspace settings</button>}<a href="/pricing"><CreditCard size={15} />Plans & pricing</a><button onClick={logout}><LogOut size={15} />Sign out</button></div>}</div></div></header>
      {org?.demo && <div className="demo-banner"><span><Sparkle />You’re exploring a sample workspace. Live payments and email are disabled.</span><button onClick={async () => { await logout(); setPublicPage('signup'); }}>Create your own workspace<ArrowUpRight size={13} /></button></div>}
      {!online && <div className="notice error">You’re offline. Existing records remain visible; reconnect before saving changes.</div>}
      <main className="studio-content" id="main-content"><React.Suspense fallback={<div className="studio-empty"><span className="loading-line" /><p className="muted">Opening your workspace…</p></div>}>
      {SaaSStore.isOfflineMode() && !['billing','billing-device','offline'].includes(page) ? <OfflineWorkspace user={user} navigate={navigate} selectInvoice={pick} /> : selected ? <StudioInvoice key={selected.id} invoice={selected} settings={settings} user={user} duplicate={() => { setEditing({ ...selected, id: "", invoiceNo: "", invoiceDate: today(), dueDate: "", status: "Pending", amountPaid: 0 }); setSelectedId(null); setPage(selected.type === "proforma" ? "create_proforma" : selected.type === "receipt" ? "create_receipt" : selected.type === "purchase_order" ? "create_purchase_order" : "create"); }} close={() => setSelectedId(null)} edit={() => { setEditing(selected); setSelectedId(null); setPage(selected.type === 'proforma' ? 'create_proforma' : selected.type === 'receipt' ? 'create_receipt' : selected.type === 'purchase_order' ? 'create_purchase_order' : 'create'); }} select={pick} /> : <>
        {page === 'dashboard' && <StudioOverview invoices={invoices} settings={settings} navigate={navigate} select={pick} />}
        {page.startsWith('gst-') && manager && <GSTWorkspace page={page} navigate={navigate} selectInvoice={pick} />}
        {['invoices', 'proforma', 'receipts', 'purchase_orders'].includes(page) && <StudioRegister key={page} settings={settings} invoices={invoices} orgId={orgId} type={page === 'proforma' ? 'proforma' : ['receipts', 'payments'].includes(page) ? 'receipt' : page === 'purchase_orders' ? 'purchase_order' : 'invoice'} role={user.role} navigate={navigate} select={pick} />}
        {page.startsWith('create') && editable && <InvoiceFormView key={`${page}-${editing?.id || 'new'}`} customers={customers} products={products} invoices={invoices} settings={settings} onSave={saveInvoice} onNavigate={navigate} editInvoice={editing} isReceipt={page === 'create_receipt'} isPurchaseOrder={page === 'create_purchase_order'} isProforma={page === 'create_proforma'} />}
        {page === 'offline' && editable && <OfflineWorkspace user={user} navigate={navigate} selectInvoice={pick} />}
        {page === 'integrations' && manager && <OperationsHub />}
        {page === 'system' && admin && <OperationalHealth />}
        {page.startsWith('enterprise-')&&<EnterpriseWorkspace key={page} page={page} navigate={navigate} selectInvoice={pick}/>}
        {page === 'projects'&&manager&&<ProjectWorkspace selectInvoice={pick}/>}
        {page === 'forecast'&&manager&&<ForecastWorkspace/>}
        {page === 'controls'&&manager&&<ControlsWorkspace selectInvoice={pick}/>}
        {page === 'customer-access'&&manager&&<CustomerAccessWorkspace/>}
        {page === 'currencies'&&manager&&<CurrencyWorkspace selectInvoice={pick}/>}
        {page === 'developer'&&admin&&<DeveloperWorkspace/>}
        {page === 'security' && <SecuritySessions />}
        {page === 'billing-plan' && admin && <BillingWorkspace />}
        {page === 'warehouses' && manager && <WarehouseOperations />}
        {page === 'catalogue' && manager && <CatalogueManager selectInvoice={pick} />}
        {page === 'loyalty' && manager && <LoyaltyWorkspace />}
        {page === 'print' && <PrintStudio settings={settings} user={user} />}
        {page === 'customers' && <CustomerHub user={user} selectInvoice={pick} />}
        {page === 'products' && <InventoryHub user={user} />}
        {['billing','billing-device'].includes(page) && editable && <BillingDesk offlineDraftMode={page === 'billing-device'} settings={settings} user={user} selectInvoice={pick} navigate={navigate} />}
        {page === 'refunds' && manager && <RefundRegister />}
        {page === 'credits' && manager && <CreditNotes settings={settings} user={user} selectInvoice={pick} />}
        {page === 'command' && manager && <BusinessIntelligence selectInvoice={pick} navigate={navigate} />}
        {page === 'expenses' && <div className="legacy-panel"><ExpenseListView expenses={expenses} orgId={orgId} currentUser={user} onRefresh={() => setVersion(v => v + 1)} /></div>}
        {page === 'payments' && <PaymentsLedger user={user} selectInvoice={pick} navigate={navigate} />}
        {page === 'reconciliation' && manager && <BankReconciliation selectInvoice={pick} />}
        {page === 'insights' && manager && <Receivables invoices={invoices} select={pick} />}
        {page === 'recurring' && manager && <RecurringView invoices={invoices} />}
        {page === 'imports' && editable && <ImportView user={user} />}
        {['settings', 'branding', 'automations'].includes(page) && admin && <StudioSettings key={page} initialTab={page === 'settings' ? 'business' : page} user={user} />}
        {page === 'users' && admin && <div className="legacy-panel"><OrgUserManager currentUser={user} onRefreshData={() => setVersion(v => v + 1)} /></div>}
        {page === 'reports' && manager && <div className="legacy-panel"><ReportsView invoices={invoices.filter(i => !i.type || i.type === 'invoice')} /><button className="btn" onClick={() => navigate('gst')}>View GST estimate<ArrowUpRight size={15} /></button></div>}
        {page === 'gst' && manager && <div className="legacy-panel"><GstToGovtView invoices={invoices} orgId={orgId} currentUser={user} /></div>}
        {page === 'audits' && admin && <div className="page-stack"><div className="page-heading"><div><span className="eyebrow">A CLEAR RECORD</span><h1>Workspace activity</h1><p>Server-recorded changes and sign-in events.</p></div></div><section className="card"><div className="studio-table-wrap"><table className="studio-table"><thead><tr><th>Who</th><th>Action</th><th>When</th></tr></thead><tbody>{SaaSStore.getAuditLogs(orgId).map(log => <tr key={log.id}><td>{log.userName}</td><td>{log.action}</td><td>{new Date(log.dateTime).toLocaleString('en-IN')}</td></tr>)}</tbody></table></div></section></div>}
      </>}
      </React.Suspense></main><footer className="workspace-footer"><span>Made for your next chapter.</span><span>Invozio · {new Date().getFullYear()}</span></footer>
    </div>
    {search && <Dialog title="Search your workspace" onClose={() => setSearch(false)}><div className="command-search"><Search size={20} /><input aria-label="Global search" autoFocus placeholder="Invoices, customers, products, expenses…" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && results[0]) { const row: any = results[0]; navigate(row.tab); if (row.invoice) pick(row.invoice); setSearch(false); } }} /></div><div className="search-results">{query ? results.length ? results.map((result: any) => <button key={`${result.type}-${result.id}`} onClick={() => { const next = [...new Set([query, ...recent])].slice(0, 5); setRecent(next); localStorage.setItem(prefKey('recent-search', orgId), JSON.stringify(next)); navigate(result.tab); if (result.invoice) pick(result.invoice); setSearch(false); }}><span className="search-type">{result.type}</span><div><strong>{result.title}</strong><small>{result.detail}</small></div><ArrowUpRight size={15} /></button>) : <Empty title="No results found" text="Try an invoice number, customer name, or product description." /> : <div className="dialog-body"><span className="eyebrow">RECENT SEARCHES</span>{recent.map(q => <button className="recent-query" key={q} onClick={() => setQuery(q)}><ClockIcon />{q}</button>)}<p className="muted">Start typing to search records in this workspace. Press Enter to open the first result.</p></div>}</div></Dialog>}
    {toastNode}
  </div>;
}
const Sparkle = () => <span aria-hidden="true">✦</span>; const ClockIcon = () => <Search size={14} />;
function PublicInfo({ page, back }: { page: string; back: () => void }) {
  return <div className="public-info"><Brand /><button className="text-button" onClick={back}>← Back to home</button><article className="card"><span className="eyebrow">INVOZIO PREVIEW</span><h1>{page === 'privacy' ? 'Privacy information' : page === 'terms' ? 'Service terms' : 'Let’s talk about your business.'}</h1>{page === 'contact' ? <><p>For product enquiries and deployment planning, contact the Invozio team.</p><a className="btn primary" href="mailto:support@invozio.in">Email support@invozio.in<ArrowUpRight size={16} /></a><p className="muted">A custom client domain requires your hosting account, DNS configuration, and a valid TLS certificate. It is not provisioned by this local preview.</p></> : page === 'privacy' ? <><p>This implementation stores account profiles, invoices, customers, products, payments, expenses, and activity records on the Node application server. Passwords are stored as salted hashes. Session cookies are HttpOnly.</p><h2>External services</h2><p>When configured, Resend receives the recipient address and invoice email content; Razorpay processes payment-link requests. AI invoice extraction sends uploaded content to Google Gemini only when you use the scan feature and the server has an API key.</p><h2>Browser storage</h2><p>The browser stores interface preferences, saved searches, and invoice drafts. Drafts may contain customer details; use a trusted device. Records from the earlier browser-only preview are preserved until you remove them yourself.</p><h2>Your workspace records</h2><p>Administrators can export workspace records from Settings. Retention, deletion requests, hosting region, and production contact information must be finalized by the business operating the hosted service.</p><p className="notice">Deployment draft: the business owner must review this page and supply their operating details before public launch.</p></> : <><p>This local preview provides invoice preparation, record management, reporting, and workflow tools. It does not file tax returns or replace professional accounting advice.</p><h2>Accounts and access</h2><p>Use accurate business information, protect your credentials, and grant team members only the access they need. Secure invoice links grant access to the document until they expire.</p><h2>Billing and integrations</h2><p>No paid subscription is activated by creating a preview workspace. Listed prices are proposed plan prices. Payment and email services require the operator’s own provider accounts and configuration.</p><h2>Before public launch</h2><p>The operator must finalize their legal identity, support contacts, subscription and cancellation conditions, refund policy, data-retention policy, and applicable service terms.</p><p className="notice">Deployment draft: this page needs business-owner review before it is used as public contractual terms.</p></>}</article></div>;
}





