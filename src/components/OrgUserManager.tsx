import React, { useState } from 'react';
import { User, Organisation, UserRole } from '../types';
import { SaaSStore } from '../utils/saasStore';
import { Plus, Edit, Trash2, Search, Users, Shield, AlertCircle, Sparkles } from 'lucide-react';
import { ConfirmModal } from './ConfirmModal';

interface OrgUserManagerProps {
  
  currentUser: User;
  onRefreshData: () => void;
}

export const OrgUserManager: React.FC<OrgUserManagerProps> = ({ currentUser, onRefreshData }) => {
  const registeredOrgs = SaaSStore.getOrganisations();
  const currentOrgName = 'Our Company';
  
  // States
  const [users, setUsers] = useState<User[]>(() => 
    SaaSStore.getUsers()
  );
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [formError, setFormError] = useState('');
  const [userToDelete, setUserToDelete] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState('');

  // Form states
  const [form, setForm] = useState({
    name: '',
    email: '',
    mobile: '',
    password: '',
    role: 'staff' as UserRole,
    isActive: true
  });

  const refreshList = () => {
    // Read fresh user lists
    const fresh = SaaSStore.getUsers();
    setUsers(fresh);
    onRefreshData();
  };

  const handleOpenCreate = () => {
    setEditingUser(null);
    setForm({
      name: '',
      email: '',
      mobile: '',
      password: '',
      role: 'staff',
      isActive: true
    });
    setFormError('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (user: User) => {
    setEditingUser(user);
    setForm({
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      password: '',
      role: user.role,
      isActive: user.isActive
    });
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!form.name.trim()) return setFormError('User Name is required.');
    if (!form.email.trim()) return setFormError('User email address is required.');
    if (!form.mobile.trim()) return setFormError('Mobile phone number is required.');

    // Enforce that Org Admins cannot create Super Admins
    if (form.role === 'super_admin') {
      return setFormError('Forbidden: Organization Admins cannot provision system Super Admins.');
    }

    if (!editingUser && form.password.length < 8) return setFormError('Use a password of at least 8 characters.');
    try {
    if (editingUser) {
      const updated: User = { 
        ...editingUser, 
        name: form.name,
        email: form.email,
        mobile: form.mobile,
        password: form.password,
        role: form.role,
        isActive: form.isActive,
        
      };
      await SaaSStore.updateUser(updated, currentUser);
    } else {
      const newUser: User = {
        id: 'user-' + Date.now(),
        name: form.name,
        email: form.email,
        mobile: form.mobile,
        password: form.password,
        role: form.role,
        isActive: form.isActive,
        
      };
      
      // Email must be unique
      const exists = SaaSStore.getUsers().some(u => u.email.toLowerCase() === form.email.toLowerCase().trim());
      if (exists) {
        return setFormError('Constraint violation: A user with this email identifier is already registered.');
      }

      await SaaSStore.createUser(newUser, currentUser);
    }

    setIsModalOpen(false);
    refreshList();
    } catch (error: any) { setFormError(error.message); }
  };

  const handleDelete = (userId: string) => {
    if (userId === currentUser.id) {
      setAlertMessage('Violation: You cannot delete your own logged-in administrator session.');
      return;
    }
    setUserToDelete(userId);
  };

  const confirmDeleteUser = async () => {
    if (userToDelete) {
      try { await SaaSStore.deleteUser(userToDelete, currentUser); } catch { return; }
      refreshList();
      setUserToDelete(null);
    }
  };

  const filteredUsers = users.filter(u => {
    const matchesSearch = (u.name || '').toLowerCase().includes(search.toLowerCase()) || 
      (u.email || '').toLowerCase().includes(search.toLowerCase()) ||
      (u.role || '').toLowerCase().includes(search.toLowerCase());
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const matchesStatus = statusFilter === 'all' || 
      (statusFilter === 'active' ? u.isActive === true : u.isActive === false);
    return matchesSearch && matchesRole && matchesStatus;
  });

  return (
    <div className="space-y-5 font-sans">
      
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Internal User Accounts Directory</h2>
          <p className="text-xs text-slate-500 mt-1">Manage personnel, billing accountant roles, and read-only observers assigned to <span className="font-bold text-slate-800 uppercase">{currentOrgName}</span>.</p>
        </div>
        
        {['org_admin', 'super_admin', 'manager'].includes(currentUser.role) && (
          <button
            onClick={handleOpenCreate}
            className="px-3 py-1.5 bg-[#FACC15] hover:bg-[#E2B710] text-[#0F172A] font-bold text-xs uppercase tracking-wider rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add User Account
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-2 mb-4 w-full justify-between">
        <div className="flex items-center gap-2 max-w-xs relative w-full sm:w-1/3">
          <input 
            type="text"
            placeholder="Search corporate files..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-xs p-2 border border-slate-200 rounded-lg focus:ring-1 focus:ring-amber-500 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select 
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="text-xs p-2 border border-slate-200 rounded-lg focus:ring-1 focus:ring-amber-500 focus:outline-none"
          >
            <option value="all">All Roles</option>
            <option value="org_admin">Org Admin</option>
            <option value="manager">Manager</option>
            <option value="staff">Staff</option>
            <option value="accountant">Accountant (Review & ledger)</option><option value="viewer">Viewer</option>
          </select>
          <select 
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs p-2 border border-slate-200 rounded-lg focus:ring-1 focus:ring-amber-500 focus:outline-none"
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>

      {/* Enterprise Table List view */}
      <div className="bg-white border text-sm border-slate-200 rounded-xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200 text-[10px]">
                <th className="py-3 px-4">User Details</th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4 text-center">Role</th>
                <th className="py-3 px-4 text-center">Status</th>
                {['org_admin', 'super_admin', 'manager'].includes(currentUser.role) && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-slate-50/50 transition">
                  <td className="py-2.5 px-4">
                    <div className="flex flex-col">
                      <span className="font-bold text-slate-800 text-xs uppercase tracking-wide">{user.name}</span>
                      <span className="font-mono text-[9px] text-slate-400">ID: {user.id}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[10px] text-slate-500">
                    <div className="flex flex-col">
                      <span>{user.email}</span>
                      <span>{user.mobile}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    <span className={`text-[9px] font-bold font-mono px-2 py-0.5 rounded uppercase tracking-wider ${
                      user.role === 'org_admin' ? 'bg-amber-100 text-amber-800' :
                      user.role === 'manager' ? 'bg-purple-100 text-purple-700' :
                      user.role === 'staff' ? 'bg-blue-100 text-blue-700' :
                      user.role === 'viewer' ? 'bg-slate-100 text-slate-700' :
                      'bg-slate-100 text-slate-700'
                    }`}>
                      {user.role}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    <span className={`text-[10px] tracking-wide font-extrabold uppercase ${user.isActive ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {user.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {['org_admin', 'super_admin', 'manager'].includes(currentUser.role) && (
                    <td className="py-2.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => {
                              if (user.id === currentUser.id) {
                                  alert('Violation: You cannot deactivate your own logged-in administrator session.');
                                  return;
                              }
                              const updated = { ...user, isActive: !user.isActive };
                              SaaSStore.updateUser(updated, currentUser);
                              onRefreshData();
                              setUsers(SaaSStore.getUsers());
                          }}
                          className={`p-1.5 rounded transition cursor-pointer ${
                              user.isActive ? 'hover:bg-amber-50 text-amber-600' : 'hover:bg-emerald-50 text-emerald-600'
                          }`}
                          title={user.isActive ? 'Deactivate' : 'Activate'}
                        >
                          <Shield className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(user)}
                          className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-900 transition cursor-pointer"
                          title="Manage Profile"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(user.id)}
                          className="p-1.5 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                          title="Delete User"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 italic text-xs">
                    No matching internal user accounts enrolled.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex justify-center items-center z-50 p-4">
          <div className="bg-white rounded-xl border shadow-xl w-full max-w-sm overflow-hidden">
            <div className="p-4 border-b flex justify-between bg-slate-50 items-center">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                {editingUser ? 'Edit User Credentials' : 'Provision User Account'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 font-bold hover:text-slate-750 cursor-pointer">X</button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs font-sans">
              {formError && (
                <div className="p-2 bg-rose-50 border border-rose-100 text-rose-600 rounded font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Full Legal Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded text-xs"
                  placeholder="name"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Email ID *</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded font-mono text-xs"
                  placeholder="sub-account@company.com"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Mobile Handset *</label>
                <input
                  type="text"
                  required
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded text-xs"
                  placeholder="+91 xxxxx xxxxx"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Access Key password *</label>
                <input
                  type="password"
                  required
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full p-2 border border-slate-200 rounded font-mono text-xs"
                  placeholder="password"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-1">Enrolled Role type *</label>
                <select
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
                  className="w-full p-2 border border-slate-200 rounded text-xs"
                >
                  <option value="org_admin">Organization Admin (Full Access)</option>
                  <option value="manager">Manager (Create/Edit, Reports)</option>
                  <option value="staff">Staff / Executive (Create basic entries)</option>
                  <option value="accountant">Accountant (Review & ledger)</option><option value="viewer">Viewer (Read-Only access)</option>
                </select>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="user-act-check"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <label htmlFor="user-act-check" className="font-bold text-slate-700">Account status ACTIVE (Can authenticate)</label>
              </div>

              <div className="pt-4 border-t flex justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 border rounded hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-[#FACC15] hover:bg-[#E2B710] rounded font-bold text-slate-909 cursor-pointer"
                >
                  Confirm Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!userToDelete}
        title="Delete User Account"
        message="Permanently delete this user from your organisation ledger partition? This action is irreversible."
        confirmText="Delete User"
        onConfirm={confirmDeleteUser}
        onCancel={() => setUserToDelete(null)}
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

