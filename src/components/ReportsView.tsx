import { formatCurrency } from '../utils/currency';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Invoice } from '../types';

import { AreaChart, TrendingUp, ShieldAlert, Coins, Tag, Printer, Sparkles } from 'lucide-react';

interface ReportsViewProps {
  invoices: Invoice[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({ invoices }) => {
  // Aggregate Financial metrics
  const totalCreated = invoices.length;
  const grossInvoiced = invoices.reduce((sum, inv) => sum + inv.grandTotal, 0);
  
  const paidInvoiceLogs = invoices.filter(inv => inv.status === 'Paid');
  const totalCollections = paidInvoiceLogs.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const totalTaxableBase = paidInvoiceLogs.reduce((sum, inv) => sum + inv.subtotal, 0);

  // Collected Taxes breakdown (for Paid invoices ONLY as realized collections)
  const cgstPool = paidInvoiceLogs.reduce((sum, inv) => sum + (inv.cgstTotal || 0), 0);
  const sgstPool = paidInvoiceLogs.reduce((sum, inv) => sum + (inv.sgstTotal || 0), 0);
  const igstPool = paidInvoiceLogs.reduce((sum, inv) => sum + (inv.igstTotal || 0), 0);
  const grossGstPool = cgstPool + sgstPool + igstPool;

  const outstandingInvoices = invoices.filter(inv => inv.status === 'Pending' || inv.status === 'Partially Paid');
  const outstandingSum = outstandingInvoices.reduce((sum, inv) => sum + inv.grandTotal, 0);

  // Group by Customers
  const customerSummary: { [name: string]: { total: number; count: number } } = {};
  invoices.forEach(inv => {
    const name = inv.customerDetails.customerName;
    if (!customerSummary[name]) {
      customerSummary[name] = { total: 0, count: 0 };
    }
    customerSummary[name].total += inv.grandTotal;
    customerSummary[name].count += 1;
  });

  const customerRows = Object.entries(customerSummary).map(([name, data]) => ({
    name,
    total: data.total,
    count: data.count
  })).sort((a, b) => b.total - a.total);

  return (
    <div className="space-y-6 font-sans">
      
      {/* Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        
        {/* Metric 1 */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/95 shadow-sm flex items-start gap-4">
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Coins className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-450 text-slate-500">Realized Collections</p>
            <h4 className="text-xl font-bold font-mono tracking-tight text-slate-900 mt-1">{formatCurrency(totalCollections)}</h4>
            <span className="text-[10px] text-slate-400 block mt-1">Aggregates {paidInvoiceLogs.length} settled invoices</span>
          </div>
        </div>

        {/* Metric 2 */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/95 shadow-sm flex items-start gap-4">
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-450 text-slate-500">Tax Collections Pool</p>
            <h4 className="text-xl font-bold font-mono tracking-tight text-emerald-700 mt-1">{formatCurrency(grossGstPool)}</h4>
            <span className="text-[10px] text-emerald-500 block font-medium mt-1">Realized GST liabilities</span>
          </div>
        </div>

        {/* Metric 3 */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/95 shadow-sm flex items-start gap-4">
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-450 text-slate-500">Accounts Receivable</p>
            <h4 className="text-xl font-bold font-mono tracking-tight text-amber-600 mt-1">{formatCurrency(outstandingSum)}</h4>
            <span className="text-[10px] text-amber-500 block font-medium mt-1">Outstanding pending files count: {outstandingInvoices.length}</span>
          </div>
        </div>
      </div>

      {/* Tax Report Breakdown and Custom Customer Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Left Side: Tax Ledger */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-800">GST Collection Ledger (Audit Sheet)</h3>
          <p className="text-xs text-slate-500 pb-2">Centralized summary of local state splits (SGST + CGST) and interstate shipments (IGST)</p>

          <div className="space-y-3.5 text-xs text-slate-705">
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-450">Taxable Value base (INR)</span>
              <span className="font-mono font-bold text-slate-800">{formatCurrency(totalTaxableBase)}</span>
            </div>

            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-450">Central G.S.T. (CGST) Pool</span>
              <span className="font-mono font-medium text-slate-800">{formatCurrency(cgstPool)}</span>
            </div>

            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-450">State G.S.T. (SGST) Pool</span>
              <span className="font-mono font-medium text-slate-800">{formatCurrency(sgstPool)}</span>
            </div>

            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-450">Integrated G.S.T. (IGST) Pool</span>
              <span className="font-mono font-medium text-slate-800">{formatCurrency(igstPool)}</span>
            </div>

            <div className="flex justify-between py-3 border-t-2 border-slate-200 font-bold text-slate-900 bg-slate-50 pl-2 rounded-lg">
              <span>Gross Tax Pool liabilities</span>
              <span className="font-mono text-emerald-600 pr-2 font-bold">{formatCurrency(grossGstPool)}</span>
            </div>
          </div>
        </div>

        {/* Right Side: Visual SVG Client representation bar chart */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Invoice distribution per Corporate client</h3>
              <p className="text-xs text-slate-500">Gross billing distributions categorized by legal customer records</p>
            </div>
            <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-mono font-semibold">LEADERBOARD</span>
          </div>

          <div className="space-y-4">
            {customerRows.slice(0, 4).map((row, idx) => {
              const maxVal = customerRows[0]?.total || 1;
              const ratio = Math.min(100, Math.max(12, (row.total / maxVal) * 100));
              return (
                <div key={row.name} className="space-y-1.5 text-xs">
                  <div className="flex justify-between leading-none font-semibold">
                    <span className="truncate max-w-[220px] text-slate-850 font-sans">{row.name}</span>
                    <span className="font-mono text-slate-950 font-bold">{formatCurrency(row.total)}</span>
                  </div>
                  
                  {/* Progress indicator scale */}
                  <div className="w-full h-2.5 bg-slate-50 rounded-full border border-slate-100 overflow-hidden relative">
                    <div
                      className="h-full bg-[#FACC15] rounded-full transition-all duration-500"
                      style={{ width: `${ratio}%` }}
                    ></div>
                  </div>
                  
                  <div className="flex leading-none text-[10px] text-slate-400">
                    <span>{row.count} Invoiced files mapped</span>
                  </div>
                </div>
              );
            })}

            {customerRows.length === 0 && (
              <div className="text-center py-12 text-slate-400 text-xs py-10">
                No billing metrics available to compute leaderboards.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reports compliance and legal disclaimers */}
      <div className="bg-amber-50 border border-amber-200/80 p-5 rounded-2xl flex gap-4 text-xs text-slate-700 max-w-4xl">
        <Sparkles className="w-6 h-6 text-amber-500 flex-shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-amber-900">GST Compliance Audit Info:</span>
          <p className="mt-1 leading-relaxed text-slate-650">
            Invozio reports obey exact CGST, SGST, representing regional limits for Bangalore central circles. Always double-verify Place of Supply details with active customer GSTR sheets prior to drafting annual corporate summaries.
          </p>
        </div>
      </div>
    </div>
  );
};
