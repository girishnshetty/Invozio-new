import React, { useState, useEffect } from 'react';
import { Organisation, User, UserRole } from '../types';
import { SaaSStore } from '../utils/saasStore';
import { ConfirmModal } from './ConfirmModal';
import { 
  Building, 
  Users, 
  ShieldAlert, 
  Shield,
  Plus, 
  Edit, 
  CheckCircle, 
  XCircle, 
  Search, 
  Trash2, 
  History, 
  TrendingUp, 
  FileText, 
  Receipt,
  Mail,
  Phone,
  Lock,
  Globe,
  Settings,
  AlertTriangle
} from 'lucide-react';

interface SuperAdminManagerProps {
  currentUser: User;
  onRefreshData: () => void;
  onSwitchOrg?: (orgId: string) => void;
  forcedTab?: 'sys_dashboard' | 'sys_users' | 'sys_audits';
}

export const SuperAdminManager: React.FC<SuperAdminManagerProps> = ({ currentUser, onRefreshData, onSwitchOrg, forcedTab }) => {
  const [activeTab, setActiveTab] = useState<'sys_dashboard' | 'sys_users' | 'sys_audits'>('sys_dashboard');
  
  useEffect(() => {
    if (forcedTab) {
      setActiveTab(forcedTab);
    }
  }, [forcedTab]);
  
  // Data lists
  const [orgs, setOrgs] = useState<Organisation[]>(() => SaaSStore.getOrganisations());
  const [users, setUsers] = useState<User[]>(() => SaaSStore.getUsers());
  const [audits, setAudits] = useState(() => SaaSStore.getAuditLogs('all'));
  const [allInvoices, setAllInvoices] = useState(() => SaaSStore.getInvoices('all'));

  // Search filters
  const [orgSearch, setOrgSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');

  // Modals for Organisations
  const [isOrgModalOpen, setIsOrgModalOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<Organisation | null>(null);
  const [orgToDelete, setOrgToDelete] = useState<string | null>(null);

  // Modals for Users
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userToDelete, setUserToDelete] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState('');

  // Form states for Organistation
  const [orgForm, setOrgForm] = useState({
    name: '',
    gstin: '',
    pan: '',
    address: '',
    email: '',
    phone: '',
    accountName: '',
    accountNumber: '',
    ifsc: '',
    accountType: 'Current',
    bankName: '',
    upiId: '',
    invoicePrefix: '',
    receiptPrefix: '',
    purchaseOrderPrefix: '',
    financialYear: '2026-27',
    termsAndConditions: '',
    signatureUrl: '',
    logoUrl: '',
    isActive: true,
    plan: 'basic' as 'basic' | 'advanced' | 'enterprise'
  });

  // Form states for User
  const [userForm, setUserForm] = useState<{name: string; email: string; mobile: string; password: string; role: UserRole; isActive: boolean; assignedOrgId?: string}>({
    name: '',
    email: '',
    mobile: '',
    password: 'password',
    role: 'org_admin' as UserRole,
    isActive: true,
    
  });

  const [formError, setFormError] = useState('');

  const refreshLists = () => {
    setOrgs(SaaSStore.getOrganisations());
    setUsers(SaaSStore.getUsers());
    setAudits(SaaSStore.getAuditLogs('all'));
    setAllInvoices(SaaSStore.getInvoices('all'));
    onRefreshData();
  };

  // Stats calculation
  
  
  const totalUsers = users.length;
  const totalInvs = allInvoices.filter(i => i.type !== 'receipt').length;
  const totalRecs = allInvoices.filter(i => i.type === 'receipt').length;
  
  // Cross-organisation total revenue (sum of grandTotal of non-cancelled invoices + receipts)
  const totalRevenue = allInvoices
    .filter(i => i.status !== 'Cancelled')
    .reduce((sum, i) => sum + i.grandTotal, 0);

  // Organisation Handlers
  const handleOpenOrgCreate = () => {
    setEditingOrg(null);
    setOrgForm({
      name: '',
      gstin: '',
      pan: '',
      address: '',
      email: '',
      phone: '',
      accountName: '',
      accountNumber: '',
      ifsc: '',
      accountType: 'Current',
      bankName: '',
      upiId: '',
      invoicePrefix: '',
      receiptPrefix: '',
    purchaseOrderPrefix: '',
      financialYear: '2026-27',
      termsAndConditions: '',
      signatureUrl: '',
      logoUrl: '',
      isActive: true,
      plan: 'basic'
    });
    setFormError('');
    setIsOrgModalOpen(true);
  };

  const handleOpenOrgEdit = (org: Organisation) => {
    setEditingOrg(org);
    setOrgForm({
      name: org.name,
      gstin: org.gstin,
      pan: org.pan,
      address: org.address,
      email: org.email,
      phone: org.phone,
      accountName: org.accountName,
      accountNumber: org.accountNumber,
      ifsc: org.ifsc,
      accountType: org.accountType,
      bankName: org.bankName,
      upiId: org.upiId,
      invoicePrefix: org.invoicePrefix,
      receiptPrefix: org.receiptPrefix,
      purchaseOrderPrefix: org.purchaseOrderPrefix || 'PUR',
      financialYear: org.financialYear,
      termsAndConditions: org.termsAndConditions || '',
      signatureUrl: org.signatureUrl || '',
      logoUrl: org.logoUrl || '',
      isActive: org.isActive,
      plan: org.plan || 'basic'
    });
    setFormError('');
    setIsOrgModalOpen(true);
  };

  const handleOrgSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    // Validations
    if (!orgForm.name.trim()) return setFormError('Organisation Name is required.');
    if (!orgForm.gstin.trim()) return setFormError('GST IN format is required.');
    if (!orgForm.pan.trim()) return setFormError('PAN detail is required.');
    if (!orgForm.invoicePrefix.trim()) return setFormError('Invoice Prefix is required.');
    if (!orgForm.receiptPrefix.trim()) return setFormError('Receipt Prefix is required.');

    if (editingOrg) {
      const updated: Organisation = { ...editingOrg, ...orgForm };
      SaaSStore.updateOrganisation(updated, currentUser);
    } else {
      const newOrg: Organisation = {
        id: 'org-' + Date.now(),
        ...orgForm
      };
      SaaSStore.createOrganisation(newOrg, currentUser);
    }

    setIsOrgModalOpen(false);
    refreshLists();
  };

  const handleToggleOrg = (orgId: string, currentStatus: boolean) => {
    SaaSStore.toggleOrganisationActive(orgId, !currentStatus, currentUser);
    refreshLists();
  };

  const handleUpdateOrgPlan = (org: Organisation, plan: 'basic' | 'advanced' | 'enterprise') => {
    const updated = { ...org, plan };
    SaaSStore.updateOrganisation(updated, currentUser);
    refreshLists();
  };

  // User Handlers
  const handleOpenUserCreate = () => {
    setEditingUser(null);
    setUserForm({
      name: '',
      email: '',
      mobile: '',
      password: 'password',
      role: 'org_admin',
      isActive: true,
      
    });
    setFormError('');
    setIsUserModalOpen(true);
  };

  const handleOpenUserEdit = (user: User) => {
    setEditingUser(user);
    setUserForm({
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      password: user.password || 'password',
      role: user.role,
      isActive: user.isActive,
      
    });
    setFormError('');
    setIsUserModalOpen(true);
  };

  const handleUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!userForm.name.trim()) return setFormError('User Name is required.');
    if (!userForm.email.trim()) return setFormError('Email address is required.');
    if (!userForm.mobile.trim()) return setFormError('Mobile number is required.');
    

    if (editingUser) {
      const updated: User = { 
        ...editingUser, 
        name: userForm.name,
        email: userForm.email,
        mobile: userForm.mobile,
        password: userForm.password,
        role: userForm.role,
        isActive: userForm.isActive,
        
      };
      SaaSStore.updateUser(updated, currentUser);
    } else {
      const newUser: User = {
        id: 'user-' + Date.now(),
        name: userForm.name,
        email: userForm.email,
        mobile: userForm.mobile,
        password: userForm.password,
        role: userForm.role,
        isActive: userForm.isActive,
        
      };
      SaaSStore.createUser(newUser, currentUser);
    }

    setIsUserModalOpen(false);
    refreshLists();
  };

  const handleDeleteUser = (userId: string) => {
    if (userId === currentUser.id) {
      setAlertMessage('Forbidden: You cannot delete your own Super Admin account.');
      return;
    }
    setUserToDelete(userId);
  };

  const confirmDeleteUser = () => {
    if (userToDelete) {
      SaaSStore.deleteUser(userToDelete, currentUser);
      refreshLists();
      setUserToDelete(null);
    }
  };

  const handleDeleteOrg = (orgId: string) => {
    setOrgToDelete(orgId);
  };

  const confirmDeleteOrg = () => {
    if (orgToDelete) {
      SaaSStore.deleteOrganisation(orgToDelete, currentUser);
      refreshLists();
      setOrgToDelete(null);
    }
  };

  const handleToggleUserStatus = (user: User) => {
    if (user.id === currentUser.id) {
      setAlertMessage('Forbidden: You cannot deactivate your own Super Admin account.');
      return;
    }
    const updated = { ...user, isActive: !user.isActive };
    SaaSStore.updateUser(updated, currentUser);
    refreshLists();
  };

  // Image Upload Helper for Logo/Signature (Base64 conversion)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, field: 'logoUrl' | 'signatureUrl') => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setOrgForm(prev => ({ ...prev, [field]: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  // Filters
  const filteredOrgs = orgs.filter(o => 
    (o.name || '').toLowerCase().includes(orgSearch.toLowerCase()) ||
    (o.gstin || '').toLowerCase().includes(orgSearch.toLowerCase()) ||
    (o.email || '').toLowerCase().includes(orgSearch.toLowerCase())
  );

  const filteredUsers = users.filter(u => 
    (u.name || '').toLowerCase().includes(userSearch.toLowerCase()) ||
    (u.email || '').toLowerCase().includes(userSearch.toLowerCase()) ||
    (u.role || '').toLowerCase().includes(userSearch.toLowerCase())
  );

  const filteredAudits = audits.filter(a => 
    (a.userName || '').toLowerCase().includes(auditSearch.toLowerCase()) ||
    (a.action || '').toLowerCase().includes(auditSearch.toLowerCase()) ||
    (a.organisationName || '').toLowerCase().includes(auditSearch.toLowerCase())
  );

  return (
    <div className="space-y-6 font-sans">
      
      {/* Tab bar header */}
      <div className="flex border-b border-slate-200">
        <button
          onClick={() => setActiveTab('sys_dashboard')}
          className={`px-4 py-2 text-xs font-bold uppercase tracking-wider border-b-2 cursor-pointer transition ${
            activeTab === 'sys_dashboard' ? 'border-[#FACC15] text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Admin Dashboard
        </button>
        
        <button
          onClick={() => setActiveTab('sys_users')}
          className={`px-4 py-2 text-xs font-bold uppercase tracking-wider border-b-2 cursor-pointer transition ${
            activeTab === 'sys_users' ? 'border-[#FACC15] text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Users & Credentials ({totalUsers})
        </button>
        <button
          onClick={() => setActiveTab('sys_audits')}
          className={`px-4 py-2 text-xs font-bold uppercase tracking-wider border-b-2 cursor-pointer transition ${
            activeTab === 'sys_audits' ? 'border-[#FACC15] text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Security Audits
        </button>
      </div>

      {/* DASHBOARD TAB */}
      {activeTab === 'sys_dashboard' && (
        <div className="space-y-6">
          {/* Stats matrix */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            

            <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Global User Accounts</span>
                <div className="text-2xl font-bold text-slate-800 mt-1">{totalUsers}</div>
                <span className="text-[10px] text-slate-500 font-mono">Pre-allocated logins</span>
              </div>
              <div className="p-3 rounded-lg bg-orange-50 text-orange-600">
                <Users className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Global Sales ledger</span>
                <div className="text-2xl font-bold text-slate-800 mt-1">₹{totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
                <span className="text-[10px] text-slate-500 font-bold mt-1.5 inline-block">{totalInvs} Invoices &bull; {totalRecs} Receipts</span>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50 text-emerald-600">
                <TrendingUp className="w-6 h-6 animate-pulse" />
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Audited operations</span>
                <div className="text-2xl font-bold text-slate-800 mt-1">{audits.length}</div>
                <span className="text-[9px] text-[#EAB308] bg-[#EAB308]/15 px-1.5 py-0.5 rounded font-mono font-bold mt-1.5 inline-block">ISO Compliant Logger</span>
              </div>
              <div className="p-3 rounded-lg bg-yellow-50 text-yellow-600">
                <History className="w-6 h-6" />
              </div>
            </div>
          </div>

          {/* Quick Info Alerts */}
          <div className="p-4 bg-slate-900 text-white rounded-xl flex items-center gap-4 border border-slate-800">
            <ShieldAlert className="w-10 h-10 text-[#FACC15] flex-shrink-0" />
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#FACC15]">Super Administration Account Authorization level</h4>
              <p className="text-xs text-slate-300 mt-1 leading-normal">
                You are authenticated as a System Administrator. You can manage access, configure company structures, and check audit logs across the application.
              </p>
            </div>
          </div>

          {/* Recent Audit Logs Dashboard Preview */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Critical Core Events Audited</h3>
              <button 
                onClick={() => setActiveTab('sys_audits')}
                className="text-[10px] font-bold text-amber-600 hover:underline uppercase tracking-wider"
              >
                View Registers
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {audits.slice(0, 5).map((log) => (
                <div key={log.id} className="py-2.5 flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-semibold text-slate-850">{log.action}</p>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400">
                      <span className="font-bold text-slate-500 font-mono">{log.userName}</span>
                      <span>&bull;</span>
                      <span className="bg-slate-100 px-1 py-0.2 rounded font-semibold text-slate-500">{log.organisationName}</span>
                      {log.ipAddress && (
                        <>
                          <span>&bull;</span>
                          <span className="font-mono">IP: {log.ipAddress}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">{new Date(log.dateTime).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* WORKSPACES TAB */}
      

      {/* USERS TAB */}
      {activeTab === 'sys_users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-3">
            <div className="relative w-full sm:max-w-xs">
              <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400" />
              </span>
              <input 
                type="text"
                placeholder="Search users..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                className="pl-8 pr-4 py-1.5 w-full border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-[#FACC15]"
              />
            </div>
            <button
              onClick={handleOpenUserCreate}
              className="px-3.5 py-1.5 bg-[#FACC15] hover:bg-[#E2B710] text-slate-900 rounded-lg font-bold text-xs uppercase tracking-wider flex items-center gap-1 cursor-pointer w-full sm:w-auto justify-center"
            >
              <Plus className="w-4 h-4" />
              Add System User
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-705 border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase tracking-wider text-[10px] font-bold text-slate-500">
                  <tr>
                    <th className="p-3">User Details</th>
                    <th className="p-3">Contact info</th>
                    <th className="p-3">Role Type</th>
                    <th className="p-3">Assigned Organisation</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-sans">
                  {filteredUsers.map((user) => {
                    const assignedOrg = null;
                    return (
                      <tr key={user.id} className="hover:bg-slate-50/50">
                        <td className="p-3 font-semibold text-slate-900">
                          <div>{user.name}</div>
                          {user.password && <div className="text-[9px] text-slate-400 font-mono mt-0.5">Password hash: {user.password}</div>}
                        </td>
                        <td className="p-3 space-y-0.5 font-mono text-[11px] text-slate-600">
                          <div>{user.email}</div>
                          <div className="text-[10px] text-slate-400 font-sans">{user.mobile}</div>
                        </td>
                        <td className="p-3">
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded uppercase tracking-wider ${
                            user.role === 'super_admin' ? 'bg-purple-100 text-purple-700' :
                            user.role === 'org_admin' ? 'bg-amber-100 text-amber-850' :
                            user.role === 'manager' ? 'bg-purple-100 text-purple-700' :
                            user.role === 'staff' ? 'bg-blue-100 text-blue-700' :
                            user.role === 'viewer' ? 'bg-slate-100 text-slate-700' : 'bg-gray-100 text-gray-700'
                          }`}>
                            {user.role.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="p-3 font-sans font-semibold text-[#0F172A] uppercase">
                          {user.role === 'super_admin' ? (
                            <span className="text-purple-700 text-[10px] font-bold bg-purple-50 px-1 rounded">ALL SECTOR LEDGERS</span>
                          ) : (
                            assignedOrg ? assignedOrg.name : 'Unassigned error'
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                            user.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {user.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex justify-end gap-1">
                            <button
                              onClick={() => handleToggleUserStatus(user)}
                              className={`p-1 border border-slate-200 rounded cursor-pointer ${
                                user.isActive ? 'hover:border-amber-500 hover:bg-amber-50 text-slate-500 hover:text-amber-700' : 'hover:border-emerald-500 hover:bg-emerald-50 text-slate-500 hover:text-emerald-700'
                              }`}
                              title={user.isActive ? "Deactivate user" : "Activate user"}
                            >
                              <Shield className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleOpenUserEdit(user)}
                              className="p-1 border border-slate-200 hover:border-[#FACC15] hover:bg-[#FACC15]/10 text-slate-500 hover:text-slate-950 rounded cursor-pointer"
                              title="Edit user details"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteUser(user.id)}
                              className="p-1 border border-slate-200 hover:border-red-500 hover:bg-rose-100/40 text-slate-500 hover:text-red-600 rounded cursor-pointer"
                              title="Delete user account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECURITY AUDIT LOGS TAB */}
      {activeTab === 'sys_audits' && (
        <div className="space-y-4">
          <div className="relative max-w-xs">
            <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400" />
            </span>
            <input 
              type="text"
              placeholder="Search audit trail..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              className="pl-8 pr-4 py-1.5 w-full border border-slate-200 rounded-lg text-xs focus:outline-none"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase tracking-wider text-[10px] font-bold text-slate-500">
                  <tr>
                    <th className="p-3">Timestamp</th>
                    <th className="p-3">User</th>
                    <th className="p-3">Company Scope</th>
                    <th className="p-3">Action Description</th>
                    <th className="p-3 text-right">Terminal Source IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-sans text-slate-705">
                  {filteredAudits.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/20">
                      <td className="p-3 font-mono text-[10.5px] text-slate-400 whitespace-nowrap">
                        {new Date(log.dateTime).toLocaleString()}
                      </td>
                      <td className="p-3 font-semibold text-slate-800">
                        {log.userName}
                      </td>
                      <td className="p-3">
                        <span className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-500 font-bold uppercase text-[9.5px] font-sans">
                          {log.organisationName}
                        </span>
                      </td>
                      <td className="p-3 font-medium text-slate-750">
                        {log.action}
                      </td>
                      <td className="p-3 text-right font-mono text-[10.5px] text-slate-400">
                        {log.ipAddress || '127.0.0.1'}
                      </td>
                    </tr>
                  ))}
                  {filteredAudits.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-400 italic">
                        No security matching event audits compiled.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* modal - create/edit organisation */}
      {isOrgModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex justify-center items-center z-50 p-4 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl border w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-105 flex justify-between items-center bg-slate-50">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                {editingOrg ? 'Edit Workspace Profile' : 'Provision New Workspace Tenant'}
              </h3>
              <button onClick={() => setIsOrgModalOpen(false)} className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer">X</button>
            </div>
            
            <form onSubmit={handleOrgSubmit} className="flex-1 p-6 space-y-4 overflow-y-auto">
              
              {formError && (
                <div className="p-2.5 bg-rose-50 border border-rose-100 text-rose-600 rounded text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Workspace / Company Name *</label>
                  <input
                    type="text"
                    required
                    value={orgForm.name}
                    onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                    className="w-full text-xs p-2 border border-slate-200 rounded focus:border-[#FACC15]"
                    placeholder="e.g. DESIGNING SPACE PRIVATE LTD"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">GSTIN Number *</label>
                  <input
                    type="text"
                    required
                    value={orgForm.gstin}
                    onChange={(e) => setOrgForm({ ...orgForm, gstin: e.target.value.toUpperCase() })}
                    className="w-full text-xs p-2 border border-slate-200 rounded font-mono focus:border-[#FACC15]"
                    placeholder="29CVFPP2135P1ZZ"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">PAN Account Number *</label>
                  <input
                    type="text"
                    required
                    value={orgForm.pan}
                    onChange={(e) => setOrgForm({ ...orgForm, pan: e.target.value.toUpperCase() })}
                    className="w-full text-xs p-2 border border-slate-200 rounded font-mono focus:border-[#FACC15]"
                    placeholder="CVFPP2135P"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Fiscal/Financial Year *</label>
                  <select
                    value={orgForm.financialYear}
                    onChange={(e) => setOrgForm({ ...orgForm, financialYear: e.target.value })}
                    className="w-full text-xs p-2 border border-slate-200 rounded focus:border-[#FACC15]"
                  >
                    <option value="2026-27">2026-27 (Current)</option>
                    <option value="2027-28">2027-28</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Invoice Prefix (e.g. "DS") *</label>
                  <input
                    type="text"
                    required
                    value={orgForm.invoicePrefix}
                    onChange={(e) => setOrgForm({ ...orgForm, invoicePrefix: e.target.value.toUpperCase() })}
                    className="w-full text-xs p-2 border border-slate-200 rounded font-mono focus:border-[#FACC15]"
                    placeholder="DS"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Receipt Prefix (e.g. "DS-REC") *</label>
                  <input
                    type="text"
                    required
                    value={orgForm.receiptPrefix}
                    onChange={(e) => setOrgForm({ ...orgForm, receiptPrefix: e.target.value.toUpperCase() })}
                    className="w-full text-xs p-2 border border-slate-200 rounded font-mono focus:border-[#FACC15]"
                    placeholder="DS-REC"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Full Postal address *</label>
                <textarea
                  required
                  value={orgForm.address}
                  onChange={(e) => setOrgForm({ ...orgForm, address: e.target.value })}
                  className="w-full text-xs p-2 border border-slate-200 rounded focus:border-[#FACC15] h-16"
                  placeholder="Street and Postal Pin Code"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Billing Email *</label>
                  <input
                    type="email"
                    required
                    value={orgForm.email}
                    onChange={(e) => setOrgForm({ ...orgForm, email: e.target.value })}
                    className="w-full text-xs p-2 border border-slate-200 rounded focus:border-[#FACC15]"
                    placeholder="billing@company.com"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Support Phone *</label>
                  <input
                    type="text"
                    required
                    value={orgForm.phone}
                    onChange={(e) => setOrgForm({ ...orgForm, phone: e.target.value })}
                    className="w-full text-xs p-2 border border-slate-200 rounded focus:border-[#FACC15]"
                    placeholder="+91 70907 95666"
                  />
                </div>
              </div>

              {/* Bank accounts profiles */}
              <div className="border border-slate-200 p-4 rounded bg-slate-50 space-y-3">
                <span className="text-[10.5px] uppercase font-bold tracking-wider text-slate-700 block border-b pb-1.5">Bank Settlement Details For NEFT/RTGS Transfer</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[9px] uppercase font-bold tracking-wide text-slate-500">Bank Name</label>
                    <input
                      type="text"
                      value={orgForm.bankName}
                      onChange={(e) => setOrgForm({ ...orgForm, bankName: e.target.value })}
                      className="w-full text-xs p-1.5 border border-slate-200 rounded bg-white focus:border-[#FACC15]"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] uppercase font-bold tracking-wide text-slate-500">Account holder Name</label>
                    <input
                      type="text"
                      value={orgForm.accountName}
                      onChange={(e) => setOrgForm({ ...orgForm, accountName: e.target.value })}
                      className="w-full text-xs p-1.5 border border-slate-200 rounded bg-white focus:border-[#FACC15]"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] uppercase font-bold tracking-wide text-slate-500">Account number</label>
                    <input
                      type="text"
                      value={orgForm.accountNumber}
                      onChange={(e) => setOrgForm({ ...orgForm, accountNumber: e.target.value })}
                      className="w-full text-xs p-1.5 border border-slate-200 rounded bg-white font-mono focus:border-[#FACC15]"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] uppercase font-bold tracking-wide text-slate-500">IFSC Code Code</label>
                    <input
                      type="text"
                      value={orgForm.ifsc}
                      onChange={(e) => setOrgForm({ ...orgForm, ifsc: e.target.value.toUpperCase() })}
                      className="w-full text-xs p-1.5 border border-slate-200 rounded bg-white font-mono focus:border-[#FACC15]"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] uppercase font-bold tracking-wide text-slate-500">Account type</label>
                    <select
                      value={orgForm.accountType}
                      onChange={(e) => setOrgForm({ ...orgForm, accountType: e.target.value })}
                      className="w-full text-xs p-1.5 border border-slate-200 rounded bg-white focus:border-[#FACC15]"
                    >
                      <option value="Savings">Savings</option>
                      <option value="Current">Current</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[9px] uppercase font-bold tracking-wide text-slate-500">BHIM UPI Id Code address</label>
                    <input
                      type="text"
                      value={orgForm.upiId}
                      onChange={(e) => setOrgForm({ ...orgForm, upiId: e.target.value })}
                      className="w-full text-xs p-1.5 border border-slate-200 rounded bg-white font-mono focus:border-[#FACC15]"
                      placeholder="9611818296@ybl"
                    />
                  </div>
                </div>
              </div>

              {/* Branding Image uploads */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase font-semibold text-slate-500 block mb-1">Company logo image</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileChange(e, 'logoUrl')}
                    className="text-xs w-full block bg-slate-50 border p-1 rounded"
                  />
                  {orgForm.logoUrl && (
                    <img src={orgForm.logoUrl} alt="Logo Prev" className="h-10 mt-2 object-contain" />
                  )}
                </div>
                <div>
                  <label className="text-[10px] uppercase font-semibold text-slate-500 block mb-1">Auth digital Signature Autograph</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileChange(e, 'signatureUrl')}
                    className="text-xs w-full block bg-slate-50 border p-1 rounded"
                  />
                  {orgForm.signatureUrl && (
                    <img src={orgForm.signatureUrl} alt="Sig Prev" className="h-10 mt-2 object-contain" />
                  )}
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase font-semibold text-slate-500 block mb-2">Default Invoicing Terms &amp; Conditions</label>
                <textarea
                  value={orgForm.termsAndConditions}
                  onChange={(e) => setOrgForm({ ...orgForm, termsAndConditions: e.target.value })}
                  className="w-full text-xs p-2 border border-slate-200 rounded focus:border-[#FACC15] h-16"
                  placeholder="1. Terms & Conditions line 1"
                />
              </div>

              <div className="flex flex-col gap-1.5 focus-within:ring-1 focus-within:ring-blue-600 rounded">
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Plan</label>
                <select
                  value={orgForm.plan}
                  onChange={(e) => setOrgForm({ ...orgForm, plan: e.target.value as 'basic' | 'advanced' | 'enterprise'})}
                  className="p-2 border border-slate-200 rounded text-sm outline-none bg-slate-50 focus:bg-white"
                >
                  <option value="basic">Basic Plan</option>
                  <option value="advanced">Advanced Plan</option>
                  <option value="enterprise">Enterprise Plan</option>
                </select>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="org-active"
                  checked={orgForm.isActive}
                  onChange={(e) => setOrgForm({ ...orgForm, isActive: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <label htmlFor="org-active" className="text-xs font-bold text-slate-700">Provision tenant in ACTIVE state (Users can authenticate and bills data)</label>
              </div>

              <div className="pt-4 border-t flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsOrgModalOpen(false)}
                  className="px-4 py-2 border rounded text-xs uppercase tracking-wider font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#FACC15] hover:bg-[#E2B710] rounded text-xs uppercase tracking-wider font-bold text-slate-900 cursor-pointer"
                >
                  Save Configuration
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* modal - user management */}
      {isUserModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex justify-center items-center z-50 p-4 font-sans">
          <div className="bg-white rounded-xl shadow-xl border w-full max-w-sm">
            <div className="p-4 border-b flex justify-between items-center bg-slate-50">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                {editingUser ? 'Edit User Configuration' : 'Create User Account'}
              </h3>
              <button onClick={() => setIsUserModalOpen(false)} className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer">X</button>
            </div>
            
            <form onSubmit={handleUserSubmit} className="p-5 space-y-4">
              {formError && (
                <div className="p-2 bg-rose-50 border border-rose-100 text-rose-600 rounded text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">User Full Name *</label>
                <input
                  type="text"
                  required
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  className="w-full text-xs p-2 border border-slate-200 rounded"
                  placeholder="e.g. Parvathi S"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Email ID *</label>
                <input
                  type="email"
                  required
                  value={userForm.email}
                  onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                  className="w-full text-xs p-2 border border-slate-200 rounded font-mono"
                  placeholder="billing@designingspace.com"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Mobile Contact Phone *</label>
                <input
                  type="text"
                  required
                  value={userForm.mobile}
                  onChange={(e) => setUserForm({ ...userForm, mobile: e.target.value })}
                  className="w-full text-xs p-2 border border-slate-200 rounded"
                  placeholder="+91 96118 18296"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Access Password PIN *</label>
                <input
                  type="password"
                  required
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  className="w-full text-xs p-2 border border-slate-200 rounded font-mono"
                  placeholder="password"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Access Role *</label>
                <select
                  value={userForm.role}
                  onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
                  className="w-full text-xs p-2 border border-slate-200 rounded"
                >
                  <option value="org_admin">Organization Admin (Full Access)</option>
                  <option value="manager">Manager (Create/Edit, Reports)</option>
                  <option value="staff">Staff / Executive (Create basic entries)</option>
                  <option value="viewer">Viewer (Read-Only access)</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>

              {userForm.role !== 'super_admin' && (
                <div>
                  <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Assigned Tenant Company *</label>
                  <select
                    value={userForm.assignedOrgId}
                    onChange={(e) => setUserForm({ ...userForm, assignedOrgId: e.target.value })}
                    className="w-full text-xs p-2 border border-slate-200 rounded"
                  >
                    <option value="">-- Choose Corporate Partition --</option>
                    {orgs.map(o => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="user-active"
                  checked={userForm.isActive}
                  onChange={(e) => setUserForm({ ...userForm, isActive: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <label htmlFor="user-active" className="text-xs font-bold text-slate-705">Account Active status (Can log in)</label>
              </div>

              <div className="pt-4 border-t flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  className="px-3 py-1.5 border rounded text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-[#FACC15] hover:bg-[#E2B710] rounded text-xs font-bold text-slate-905 cursor-pointer"
                >
                  Save Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!userToDelete}
        title="Delete User Account"
        message="Are you absolutely sure you want to permanently delete this user?"
        confirmText="Delete User"
        onConfirm={confirmDeleteUser}
        onCancel={() => setUserToDelete(null)}
      />

      <ConfirmModal
        isOpen={!!orgToDelete}
        title="Delete Workspace (Organisation)"
        message="Are you sure you want to permanently delete this workspace and all its users? Once you click confirm, the workspace will not be accessible anymore."
        confirmText="Delete Workspace"
        onConfirm={confirmDeleteOrg}
        onCancel={() => setOrgToDelete(null)}
      />

      <ConfirmModal
        isOpen={!!alertMessage}
        title="Action Denied"
        message={alertMessage}
        confirmText="OK"
        isDanger={false}
        onConfirm={() => setAlertMessage('')}
        onCancel={() => setAlertMessage('')}
      />

    </div>
  );
};


