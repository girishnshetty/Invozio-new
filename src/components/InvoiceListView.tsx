import { InvoiceCopyActions } from './InvoiceCopyActions';
import { formatCurrency } from '../utils/currency';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Invoice, InvoiceStatus, CompanySettings } from '../types';
import { downloadInvoiceHTML, downloadInvoicePDF } from '../utils/helpers';
import { Search, Filter, RefreshCw, FileSpreadsheet, Eye, Edit2, CheckCircle2, X, Download, FileText, FileDown, FileCode, Trash2, ArrowUpDown, ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import { ConfirmModal } from './ConfirmModal';

interface InvoiceListViewProps {
  invoices: Invoice[];
  settings: CompanySettings;
  onNavigate: (tab: string) => void;
  onSelectInvoice: (invoice: Invoice) => void;
  onEditInvoice: (invoice: Invoice) => void;
  onDuplicateInvoice?: (invoice: Invoice) => void;
  onUpdateStatus: (id: string, status: InvoiceStatus, date?: string, mode?: string, ref?: string) => void;
  onDeleteInvoice: (id: string | string[]) => void;
  isReceipt?: boolean;
  isPurchaseOrder?: boolean;
  isProforma?: boolean;
  userRole?: string;
}

export const InvoiceListView: React.FC<InvoiceListViewProps> = ({
  invoices,
  settings,
  onNavigate,
  onSelectInvoice,
  onEditInvoice,
  onDuplicateInvoice,
  onUpdateStatus,
  onDeleteInvoice,
  isReceipt = false,
  isPurchaseOrder = false,
  isProforma = false,
  userRole
}) => {
  const isViewer = userRole === 'viewer';
  const canEdit = !['viewer'].includes(userRole || '');
  const canDelete = !['viewer', 'staff'].includes(userRole || '');
  // Filters & Search
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Sorting & Pagination States (Enterprise Grade)
  const [sortField, setSortField] = useState<string>('invoiceDate');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  // Selected Invoices for bulk delete
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Confirmation Dialogue State
  const [deleteDialog, setDeleteDialog] = useState<{
    isOpen: boolean;
    idsToDelete: string[];
    title: string;
    message: string;
  }>({
    isOpen: false,
    idsToDelete: [],
    title: '',
    message: '',
  });

  const triggerDeleteConfirm = (ids: string[], title: string, message: string) => {
    setDeleteDialog({
      isOpen: true,
      idsToDelete: ids,
      title,
      message,
    });
  };

  const handleConfirmDelete = () => {
    onDeleteInvoice(deleteDialog.idsToDelete);
    setSelectedIds(prev => prev.filter(id => !deleteDialog.idsToDelete.includes(id)));
    setDeleteDialog({ isOpen: false, idsToDelete: [], title: '', message: '' });
  };

  // Helpers for multi-select
  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const newSelectedIds = Array.from(new Set([...selectedIds, ...paginatedInvoices.map(inv => inv.id)]));
      setSelectedIds(newSelectedIds);
    } else {
      const paginatedIds = paginatedInvoices.map(inv => inv.id);
      setSelectedIds(prev => prev.filter(id => !paginatedIds.includes(id)));
    }
  };

  const handleSelectOne = (id: string, checked: boolean) => {
    if (checked) {
      setSelectedIds(prev => [...prev, id]);
    } else {
      setSelectedIds(prev => prev.filter(item => item !== id));
    }
  };

  // Payment Recording Modal State
  const [activePaymentInvoice, setActivePaymentInvoice] = useState<Invoice | null>(null);
  const [payStatus, setPayStatus] = useState<InvoiceStatus>('Paid');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);
  const [payMode, setPayMode] = useState('UPI');
  const [payRef, setPayRef] = useState('');

  // Filtering Logic
  const filteredInvoices = invoices.filter(inv => {
    const term = searchTerm.toLowerCase();
    const matchesSearch =
      inv.invoiceNo.toLowerCase().includes(term) ||
      (inv.poNumber || '').toLowerCase().includes(term) ||
      inv.customerDetails.customerName.toLowerCase().includes(term) ||
      (inv.customerDetails.contactPerson || '').toLowerCase().includes(term) ||
      (inv.customerDetails.email || '').toLowerCase().includes(term) ||
      (inv.customerDetails.phone || '').toLowerCase().includes(term) ||
      (inv.customerDetails.gstin || '').toLowerCase().includes(term) ||
      inv.grandTotal.toString().includes(term) ||
      inv.invoiceDate.includes(term) ||
      inv.status.toLowerCase().includes(term);

    const matchesStatus = statusFilter === 'all' || inv.status === statusFilter;

    let matchesDates = true;
    if (startDate) {
      matchesDates = matchesDates && new Date(inv.invoiceDate) >= new Date(startDate);
    }
    if (endDate) {
      matchesDates = matchesDates && new Date(inv.invoiceDate) <= new Date(endDate);
    }

    return matchesSearch && matchesStatus && matchesDates;
  });

  // Sorting Logic
  const sortedInvoices = [...filteredInvoices].sort((a, b) => {
    let valA: any = a[sortField as keyof Invoice];
    let valB: any = b[sortField as keyof Invoice];

    if (sortField === 'customerName') {
      valA = a.customerDetails.customerName;
      valB = b.customerDetails.customerName;
    }

    if (valA === undefined) return 1;
    if (valB === undefined) return -1;

    if (typeof valA === 'string') {
      return sortDirection === 'asc' 
        ? valA.localeCompare(valB) 
        : valB.localeCompare(valA);
    } else {
      return sortDirection === 'asc' 
        ? valA - valB 
        : valB - valA;
    }
  });

  // Pagination Calculations
  const totalItems = sortedInvoices.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedInvoices = sortedInvoices.slice(startIndex, startIndex + itemsPerPage);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1); // Reset page on sort change
  };

  // Export 1: General Invoice Logs via backend
  const handleExportInvoices = async () => {
    try {
      const response = await fetch('/api/export/invoices-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoices: filteredInvoices })
      });
      if (!response.ok) throw new Error('Network file transmission failed');
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoices_Log_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      alert('Error exporting invoice logs: ' + err);
    }
  };

  // Export 2: GST Reports via backend
  const handleExportGstReport = async () => {
    try {
      const response = await fetch('/api/export/gst-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoices: filteredInvoices })
      });
      if (!response.ok) throw new Error('Network file transmission failed');
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `GST_Report_Designing_Space_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      alert('Error exporting GST Report: ' + err);
    }
  };

  const handleOpenPaymentModal = (inv: Invoice) => {
    setActivePaymentInvoice(inv);
    setPayStatus(inv.status);
    setPayDate(inv.paymentDate || new Date().toISOString().split('T')[0]);
    setPayMode(inv.paymentMode || 'UPI');
    setPayRef(inv.transactionRef || '');
  };

  const handleRecordPayment = () => {
    if (activePaymentInvoice) {
      onUpdateStatus(activePaymentInvoice.id, payStatus, payDate, payMode, payRef);
      setActivePaymentInvoice(null);
    }
  };

  const procurementTotal = isPurchaseOrder ? invoices.reduce((sum, inv) => sum + inv.grandTotal, 0) : 0;
  const procurementPaid = isPurchaseOrder ? invoices.filter(i => i.status === 'Paid').reduce((sum, inv) => sum + inv.grandTotal, 0) : 0;
  const procurementPending = procurementTotal - procurementPaid;

  const isCompact = settings?.compactMode;
  const cellPadding = isCompact ? 'py-1 px-2' : 'py-2.5 px-3';
  const headerPadding = isCompact ? 'py-1 px-2 text-[9px]' : 'py-2.5 px-3 text-[10px]';

  return (
    <div className="space-y-4 font-sans relative">
      
      {isPurchaseOrder && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-center">
            <h4 className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Total Procurement</h4>
            <p className="text-xl font-mono font-bold text-slate-900">{formatCurrency(procurementTotal)}</p>
          </div>
          <div className="bg-emerald-50/50 p-4 rounded-xl border border-emerald-100 shadow-xs flex flex-col justify-center">
            <h4 className="text-[10px] text-emerald-600 font-bold uppercase tracking-wider mb-1">Paid Amount</h4>
            <p className="text-xl font-mono font-bold text-emerald-700">{formatCurrency(procurementPaid)}</p>
          </div>
          <div className="bg-rose-50/50 p-4 rounded-xl border border-rose-100 shadow-xs flex flex-col justify-center">
            <h4 className="text-[10px] text-rose-600 font-bold uppercase tracking-wider mb-1">Amount Due</h4>
            <p className="text-xl font-mono font-bold text-rose-700">{formatCurrency(procurementPending)}</p>
          </div>
        </div>
      )}

      {/* Search and Filters Section */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        
        {/* Row 1: Search and create buttons */}
        <div className="flex flex-col md:flex-row justify-between gap-3">
          <div className="relative flex-1">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <Search className="w-3.5 h-3.5" />
            </div>
            <input
              type="text"
              placeholder={isReceipt ? "Search by receipt number, client name, contact person, phone, email, amount, status..." : "Search by invoice number, contractor name, contact person, phone, email, GSTIN, amount, status..."}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-850 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-1 focus:ring-[#FACC15] focus:border-[#FACC15] font-sans"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportInvoices}
              className="px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-100 hover:text-slate-900 rounded-lg text-xs font-semibold text-slate-705 flex items-center gap-1 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 active:scale-95 shadow-xs hover:shadow-sm"
              title={isReceipt ? "Export all filtered receipts" : "Export all filtered invoices"}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              {isReceipt ? "Export Receipts" : "Export CSV"}
            </button>

            {!isReceipt && (
              <button
                onClick={handleExportGstReport}
                className="px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-100 hover:text-slate-900 rounded-lg text-xs font-semibold text-slate-705 flex items-center gap-1 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 active:scale-95 shadow-xs hover:shadow-sm"
                title="Compile and export structured GST reports"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-amber-550" />
                GST Report
              </button>
            )}

            <button
              onClick={() => onNavigate(isPurchaseOrder ? 'create_purchase_order' : isReceipt ? 'create_receipt' : isProforma ? 'create_proforma' : 'create')}
              className="px-4 py-1.5 bg-[#FACC15] hover:bg-[#E2B710] font-bold text-xs uppercase text-[#0F172A] rounded-lg cursor-pointer transition-all duration-200 hover:scale-[1.03] hover:shadow-md active:scale-95 flex items-center gap-1 shadow-xs"
            >
              {isPurchaseOrder ? "Add Purchase Invoice" : isReceipt ? "Add Receipt" : isProforma ? "Add Pro-forma" : "Add Invoice"}
            </button>
          </div>
        </div>

        {/* Row 2: Status lists and dates */}
        <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-slate-100 text-xs">
          
          {/* Status Drop */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-medium">Status:</span>
            <select
              className="px-2.5 py-1.5 border border-slate-200 text-slate-800 bg-slate-50/50 rounded-lg text-xs focus:outline-none"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="Paid">Paid Only</option>
              <option value="Pending">{isPurchaseOrder ? 'Due Only' : 'Pending Only'}</option>
              <option value="Partially Paid">Partically Paid Only</option>
              <option value="Cancelled">Cancelled Only</option>
            </select>
          </div>

          {/* Date from */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-medium">From:</span>
            <input
              type="date"
              className="px-2.5 py-1 bg-slate-50 border border-slate-201 rounded-lg text-xs text-slate-850 font-mono text-center focus:outline-none"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          {/* Date to */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-medium">To:</span>
            <input
              type="date"
              className="px-2.5 py-1 bg-slate-50 border border-slate-201 rounded-lg text-xs text-slate-850 font-mono text-center focus:outline-none"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          {/* Reset button */}
          {(searchTerm || statusFilter !== 'all' || startDate || endDate) && (
            <button
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('all');
                setStartDate('');
                setEndDate('');
                setSelectedIds([]);
              }}
              className="px-2 py-1.5 text-slate-400 hover:text-slate-700 font-semibold cursor-pointer flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              Reset Filters
            </button>
          )}

          {/* Bulk Action Options */}
          {selectedIds.length > 0 && !isViewer && (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  for (const id of selectedIds) {
                    const inv = invoices.find(i => i.id === id);
                    if (inv) {
                      await downloadInvoicePDF(inv, settings);
                      await new Promise(r => setTimeout(r, 800));
                    }
                  }
                  setSelectedIds([]);
                }}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg flex items-center gap-1 cursor-pointer transition shadow-xs text-[11px]"
                title="Download Selected as PDFs"
              >
                <Download className="w-3 h-3" />
                Download ({selectedIds.length})
              </button>

              <button
                onClick={() => {
                  const today = new Date().toISOString().split('T')[0];
                  selectedIds.forEach(id => {
                    const inv = invoices.find(i => i.id === id);
                    // Only update if not already Paid
                    if (inv && inv.status !== 'Paid') {
                      onUpdateStatus(id, 'Paid', today, 'Bank Transfer', 'Bulk Paid');
                    }
                  });
                  setSelectedIds([]);
                }}
                className="px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-700 font-bold rounded-lg flex items-center gap-1 cursor-pointer transition shadow-xs text-[11px] border border-teal-200"
                title="Mark Selected as Paid"
              >
                <CheckCircle2 className="w-3 h-3 text-teal-600" />
                Mark Paid ({selectedIds.length})
              </button>

              {canDelete && (
                <button
                  onClick={() => {
                    triggerDeleteConfirm(
                      selectedIds,
                      `Delete ${selectedIds.length} Invoices`,
                      `Are you absolutely sure you want to permanently delete the ${selectedIds.length} selected invoices? This operation is completely irreversible and will purge them from the system ledger database.`
                    );
                  }}
                  className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg flex items-center gap-1 cursor-pointer transition shadow-xs text-[11px]"
                  title="Delete Selected Invoices"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete ({selectedIds.length})
                </button>
              )}
            </div>
          )}

          {/* Records Counter */}
          <span className="ml-auto text-[11px] bg-slate-100 text-slate-600 px-2 py-1 rounded font-mono font-medium">
            {filteredInvoices.length} entries matching
          </span>
        </div>
      </div>

      {/* Main Ledger Listing Sheet */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {filteredInvoices.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-xs bg-slate-50/50">
            {searchTerm ? 'No Invoices Found matching search' : 'No Invoices Found'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-650 border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-505 font-bold uppercase tracking-wider border-b border-slate-200 text-[10px]">
                  {!isViewer && (
                    <th className={`${headerPadding} w-10 text-center select-none`}>
                      <input
                        type="checkbox"
                        className="rounded border-slate-300 text-amber-500 focus:ring-amber-500 cursor-pointer h-3.5 w-3.5 accent-[#FACC15]"
                        checked={paginatedInvoices.length > 0 && paginatedInvoices.every(inv => selectedIds.includes(inv.id))}
                        onChange={handleSelectAll}
                      />
                    </th>
                  )}
                  <th 
                    className={`${headerPadding} cursor-pointer hover:bg-slate-100 select-none transition`} 
                    onClick={() => handleSort('invoiceNo')}
                  >
                    <div className="flex items-center gap-1">
                      <span>{isReceipt ? "Receipt No" : "Invoice No"}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-450" />
                    </div>
                  </th>
                  {!isReceipt && (
                    <th 
                      className={`${headerPadding} cursor-pointer hover:bg-slate-100 select-none transition`} 
                      onClick={() => handleSort('poNumber')}
                    >
                      <div className="flex items-center gap-1">
                        <span>PO No.</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-450" />
                      </div>
                    </th>
                  )}
                  <th 
                    className={`${headerPadding} cursor-pointer hover:bg-slate-100 select-none transition`} 
                    onClick={() => handleSort('customerName')}
                  >
                    <div className="flex items-center gap-1">
                      <span>{isReceipt ? "Client Name" : "Billed To"}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-450" />
                    </div>
                  </th>
                  <th 
                    className={`${headerPadding} cursor-pointer hover:bg-slate-100 select-none transition`} 
                    onClick={() => handleSort('invoiceDate')}
                  >
                    <div className="flex items-center gap-1">
                      <span>Dates</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-450" />
                    </div>
                  </th>
                  {!isReceipt && <th className={`${headerPadding} text-center`}>Supply State</th>}
                  {!isReceipt && <th className={`${headerPadding} text-right`}>Taxable base</th>}
                  <th 
                    className={`${headerPadding} cursor-pointer hover:bg-slate-100 select-none text-right transition`} 
                    onClick={() => handleSort('grandTotal')}
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>{isReceipt ? "Total Amount" : "Invoice Sum"}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-450" />
                    </div>
                  </th>
                  <th className={`${headerPadding} text-center`}>Status</th>
                  <th className={`${headerPadding} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-100 ${isCompact ? 'text-[11px]' : 'text-sm'}`}>
                {paginatedInvoices.map((inv) => {
                  const isSelected = selectedIds.includes(inv.id);
                  return (
                    <tr key={inv.id} className={`transition-all duration-300 ease-out hover:scale-[1.015] hover:shadow-lg hover:z-20 relative ${isSelected ? 'bg-amber-50/40 hover:bg-amber-50/60' : 'hover:bg-slate-50 bg-white'}`}>
                      {/* Checkbox column */}
                      {!isViewer && (
                        <td className={`${cellPadding} text-center select-none`}>
                          <input
                            type="checkbox"
                            className="rounded border-slate-300 text-amber-500 focus:ring-amber-500 cursor-pointer h-3.5 w-3.5 accent-[#FACC15]"
                            checked={isSelected}
                            onChange={(e) => handleSelectOne(inv.id, e.target.checked)}
                          />
                        </td>
                      )}
                      {/* Invoice Number */}
                      <td className={`${cellPadding} font-mono font-bold text-slate-900`}>{inv.invoiceNo}</td>
                    
                      {!isReceipt && (
                        <td className={`${cellPadding} font-mono text-xs text-slate-500`}>
                          {inv.poNumber || '-'}
                        </td>
                      )}
                    
                    {/* Customer */}
                    <td className={`${cellPadding} font-medium text-slate-800`}>
                      <div>
                        <p className={`truncate max-w-[200px] font-semibold ${isCompact ? 'text-[11px]' : 'text-sm'}`}>{inv.customerDetails.customerName}</p>
                        {!isReceipt && (
                          <p className="text-[10px] text-slate-400 font-mono tracking-tight">{inv.customerDetails.gstin || 'Unregistered'}</p>
                        )}
                      </div>
                    </td>

                    {/* Dates */}
                    <td className={`${cellPadding} font-mono text-[11px] text-slate-500 leading-tight`}>
                      <div>
                        <p><span className="text-slate-400 select-none">{isReceipt ? "Rec:" : "Inv:"}</span> {inv.invoiceDate}</p>
                        <p className="mt-0.5"><span className="text-slate-400 select-none">Due:</span> {inv.dueDate}</p>
                        {false && inv.reminderSentDate && (
                          <p className="mt-0.5 text-emerald-500 font-bold" title={`Auto-reminder sent on ${inv.reminderSentDate}`}>+ Reminder Sent</p>
                        )}
                      </div>
                    </td>

                    {/* Supply State */}
                    {!isReceipt && (
                      <td className={`${cellPadding} text-center font-medium text-slate-700 text-xs`}>{inv.placeOfSupply}</td>
                    )}

                    {/* Taxable Value */}
                    {!isReceipt && (
                      <td className={`${cellPadding} text-right font-mono text-xs text-slate-500`}>{formatCurrency(inv.subtotal)}</td>
                    )}

                    {/* Grand Total */}
                    <td className={`${cellPadding} text-right font-mono font-bold text-slate-900 text-xs`}>{formatCurrency(inv.grandTotal)}</td>

                    {/* Status Badge */}
                    <td className={`${cellPadding} text-center select-none`}>
                      <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                        inv.status === 'Paid' ? 'bg-teal-50 border-teal-100 text-teal-700' :
                        inv.status === 'Pending' ? 'bg-amber-50 border-amber-100 text-amber-700' :
                        inv.status === 'Partially Paid' ? 'bg-indigo-50 border-indigo-100 text-indigo-700' :
                        'bg-slate-100 border-slate-200 text-slate-600'
                      }`}>
                        {inv.status === 'Pending' && isPurchaseOrder ? 'Due' : inv.status}
                      </span>
                    </td>

                    {/* Operational controls list */}
                    <td className={`${cellPadding} text-right text-xs`}>
                      <div className="flex items-center justify-end gap-1">
                        {(!inv.type || inv.type === "invoice") ? <InvoiceCopyActions invoice={inv} settings={settings} /> : (<button
                          onClick={() => downloadInvoicePDF(inv, settings)}
                          className="p-1 hover:bg-rose-50 text-rose-600 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                          title={isReceipt ? "Download Receipt PDF" : isPurchaseOrder ? "Download Purchase Invoice PDF" : isProforma ? "Download Pro-forma Invoice PDF" : "Download Tax Invoice PDF"}
                        >
                          <FileDown className="w-3.5 h-3.5" />
                        </button>)}

                        <button
                          onClick={() => downloadInvoiceHTML(inv, settings)}
                          className="p-1 hover:bg-emerald-50 text-emerald-600 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                          title={isReceipt ? "Download Receipt HTML" : isPurchaseOrder ? "Download Purchase Invoice HTML" : isProforma ? "Download Pro-forma Invoice HTML" : "Download Tax Invoice HTML"}
                        >
                          <FileCode className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => onSelectInvoice(inv)}
                          className="p-1 hover:bg-slate-100 text-slate-500 hover:text-amber-500 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                          title="Print / Save PDF Desk"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>

                        {(canEdit || canDelete) && (
                          <>
                            {canEdit && (
                            <button
                              onClick={() => onEditInvoice(inv)}
                              className="p-1 hover:bg-slate-100 text-slate-500 hover:text-slate-900 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                              title="Revise Invoice details"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            )}

                            {canEdit && onDuplicateInvoice && (
                              <button
                                onClick={() => onDuplicateInvoice(inv)}
                                className="p-1 hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                                title="Duplicate this invoice"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            )}
                            
                            {canEdit && (
                            <button
                              onClick={() => handleOpenPaymentModal(inv)}
                              className="p-1 hover:bg-teal-50 text-slate-500 hover:text-teal-600 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                              title="Record Payment parameters"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                            )}

                            {canDelete && (
                            <button
                              onClick={() => {
                                triggerDeleteConfirm(
                                  [inv.id],
                                  `Delete Invoice ${inv.invoiceNo}`,
                                  `Are you absolutely sure you want to permanently delete tax invoice ${inv.invoiceNo} billed to ${inv.customerDetails.customerName}? All registered parameters will be scrubbed.`
                                );
                              }}
                              className="p-1 hover:bg-rose-50 text-slate-500 hover:text-rose-600 rounded transition-all duration-200 hover:scale-120 hover:shadow-xs active:scale-90 cursor-pointer"
                              title="Permanently Delete Invoice"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="bg-white px-4 py-3 border border-slate-200 rounded-xl flex items-center justify-between sm:px-6 shadow-2xs mt-4">
          <div className="flex-1 flex justify-between sm:hidden">
            <button
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className="relative inline-flex items-center px-4 py-2 border border-slate-200 text-xs font-semibold rounded-md text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              Previous
            </button>
            <button
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="ml-3 relative inline-flex items-center px-4 py-2 border border-slate-200 text-xs font-semibold rounded-md text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              Next
            </button>
          </div>
          <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
            <div>
              <p className="text-xs text-slate-650">
                Showing{' '}
                <span className="font-mono font-bold text-slate-900">{startIndex + 1}</span>
                {' '}to{' '}
                <span className="font-mono font-bold text-slate-900">
                  {Math.min(startIndex + itemsPerPage, totalItems)}
                </span>
                {' '}of{' '}
                <span className="font-mono font-bold text-slate-900">{totalItems}</span>
                {' '}entries
              </p>
            </div>
            <div>
              <nav className="relative z-0 inline-flex rounded-md shadow-xs -space-x-px" aria-label="Pagination">
                <button
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-slate-200 bg-white text-xs font-semibold text-slate-500 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <span className="sr-only">Previous</span>
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {Array.from({ length: totalPages }).map((_, idx) => {
                  const page = idx + 1;
                  const isCurrent = page === currentPage;
                  return (
                    <button
                      key={page}
                      onClick={() => setCurrentPage(page)}
                      className={`relative inline-flex items-center px-3.5 py-2 border text-xs font-bold leading-none cursor-pointer ${
                        isCurrent
                          ? 'z-10 bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {page}
                    </button>
                  );
                })}
                <button
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="relative inline-flex items-center px-2 py-2 rounded-r-md border border-slate-200 bg-white text-xs font-semibold text-slate-500 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <span className="sr-only">Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </nav>
            </div>
          </div>
        </div>
      )}

      {/* Record Payment slide-in overlay modal / panel */}
      {activePaymentInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex justify-center items-center p-4 z-50 animate-fade-in font-sans">
          <div className="bg-white w-full max-w-md p-6 rounded-2xl border border-slate-200 md:shadow-2xl space-y-4">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Record Payment Parameters</h4>
                <p className="text-[10px] text-slate-450 font-mono mt-0.5">INVOICE: {activePaymentInvoice.invoiceNo}</p>
              </div>
              <button
                onClick={() => setActivePaymentInvoice(null)}
                className="p-1 hover:bg-slate-100 hover:text-slate-900 rounded-md transition cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            {/* Total balance indicators */}
            <div className="bg-amber-50/70 p-3 rounded-xl flex justify-between items-center text-xs border border-amber-100">
              <span className="font-semibold text-amber-800">Gross Payable Amount:</span>
              <span className="font-mono font-bold text-amber-950 text-sm">{formatCurrency(activePaymentInvoice.grandTotal)}</span>
            </div>

            {/* Quick Action: Download Invoice */}
            <div className="p-3 bg-emerald-50/50 border border-emerald-100 rounded-xl flex items-center justify-between text-xs space-x-2">
              <div>
                <p className="font-bold text-emerald-800">Need the invoice copy?</p>
                <p className="text-[10px] text-emerald-600">Save the fully formatted offline HTML document now.</p>
              </div>
              <button
                type="button"
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg flex items-center gap-1 cursor-pointer transition active:scale-95 text-[11px]"
                onClick={() => downloadInvoiceHTML(activePaymentInvoice, settings)}
              >
                <Download className="w-3.5 h-3.5" />
                Download HTML
              </button>
            </div>

            {/* Inputs */}
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Mark Status</label>
                <select
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50/50 font-bold focus:outline-none"
                  value={payStatus}
                  onChange={(e) => setPayStatus(e.target.value as InvoiceStatus)}
                >
                  <option value="Paid">Fully Paid (Cleared)</option>
                  <option value="Pending">{isPurchaseOrder ? 'Due (Unpaid)' : 'Pending (Unpaid)'}</option>
                  <option value="Partially Paid">Partially Settled</option>
                  <option value="Cancelled">Aborted (Cancelled)</option>
                </select>
              </div>

              {payStatus !== 'Pending' && (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Receipt Date</label>
                    <input
                      type="date"
                      required
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none font-mono"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Payment Channel</label>
                    <select
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50/50 font-semibold focus:outline-none"
                      value={payMode}
                      onChange={(e) => setPayMode(e.target.value)}
                    >
                      <option value="UPI">UPI QR Scanner (Direct)</option>
                      <option value="NEFT">Online NEFT Bank Transfer</option>
                      <option value="Cheque">Physical Clearing Cheque</option>
                      <option value="Cash">Cash Receipt</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">URN / Reference ID No</label>
                    <input
                      type="text"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none font-mono text-xs"
                      placeholder="e.g. TXN9611818296YBL901"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            {/* Modal Controls */}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 items-center">
              <button
                type="button"
                className="mr-auto px-3.5 py-2 hover:bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold rounded-lg flex items-center gap-1 cursor-pointer transition active:scale-95 text-xs shadow-xs"
                onClick={() => downloadInvoiceHTML(activePaymentInvoice, settings)}
              >
                <Download className="w-3.5 h-3.5" />
                Download Copy
              </button>
              <button
                type="button"
                className="px-4 py-2 border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer text-xs font-semibold"
                onClick={() => setActivePaymentInvoice(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="px-5 py-2 bg-[#FACC15] hover:bg-[#E2B710] font-bold text-[#0F172A] rounded-lg cursor-pointer text-xs"
                onClick={handleRecordPayment}
              >
                Log Change
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modern, 100% sandboxed iframe-safe React Confirmation Dialogue */}
      <ConfirmModal
        isOpen={deleteDialog.isOpen}
        title={deleteDialog.title}
        message={deleteDialog.message}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteDialog({ isOpen: false, idsToDelete: [], title: '', message: '' })}
      />
    </div>
  );
};
