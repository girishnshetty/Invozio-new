import { formatCurrency } from '../utils/currency';
import React, { useState } from 'react';
import { Invoice, InvoiceStatus } from '../types';

import { 
  CreditCard, 
  Search, 
  Filter, 
  ArrowUpRight, 
  DollarSign, 
  Calendar, 
  CheckCircle, 
  Clock, 
  Layers,
  FileSpreadsheet,
  Download
} from 'lucide-react';

interface PaymentsViewProps {
  invoices: Invoice[];
  onSelectInvoice: (invoice: Invoice) => void;
  userRole?: string;
  onUpdateStatus?: (id: string, status: InvoiceStatus, date?: string, mode?: string, ref?: string) => void;
  isCompact?: boolean;
}

export const PaymentsView: React.FC<PaymentsViewProps> = ({ 
  invoices, 
  onSelectInvoice, 
  userRole,
  onUpdateStatus,
  isCompact
}) => {
  const isViewer = userRole === 'viewer';
  const [searchTerm, setSearchTerm] = useState('');
  const [modeFilter, setModeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Filter out invoices that have been processed
  const paidInvoices = invoices.filter(inv => {
    const matchesSearch = 
      inv.invoiceNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.customerDetails.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (inv.transactionRef || '').toLowerCase().includes(searchTerm.toLowerCase());
    
    // We only show items that are 'Paid' or 'Partially Paid' or 'Pending' (with records)
    const matchesStatus = statusFilter === 'all' || inv.status === statusFilter;
    
    const matchesMode = modeFilter === 'all' || (inv.paymentMode && inv.paymentMode.toLowerCase() === modeFilter.toLowerCase());
    
    return matchesSearch && matchesStatus && matchesMode;
  });

  // Calculate statistics 
  const totalReceived = invoices
    .filter(inv => inv.status === 'Paid')
    .reduce((sum, inv) => sum + inv.grandTotal, 0);

  const totalOutstanding = invoices
    .filter(inv => inv.status === 'Pending')
    .reduce((sum, inv) => sum + inv.grandTotal, 0);

  const upiSum = invoices
    .filter(inv => inv.status === 'Paid' && inv.paymentMode === 'UPI')
    .reduce((sum, inv) => sum + inv.grandTotal, 0);

  const bankSum = invoices
    .filter(inv => inv.status === 'Paid' && (inv.paymentMode === 'NEFT' || inv.paymentMode === 'Bank' || inv.paymentMode === 'NetBanking'))
    .reduce((sum, inv) => sum + inv.grandTotal, 0);

  const cashSum = invoices
    .filter(inv => inv.status === 'Paid' && inv.paymentMode === 'Cash')
    .reduce((sum, inv) => sum + inv.grandTotal, 0);

  // Export payments csv
  const handleExportPayments = () => {
    try {
      const headers = ['Receipt/Invoice No', 'Type', 'Customer', 'Date Paid', 'Payment Mode', 'Reference ID', 'Amount Received'];
      const rows = invoices
        .filter(inv => inv.status === 'Paid')
        .map(inv => [
          `"${inv.invoiceNo}"`,
          `"${inv.type === 'receipt' ? 'Receipt' : 'Invoice'}"`,
          `"${inv.customerDetails.customerName.replace(/"/g, '""')}"`,
          `"${inv.paymentDate || inv.invoiceDate}"`,
          `"${inv.paymentMode || 'N/A'}"`,
          `"${inv.transactionRef || 'N/A'}"`,
          inv.grandTotal.toFixed(2)
        ]);

      const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Payments_Ledger_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      alert('Error exporting payments: ' + err);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold tracking-tight text-slate-900">Payments Settlement Registers</h2>
          <p className="text-slate-500 text-xs mt-0.5">Track, audit, search, and manage payments, settlement modes, and pending dues across company clients.</p>
        </div>
        <button
          onClick={handleExportPayments}
          className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold text-xs uppercase tracking-wider rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
          Export Payments Ledger (CSV)
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Total Settlements Received</span>
            <div className="text-lg font-bold text-emerald-600 mt-1 font-mono">{formatCurrency(totalReceived)}</div>
            <span className="text-[9.5px] mt-1 text-slate-500 block">Cleared invoices/receipts</span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
            <CheckCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">UPI Collections</span>
            <div className="text-lg font-bold text-blue-600 mt-1 font-mono">{formatCurrency(upiSum)}</div>
            <span className="text-[9.5px] mt-1 text-slate-500 block">Instant QR codes</span>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-lg">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Bank NetBanking / Transfers</span>
            <div className="text-lg font-bold text-indigo-600 mt-1 font-mono">{formatCurrency(bankSum)}</div>
            <span className="text-[9.5px] mt-1 text-slate-500 block">RTGS & NEFT settlements</span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-lg">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center justify-between">
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Outstanding Accounts Particulars</span>
            <div className="text-lg font-bold text-amber-600 mt-1 font-mono">{formatCurrency(totalOutstanding)}</div>
            <span className="text-[9.5px] mt-1 text-slate-500 block">Awaiting customer clearance</span>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-lg">
            <Clock className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Control bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:max-w-xs">
          <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center">
            <Search className="w-4 h-4 text-slate-400" />
          </span>
          <input
            type="text"
            placeholder="Search Reference, Bill No, Client..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 pr-3 py-1.5 w-full border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-400 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          {/* Mode Selector */}
          <div className="flex items-center gap-1.5 bg-slate-50 border p-1 rounded-lg">
            <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 px-1.5">Mode:</span>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="text-xs bg-transparent border-none py-0.5 pr-6 pl-1 focus:ring-0 focus:outline-none font-semibold text-slate-700 cursor-pointer"
            >
              <option value="all">All Modes</option>
              <option value="upi">UPI</option>
              <option value="cash">Cash</option>
              <option value="neft">NEFT / RTGS</option>
              <option value="netbanking">Net Banking</option>
            </select>
          </div>

          {/* Status selector */}
          <div className="flex items-center gap-1.5 bg-slate-50 border p-1 rounded-lg">
            <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 px-1.5">Dues:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs bg-transparent border-none py-0.5 pr-6 pl-1 focus:ring-0 focus:outline-none font-semibold text-slate-700 cursor-pointer"
            >
              <option value="all">All (Paid & Pending)</option>
              <option value="Paid">Fully Paid</option>
              <option value="Pending">Pending / Unpaid</option>
              <option value="Partially Paid">Partially Paid</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Grid table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 border-collapse">
            <thead className={`bg-[#0F172A] text-slate-200 uppercase tracking-wider font-bold ${isCompact ? 'text-[9px]' : 'text-[10px]'}`}>
              <tr>
                <th className={isCompact ? 'py-1 px-2' : 'py-3 px-4'}>Receipt / Bill ID</th>
                <th className={isCompact ? 'py-1 px-2' : 'py-3 px-4'}>Billed to Customer</th>
                <th className={isCompact ? 'py-1 px-2' : 'py-3 px-4'}>Transaction Reference</th>
                <th className={isCompact ? 'py-1 px-2' : 'py-3 px-4'}>Date Settled</th>
                <th className={`text-center ${isCompact ? 'py-1 px-2' : 'py-3 px-4'}`}>Settlement Mode</th>
                <th className={`text-right ${isCompact ? 'py-1 px-2' : 'py-3 px-4'}`}>Amount Received</th>
                <th className={`text-center ${isCompact ? 'py-1 px-2' : 'py-3 px-4'}`}>Status</th>
                <th className={`text-right ${isCompact ? 'py-1 px-2' : 'py-3 px-4'}`}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {paidInvoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-55/40 transition">
                  {/* Bill Item */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} font-mono font-bold text-slate-900`}>
                    <div className={isCompact ? 'text-[11px]' : 'text-xs'}>{inv.invoiceNo}</div>
                    <span className={`${isCompact ? 'text-[8px]' : 'text-[9px]'} text-slate-400 uppercase font-sans mt-0.5 inline-block font-semibold bg-slate-100 px-1.5 rounded`}>
                      {inv.type === 'receipt' ? 'Receipt' : 'GST Invoice'}
                    </span>
                  </td>
                  {/* Customer */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} font-semibold text-slate-800 ${isCompact ? 'text-[11px]' : 'text-xs'}`}>
                    {inv.customerDetails.customerName}
                  </td>
                  {/* Reference ID */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} font-mono ${isCompact ? 'text-[11px]' : 'text-xs'}`}>
                    {inv.transactionRef ? (
                      <span className="text-[#0ea5e9] bg-[#0ea5e9]/10 px-2 py-0.5 rounded font-bold">
                        {inv.transactionRef}
                      </span>
                    ) : (
                      <span className="text-slate-400 italic">No reference ID</span>
                    )}
                  </td>
                  {/* Payment date */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} text-slate-500 font-mono ${isCompact ? 'text-[11px]' : 'text-xs'}`}>
                    {inv.paymentDate || inv.invoiceDate}
                  </td>
                  {/* Mode */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} text-center`}>
                    {inv.paymentMode ? (
                      <span className={`bg-slate-100 text-slate-800 font-bold px-2 py-0.5 rounded font-mono ${isCompact ? 'text-[9px]' : 'text-[10px]'}`}>
                        {inv.paymentMode}
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  {/* Gross Price */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} text-right font-mono font-bold text-slate-900 ${isCompact ? 'text-[11px]' : 'text-xs'}`}>
                    {formatCurrency(inv.grandTotal)}
                  </td>
                  {/* Status Badge */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} text-center`}>
                    <span className={`px-2 py-0.5 rounded ${isCompact ? 'text-[8px]' : 'text-[9px]'} font-bold uppercase ${
                      inv.status === 'Paid' ? 'bg-emerald-50 border border-emerald-250 text-emerald-700' :
                      inv.status === 'Cancelled' ? 'bg-rose-50 border border-rose-250 text-rose-700' :
                      'bg-amber-50 border border-amber-250 text-amber-700'
                    }`}>
                      {inv.status}
                    </span>
                  </td>
                  {/* Actions context */}
                  <td className={`${isCompact ? 'py-1.5 px-2' : 'py-3 px-4'} text-right`}>
                    <button
                      onClick={() => onSelectInvoice(inv)}
                      className={`px-2.5 py-1 ${isCompact ? 'text-[9px]' : 'text-[10px]'} bg-slate-50 hover:bg-slate-150 border border-slate-200 text-slate-700 hover:text-slate-900 rounded font-semibold transition cursor-pointer inline-flex items-center gap-1`}
                    >
                      <span>Receipt Preview</span>
                      <ArrowUpRight className="w-2.5 h-2.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {paidInvoices.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400 italic">
                    No matching payment logs recorded in database.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
