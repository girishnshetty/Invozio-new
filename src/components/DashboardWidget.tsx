import React from 'react';
import { Invoice } from '../types';
import { formatCurrency } from '../utils/currency';
import { FileText, Clock, TrendingUp, AlertCircle } from 'lucide-react';

interface DashboardWidgetProps {
  invoices: Invoice[];
  onNavigate?: (tab: string) => void;
}

export const DashboardWidget: React.FC<DashboardWidgetProps> = ({ invoices, onNavigate }) => {
  // Helper to parse dates in local timezone
  const parseLocalDate = (dateStr: string) => {
    if (!dateStr) return new Date();
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1; // 0-indexed
      const day = parseInt(parts[2], 10);
      return new Date(year, month, day);
    }
    return new Date(dateStr);
  };

  const today = new Date();

  // 1. Total Invoiced This Month (sales & receipts where type !== 'purchase_order' and status !== 'Cancelled')
  const thisMonthInvoices = invoices.filter(inv => {
    if (!inv.invoiceDate || inv.type === 'purchase_order') return false;
    const d = parseLocalDate(inv.invoiceDate);
    return (
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear() &&
      inv.status !== 'Cancelled'
    );
  });
  const totalInvoicedThisMonth = thisMonthInvoices.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const invoicedCount = thisMonthInvoices.length;

  // 2. Outstanding Payments (type !== 'purchase_order' and (Pending or Partially Paid))
  const outstandingInvoices = invoices.filter(inv => {
    if (inv.type === 'purchase_order') return false;
    return inv.status === 'Pending' || inv.status === 'Partially Paid';
  });
  const totalOutstanding = outstandingInvoices.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const outstandingCount = outstandingInvoices.length;

  // Let's also calculate the overdue ones just for rich, professional details (Due Date has passed and is outstanding)
  const overdueInvoices = outstandingInvoices.filter(inv => {
    if (!inv.dueDate) return false;
    const due = parseLocalDate(inv.dueDate);
    due.setHours(23, 59, 59, 999);
    return due.getTime() < today.getTime();
  });
  const totalOverdue = overdueInvoices.reduce((sum, inv) => sum + inv.grandTotal, 0);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full mb-6">
      {/* Card 1: Total Invoiced This Month */}
      <div
        className="relative bg-gradient-to-br from-white to-slate-50 border border-slate-200 p-6 rounded-2xl shadow-sm overflow-hidden group cursor-pointer flex flex-col justify-between h-48 select-none"
        onClick={() => onNavigate?.('sales')}
      >
        {/* Decorative backdrop glow */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/5 rounded-full blur-2xl transform translate-x-8 -translate-y-8 group-hover:bg-indigo-500/10 transition-colors duration-300" />
        
        <div className="flex justify-between items-start">
          <div className="space-y-1">
            <span className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              Current Period Summary
            </span>
            <h3 className="text-sm font-semibold text-slate-800">
              Total Invoiced This Month
            </h3>
          </div>
          <div className="p-3 bg-indigo-50 border border-indigo-100/50 text-indigo-600 rounded-xl transition-all duration-300 group-hover:scale-110 group-hover:bg-indigo-100 group-hover:text-indigo-700">
            <FileText className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-1 mt-3">
          <div className="text-3xl font-extrabold text-slate-900 tracking-tight font-mono">
            {formatCurrency(totalInvoicedThisMonth)}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            <span>
              Total of <span className="font-bold text-slate-700">{invoicedCount}</span> sales invoices
            </span>
          </div>
        </div>

        {/* Highlight footer/accent bar */}
        <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-gradient-to-r from-indigo-500 to-blue-500 transform scale-x-95 group-hover:scale-x-100 transition-transform duration-350 origin-left" />
      </div>

      {/* Card 2: Outstanding Payments */}
      <div
        className="relative bg-gradient-to-br from-white to-slate-50 border border-slate-200 p-6 rounded-2xl shadow-sm overflow-hidden group cursor-pointer flex flex-col justify-between h-48 select-none"
        onClick={() => onNavigate?.('sales')}
      >
        {/* Decorative backdrop glow */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 rounded-full blur-2xl transform translate-x-8 -translate-y-8 group-hover:bg-amber-500/10 transition-colors duration-300" />

        <div className="flex justify-between items-start">
          <div className="space-y-1">
            <span className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
              Receivables Ledger
            </span>
            <h3 className="text-sm font-semibold text-slate-800">
              Outstanding Payments
            </h3>
          </div>
          <div className="p-3 bg-amber-50 border border-amber-100/50 text-amber-600 rounded-xl transition-all duration-300 group-hover:scale-110 group-hover:bg-amber-100 group-hover:text-amber-700">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-1 mt-3">
          <div className="text-3xl font-extrabold text-amber-600 tracking-tight font-mono">
            {formatCurrency(totalOutstanding)}
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 font-medium">
            <span>
              <span className="font-bold text-slate-700">{outstandingCount}</span> pending invoices
            </span>
            {totalOverdue > 0 && (
              <span className="flex items-center gap-1 text-rose-600 font-semibold bg-rose-50 px-1.5 py-0.5 rounded">
                <AlertCircle className="w-3 h-3 shrink-0" />
                {formatCurrency(totalOverdue)} Overdue
              </span>
            )}
          </div>
        </div>

        {/* Highlight footer/accent bar */}
        <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-500 to-orange-500 transform scale-x-95 group-hover:scale-x-100 transition-transform duration-350 origin-left" />
      </div>
    </div>
  );
};
