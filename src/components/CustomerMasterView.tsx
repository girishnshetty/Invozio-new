/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Customer } from '../types';
import { Search, Plus, Trash, Edit, Check, AlertCircle, FileText } from 'lucide-react';
import { ConfirmModal } from './ConfirmModal';
import { ClientStatementModal } from './ClientStatementModal';

interface CustomerMasterViewProps {
  customers: Customer[];
  onAdd: (customer: Customer) => void | Promise<void>;
  onUpdate: (customer: Customer) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  userRole?: string;
  currentOrgId?: string;
  isCompact?: boolean;
}

export const CustomerMasterView: React.FC<CustomerMasterViewProps> = ({
  customers,
  onAdd,
  onUpdate,
  onDelete,
  userRole,
  currentOrgId = 'all',
  isCompact
}) => {
  const isViewer = userRole === 'viewer';
  const canEdit = !['viewer'].includes(userRole || '');
  const canDelete = !['viewer', 'staff'].includes(userRole || '');
  const [searchTerm, setSearchTerm] = useState('');
  const [isEditing, setIsEditing] = useState<string | null>(null);

  // Confirmation Dialogue State
  const [deleteDialog, setDeleteDialog] = useState<{
    isOpen: boolean;
    idToDelete: string | null;
    customerName: string;
  }>({
    isOpen: false,
    idToDelete: null,
    customerName: '',
  });

  const triggerDeleteConfirm = (id: string, name: string) => {
    setDeleteDialog({
      isOpen: true,
      idToDelete: id,
      customerName: name,
    });
  };

  const handleConfirmDelete = () => {
    if (deleteDialog.idToDelete) {
      onDelete(deleteDialog.idToDelete);
    }
    setDeleteDialog({ isOpen: false, idToDelete: null, customerName: '' });
  };

  // Form Fields
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [pan, setPan] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // UI Drawer State
  const [isOpenForm, setIsOpenForm] = useState(false);
  const [errMsgs, setErrMsgs] = useState<string[]>([]);
  const [statementCustomer, setStatementCustomer] = useState<Customer | null>(null);

  // Filtering Customer profiles
  const searchedCustomers = customers.filter(c => {
    const term = searchTerm.toLowerCase();
    return (
      c.customerName.toLowerCase().includes(term) ||
      (c.contactPerson || '').toLowerCase().includes(term) ||
      (c.email || '').toLowerCase().includes(term) ||
      (c.phone || '').toLowerCase().includes(term) ||
      (c.gstin || '').toLowerCase().includes(term) ||
      (c.address || '').toLowerCase().includes(term)
    );
  });

  const validateForm = () => {
    const errs: string[] = [];
    if (!customerName.trim()) errs.push('Entity Corporate Legal Name is required.');
    if (!address.trim()) errs.push('Billing address is required.');
    
    if (gstin.trim() && gstin.trim().length !== 15) {
      errs.push('GSTIN must contain exactly 15 characters.');
    }
    if (pan.trim() && pan.trim().length !== 10) {
      errs.push('PAN must contain exactly 10 characters.');
    }

    const emailReg = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email.trim() && !emailReg.test(email.trim())) {
      errs.push('Email address is invalid.');
    }
    if (!phone.trim()) {
      errs.push('Contact Phone number is required.');
    }

    setErrMsgs(errs);
    return errs.length === 0;
  };

  const handleOpenCreate = () => {
    setIsEditing(null);
    setCustomerName('');
    setAddress('');
    setGstin('');
    setPan('');
    setContactPerson('');
    setEmail('');
    setPhone('');
    setIsOpenForm(true);
    setErrMsgs([]);
  };

  const handleOpenEdit = (c: Customer) => {
    setIsEditing(c.id);
    setCustomerName(c.customerName);
    setAddress(c.address);
    setGstin(c.gstin);
    setPan(c.pan);
    setContactPerson(c.contactPerson);
    setEmail(c.email);
    setPhone(c.phone);
    setIsOpenForm(true);
    setErrMsgs([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const record: Customer = {
      id: isEditing || 'cust-' + Date.now(),
      customerName: customerName.toUpperCase().trim(),
      address: address.trim(),
      gstin: gstin.toUpperCase().trim(),
      pan: pan.toUpperCase().trim(),
      contactPerson: contactPerson.trim(),
      email: email.trim(),
      phone: phone.trim()
    };

    try {
      if (isEditing) await onUpdate(record);
      else await onAdd(record);
      setIsOpenForm(false);
    } catch (error: any) { setErrMsgs([error.message || 'Could not save this customer.']); }
  };

  return (
    <div className="space-y-4 font-sans">
      
      {/* Header controls drawer */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-3.5 h-3.5" />
          </div>
          <input
            type="text"
            placeholder="Search by customer name, contact person, email, phone, address, or GSTIN..."
            className="w-full pl-9 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs font-sans text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#FACC15] focus:border-[#FACC15] bg-slate-50/50 focus:bg-white"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        {!isViewer && (
          <button
            onClick={handleOpenCreate}
            className="px-3.5 py-1.5 bg-[#FACC15] hover:bg-[#E2B710] font-bold text-xs uppercase text-[#0F172A] rounded-lg cursor-pointer transition-all duration-200 hover:scale-[1.03] hover:shadow-lg active:scale-95 flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            New Customer
          </button>
        )}
      </div>

      {/* Main Drawer Form overlay slider */}
      {isOpenForm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex justify-center items-center p-4 z-50 animate-fade-in">
          <div className="bg-white w-full max-w-lg p-6 rounded-2xl border border-slate-200 md:shadow-2xl space-y-4">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                {isEditing ? 'Modify Customer Record' : 'Enroll New Customer Profile'}
              </h3>
              <button
                onClick={() => setIsOpenForm(false)}
                className="text-slate-400 hover:text-slate-700 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            {/* Error alerts inside form */}
            {errMsgs.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-100 rounded-xl text-rose-850 space-y-1">
                <p className="font-bold flex items-center gap-1 text-[11px] uppercase text-rose-900">
                  <AlertCircle className="w-3.5 h-3.5" /> Invalid Information Blocked
                </p>
                <ul className="list-disc pl-4 text-[10px] space-y-0.5">
                  {errMsgs.map((err, i) => <li key={i}>{err}</li>)}
                </ul>
              </div>
            )}

            {/* Form Panels */}
            <form onSubmit={handleSubmit} className="space-y-4 text-xs text-slate-705">
              <div>
                <label className="text-[10px] justify-between uppercase tracking-wider font-bold text-slate-500 block mb-1">Company Entity/Customer Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. NOKIA NETWORK SOLUTIONS PRIVATE LIMITED"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </div>

              <div>
                <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Postal Address *</label>
                <textarea
                  required
                  rows={2}
                  placeholder="Official registered billing offices details..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">GSTIN (15 character format)</label>
                  <input
                    type="text"
                    maxLength={15}
                    placeholder="29XXXXXXXXXXXXX"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono tracking-wider focus:outline-none uppercase"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Permanent Account No (PAN)</label>
                  <input
                    type="text"
                    maxLength={10}
                    placeholder="XXXXXXXXXX"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono tracking-wider focus:outline-none uppercase"
                    value={pan}
                    onChange={(e) => setPan(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Key Contact Person</label>
                  <input
                    type="text"
                    placeholder="Anand V S"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Billing Email Id</label>
                  <input
                    type="email"
                    placeholder="accounts@company.com"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none font-mono"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Mobile Contact Phone *</label>
                  <input
                    type="text"
                    required
                    placeholder="+91 91000 00000"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none font-mono"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
              </div>

              {/* Drawer Controllers */}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-150">
                <button
                  type="button"
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl cursor-pointer"
                  onClick={() => setIsOpenForm(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#FACC15] hover:bg-[#E2B710] text-[#0F172A] font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  <Check className="w-4 h-4" />
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Main Customers Cards list */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {searchedCustomers.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-xs bg-slate-50/50">
            {searchTerm ? 'No Customers Found matching search' : 'No Customers Found'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-650 border-collapse">
              <thead>
                <tr className={`bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200 ${isCompact ? 'text-[9px]' : 'text-[10px]'}`}>
                  <th className={isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}>Corporate Billed To Name</th>
                  <th className={isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}>Registered Address</th>
                  <th className={`text-center ${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}`}>Tax Identifiers</th>
                  <th className={isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}>Contact Person</th>
                  {(canEdit || canDelete) && <th className={`text-right ${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}`}>Settings</th>}
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-100 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                {searchedCustomers.map((cust) => (
                  <tr key={cust.id} className="transition-all duration-300 ease-out hover:scale-[1.015] hover:shadow-lg hover:z-20 relative hover:bg-slate-50 bg-white">
                    
                    {/* Billed To Name */}
                    <td className={`${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'} font-bold text-slate-900 leading-tight ${isCompact ? 'text-[11px]' : 'text-xs'}`}>{cust.customerName}</td>
                    
                    {/* Address details */}
                    <td className={`${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'} text-slate-500 max-w-xs ${isCompact ? 'text-[10px]' : 'text-xs'}`}>{cust.address}</td>
                    
                    {/* GSTIN / PAN code */}
                    <td className={`${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'} font-mono ${isCompact ? 'text-[9px]' : 'text-[10px]'} text-slate-700 leading-tight text-center`}>
                      <div>
                        <p><span className="text-slate-400">GSTIN:</span> {cust.gstin || 'Unregistered'}</p>
                        <p className="mt-0.5"><span className="text-slate-400">PAN:</span> {cust.pan || 'N/A'}</p>
                      </div>
                    </td>

                    {/* Contact Person metadata */}
                    <td className={`${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'} leading-tight ${isCompact ? 'text-[11px]' : 'text-xs'}`}>
                      <div>
                        <p className="font-semibold text-slate-900">{cust.contactPerson || 'N/A'}</p>
                        <p className={`${isCompact ? 'text-[9px]' : 'text-[10px]'} font-mono mt-0.5 text-slate-500`}>{cust.email}</p>
                        <p className={`${isCompact ? 'text-[9px]' : 'text-[10px]'} font-mono mt-0.5 text-slate-500`}>{cust.phone}</p>
                      </div>
                    </td>

                    {/* Remove/Edit elements */}
                    {(canEdit || canDelete) && (
                      <td className={`${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'} text-right`}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setStatementCustomer(cust)}
                            className="p-1 hover:bg-slate-100 hover:text-indigo-600 text-slate-400 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                            title="Generate Statement"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (
                          <button
                            onClick={() => handleOpenEdit(cust)}
                            className="p-1 hover:bg-slate-100 hover:text-slate-900 text-slate-400 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                            title="Revise Profile"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          )}
                          
                          {canDelete && (
                          <button
                            onClick={() => {
                              triggerDeleteConfirm(cust.id, cust.customerName);
                            }}
                            className="p-1 hover:bg-rose-50 hover:text-rose-600 text-slate-400 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                            title="Delete Profile"
                          >
                            <Trash className="w-3.5 h-3.5" />
                          </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Cross-origin / Sandbox safe Custom Dialog */}
      <ConfirmModal
        isOpen={deleteDialog.isOpen}
        title="Delete Client Profile"
        message={`Are you absolutely sure you want to permanently delete the profile for client entity "${deleteDialog.customerName}"? Doing so will prune their metadata from subsequent autocomplete registries.`}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteDialog({ isOpen: false, idToDelete: null, customerName: '' })}
      />

      {/* Statement Modal */}
      {statementCustomer && (
        <ClientStatementModal
          customer={statementCustomer}
          onClose={() => setStatementCustomer(null)}
          orgId={currentOrgId}
        />
      )}
    </div>
  );
};
