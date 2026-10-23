import { formatCurrency } from '../utils/currency';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Product } from '../types';

import { Search, Plus, Trash, Edit, Check, AlertCircle } from 'lucide-react';
import { ConfirmModal } from './ConfirmModal';

interface ProductMasterViewProps {
  products: Product[];
  onAdd: (product: Product) => void | Promise<void>;
  onUpdate: (product: Product) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  userRole?: string;
  isCompact?: boolean;
}

export const ProductMasterView: React.FC<ProductMasterViewProps> = ({
  products,
  onAdd,
  onUpdate,
  onDelete,
  userRole,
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
    productName: string;
  }>({
    isOpen: false,
    idToDelete: null,
    productName: '',
  });

  const triggerDeleteConfirm = (id: string, name: string) => {
    setDeleteDialog({
      isOpen: true,
      idToDelete: id,
      productName: name,
    });
  };

  const handleConfirmDelete = () => {
    if (deleteDialog.idToDelete) {
      onDelete(deleteDialog.idToDelete);
    }
    setDeleteDialog({ isOpen: false, idToDelete: null, productName: '' });
  };

  // Form Fields
  const [productName, setProductName] = useState('');
  const [hsnSac, setHsnSac] = useState('');
  const [gstRate, setGstRate] = useState<number>(18);
  const [defaultRate, setDefaultRate] = useState<number>(0);
  const [unitCost, setUnitCost] = useState<number>(0);

  // Modal Control
  const [isOpenForm, setIsOpenForm] = useState(false);
  const [errMsgs, setErrMsgs] = useState<string[]>([]);

  // Filtering list
  const filteredProducts = products.filter(p =>
    p.productName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    p.hsnSac.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const validateForm = () => {
    const errs: string[] = [];
    if (!productName.trim()) errs.push('Product/Service Name is required.');
    
    const hsnDigits = hsnSac.replace(/[^0-9]/g, '');
    if (!hsnSac.trim() || hsnDigits.length < 4 || hsnDigits.length > 8 || hsnSac !== hsnDigits) {
      errs.push('Valid HSN or SAC code is required (4 to 8 digits).');
    }

    if (defaultRate <= 0) errs.push('Standard unit rate must be greater than 0.');
    
    setErrMsgs(errs);
    return errs.length === 0;
  };

  const handleOpenCreate = () => {
    setIsEditing(null);
    setProductName('');
    setHsnSac('');
    setGstRate(18);
    setDefaultRate(0);
    setUnitCost(0);
    setIsOpenForm(true);
    setErrMsgs([]);
  };

  const handleOpenEdit = (p: Product) => {
    setIsEditing(p.id);
    setProductName(p.productName);
    setHsnSac(p.hsnSac);
    setGstRate(p.gstRate);
    setDefaultRate(p.defaultRate);
    setUnitCost(p.unitCost || 0);
    setIsOpenForm(true);
    setErrMsgs([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    const record: Product = {
      id: isEditing || 'prod-' + Date.now(),
      productName: productName.trim(),
      hsnSac: hsnSac.trim(),
      gstRate: Number(gstRate),
      unitCost: Number(unitCost) || 0,
      defaultRate: Number(defaultRate)
    };

    try {
      if (isEditing) await onUpdate(record);
      else await onAdd(record);
      setIsOpenForm(false);
    } catch (error: any) { setErrMsgs([error.message || 'Could not save this product.']); }
  };

  return (
    <div className="space-y-4 font-sans">
      
      {/* Top action container */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-3.5 h-3.5" />
          </div>
          <input
            type="text"
            placeholder="Search catalog by description name or HSN/SAC code..."
            className="w-full pl-9 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs font-sans text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-teal-500 focus:border-teal-500 bg-slate-50/50 focus:bg-white"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        {!isViewer && (
          <button
            onClick={handleOpenCreate}
            className="px-3.5 py-1.5 bg-[#0F172A] hover:bg-[#1E293B] font-bold text-xs uppercase text-white rounded-lg cursor-pointer transition-all duration-200 hover:scale-[1.03] hover:shadow-md active:scale-95 flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4 text-teal-400" />
            Create Product
          </button>
        )}
      </div>

      {/* Slide-in Overlay Creator Form */}
      {isOpenForm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex justify-center items-center p-4 z-50 animate-fade-in">
          <div className="bg-white w-full max-w-md p-6 rounded-2xl border border-slate-200 md:shadow-2xl space-y-4">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                {isEditing ? 'Modify Catalog Item' : 'Enroll New Product File'}
              </h3>
              <button
                onClick={() => setIsOpenForm(false)}
                className="text-slate-400 hover:text-slate-750 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            {/* Warning panels */}
            {errMsgs.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-100 rounded-xl text-rose-850 space-y-1">
                <p className="font-bold flex items-center gap-1 text-[11px] uppercase text-rose-900">
                  <AlertCircle className="w-3.5 h-3.5" /> Invalid Specifications Blocked
                </p>
                <ul className="list-disc pl-4 text-[10px] space-y-0.5">
                  {errMsgs.map((err, i) => <li key={i}>{err}</li>)}
                </ul>
              </div>
            )}

            {/* Inputs Panel */}
            <form onSubmit={handleSubmit} className="space-y-4 text-xs text-slate-705">
              <div>
                <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Product Description / Label *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Space Planning & Drafting Architectural Works"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-slate-900 focus:outline-none"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">HSN/SAC Code *</label>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    placeholder="998391"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono focus:outline-none text-center"
                    value={hsnSac}
                    onChange={(e) => setHsnSac(e.target.value.replace(/[^0-9]/g, ''))}
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Tax Bracket (GST)</label>
                  <select
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white focus:outline-none text-center font-mono"
                    value={gstRate}
                    onChange={(e) => setGstRate(Number(e.target.value))}
                  >
                    <option value={0}>0% Tax Exempt</option>
                    <option value={5}>5% Bracket</option>
                    <option value={12}>12% Bracket</option>
                    <option value={18}>18% Bracket</option>
                    <option value={28}>28% Bracket</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Standard rate (INR Value) *</label>
                  <div className="relative mt-1">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center font-bold text-slate-400">₹</span>
                    <input
                      type="number"
                      required
                      min={0.01}
                      step="any"
                      placeholder="25000.00"
                      className="w-full pl-7 pr-3 py-2 border border-slate-200 rounded-lg font-mono text-slate-905 focus:outline-none"
                      value={defaultRate || ''}
                      onChange={(e) => setDefaultRate(Number(e.target.value))}
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block mb-1">Unit Cost (INR For Profit)</label>
                  <div className="relative mt-1">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center font-bold text-slate-400">₹</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="15000.00"
                      className="w-full pl-7 pr-3 py-2 border border-slate-200 rounded-lg font-mono text-slate-905 focus:outline-none"
                      value={unitCost || ''}
                      onChange={(e) => setUnitCost(Number(e.target.value))}
                    />
                  </div>
                </div>
              </div>

              {/* Controls */}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-150">
                <button
                  type="button"
                  className="px-4 py-2 border border-slate-200 text-slate-500 hover:text-slate-700 bg-slate-50 hover:bg-slate-100 rounded-lg cursor-pointer text-xs font-semibold transition-all duration-200 hover:scale-[1.02] active:scale-95"
                  onClick={() => setIsOpenForm(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#0F172A] hover:bg-[#1E293B] text-white font-bold rounded-lg flex items-center gap-1.5 cursor-pointer text-xs transition-all duration-200 hover:scale-[1.03] hover:shadow-md active:scale-95"
                >
                  <Check className="w-4 h-4 text-teal-400" />
                  Save Spec Details
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Main product listings ledger sheet */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {filteredProducts.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-xs bg-slate-50/50">
            {searchTerm ? 'No Products Found matching search' : 'No Products Found'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-655 border-collapse">
              <thead>
                <tr className={`bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200 ${isCompact ? 'text-[9px]' : 'text-[10px]'}`}>
                  <th className={`w-7/12 ${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}`}>Product/Service Description</th>
                  <th className={`text-center ${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}`}>HSN/SAC Code</th>
                  <th className={`text-center ${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}`}>GST Rate percentage</th>
                  <th className={`text-right ${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}`}>Standard Billing Rate (₹)</th>
                  {(canEdit || canDelete) && <th className={`text-right ${isCompact ? 'py-1 px-2' : 'py-2.5 px-3'}`}>Settings</th>}
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-100 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                {filteredProducts.map((prod) => (
                  <tr key={prod.id} className="transition-all duration-200 ease-in-out hover:scale-[1.006] hover:shadow-md hover:z-10 relative hover:bg-slate-50 bg-white">
                    
                    {/* Name */}
                    <td className={`${isCompact ? 'py-1 px-2' : 'py-2 px-3'} font-semibold text-slate-900 ${isCompact ? 'text-[11px]' : 'text-xs'}`}>{prod.productName}</td>
                    
                    {/* HSN SAC */}
                    <td className={`${isCompact ? 'py-1 px-2' : 'py-2 px-3'} font-mono text-slate-705 text-center ${isCompact ? 'text-[11px]' : 'text-xs'}`}>{prod.hsnSac}</td>
                    
                    {/* GST % */}
                    <td className={`text-center ${isCompact ? 'py-1 px-2' : 'py-2 px-3'}`}>
                      <span className={`px-1.5 py-0.5 bg-slate-100 font-bold border border-slate-200 rounded font-mono ${isCompact ? 'text-[8px]' : 'text-[9px]'} text-slate-700`}>
                        {prod.gstRate}%
                      </span>
                    </td>
 
                    {/* Default Rate */}
                    <td className={`${isCompact ? 'py-1 px-2' : 'py-2 px-3'} text-right font-mono font-bold text-slate-900 ${isCompact ? 'text-[11px]' : 'text-xs'}`}>
                      {formatCurrency(prod.defaultRate)}
                    </td>
 
                    {/* Operational controls */}
                    {(canEdit || canDelete) && (
                      <td className={`${isCompact ? 'py-1 px-2' : 'py-2 px-3'} text-right`}>
                        <div className="flex items-center justify-end gap-1.5">
                          {canEdit && (
                          <button
                            onClick={() => handleOpenEdit(prod)}
                            className="p-1 hover:bg-slate-100 hover:text-slate-900 text-slate-400 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                            title="Modify Entry"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          )}
                          
                          {canDelete && (
                          <button
                            onClick={() => {
                              triggerDeleteConfirm(prod.id, prod.productName);
                            }}
                            className="p-1 hover:bg-rose-50 hover:text-rose-600 text-slate-400 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                            title="Delete Entry"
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
        title="Delete Catalog Item"
        message={`Are you absolutely sure you want to permanently delete the catalog item "${deleteDialog.productName}"? This item's default billing rate and tax information will no longer load when preparing new invoices.`}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteDialog({ isOpen: false, idToDelete: null, productName: '' })}
      />
    </div>
  );
};
