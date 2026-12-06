import { downloadCSV, postedSale, collectedAmount, outstanding } from '../utils/billing';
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

export const ReportsView: React.FC<ReportsViewProps> = ({ invoices: documents }) => {
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const invalidRange = Boolean(from && to && from > to);
  const invoices = documents.filter(i => postedSale(i) && (!from || i.invoiceDate >= from) && (!to || i.invoiceDate <= to));
  function exportReport() {
    downloadCSV('sales-report.csv', [
      ['Invoice', 'Date', 'Customer', 'Gross INR', 'Collections net of refunds INR', 'Outstanding INR', 'CGST', 'SGST', 'IGST', 'Cess'],
      ...invoices.map(i => [i.invoiceNo, i.invoiceDate, i.customerDetails.customerName, i.grandTotal, collectedAmount(i), outstanding(i), i.cgstTotal, i.sgstTotal, i.igstTotal, i.cessTotal || 0]),
    ]);
  }
  // Aggregate Financial metrics
  const totalCreated = invoices.length;
  const grossInvoiced = invoices.reduce((sum, inv) => sum + inv.grandTotal, 0);
  
  const paidInvoiceLogs = invoices.filter(inv => inv.status === 'Paid');
  const totalCollections = invoices.reduce((sum, inv) => sum + collectedAmount(inv), 0);
  const totalTaxableBase = paidInvoiceLogs.reduce((sum, inv) => sum + inv.subtotal, 0);

  // Collected Taxes breakdown (for Paid invoices ONLY as realized collections)
  const cgstPool = paidInvoiceLogs.reduce((sum, inv) => sum + (inv.cgstTotal || 0), 0);
  const sgstPool = paidInvoiceLogs.reduce((sum, inv) => sum + (inv.sgstTotal || 0), 0);
  const igstPool = paidInvoiceLogs.reduce((sum, inv) => sum + (inv.igstTotal || 0), 0);
  const grossGstPool = cgstPool + sgstPool + igstPool;

  const outstandingInvoices = invoices.filter(inv => outstanding(inv) > 0);
  const outstandingSum = outstandingInvoices.reduce((sum, inv) => sum + outstanding(inv), 0);

  // Group by Customers
  const customerSummary = new Map<string, { id: string; name: string; total: number; count: number }>();
  for (const inv of invoices) {
    const name = inv.customerDetails.customerName;
    const id = inv.customerId || name;
    const entry = customerSummary.get(id) || { id, name, total: 0, count: 0 };
    entry.total += inv.grandTotal;
    entry.count++;
    customerSummary.set(id, entry);
  }
  const customerRows = Array.from(customerSummary.values()).sort((a, b) => b.total - a.total);

  return (
    <div className="space-y-6 font-sans">
      
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <label>From date<input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
        <label>To date<input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
        <button className="btn" onClick={() => { setFrom(''); setTo(''); }}>All dates</button>
        <button className="btn primary" disabled={!invoices.length} onClick={exportReport}>Export sales CSV</button>
      </div>
      {invalidRange ? <p role="alert">The end date must be on or after the start date.</p> :
        <p aria-live="polite">{totalCreated} posted invoices · Gross invoiced {formatCurrency(grossInvoiced)}</p>}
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
            <span className="text-[10px] text-slate-400 block mt-1">Includes partial payments, net of refunds</span>
          </div>
        </div>

        {/* Metric 2 */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/95 shadow-sm flex items-start gap-4">
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-450 text-slate-500">GST on paid invoices</p>
            <h4 className="text-xl font-bold font-mono tracking-tight text-emerald-700 mt-1">{formatCurrency(grossGstPool)}</h4>
            <span className="text-[10px] text-emerald-500 block font-medium mt-1">Fully paid invoices only</span>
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
            <span className="text-[10px] text-amber-500 block font-medium mt-1">Open invoices: {outstandingInvoices.length}</span>
          </div>
        </div>
      </div>

      {/* Tax Report Breakdown and Custom Customer Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Left Side: Tax Ledger */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-800">GST breakdown on paid invoices</h3>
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
              <span>GST on fully paid invoices</span>
              <span className="font-mono text-emerald-600 pr-2 font-bold">{formatCurrency(grossGstPool)}</span>
            </div>
          </div>
        </div>

        {/* Right Side: Visual SVG Client representation bar chart */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-800">Top customers by invoiced value</h3>
              <p className="text-xs text-slate-500">Gross billing distributions categorized by legal customer records</p>
            </div>
            <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-mono font-semibold">LEADERBOARD</span>
          </div>

          <div className="space-y-4">
            {customerRows.slice(0, 4).map((row, idx) => {
              const maxVal = customerRows[0]?.total || 1;
              const ratio = Math.min(100, maxVal ? (row.total / maxVal) * 100 : 0);
              return (
                <div key={row.id} className="space-y-1.5 text-xs">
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
                    <span>{row.count} invoices</span>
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
          <span className="font-bold text-amber-900">Report scope</span>
          <p className="mt-1 leading-relaxed text-slate-650">
            The GST breakdown covers fully paid invoices only. Use the GST workspace for tax periods, credit notes and filing reports.
          </p>
        </div>
      </div>
    </div>
  );
};
