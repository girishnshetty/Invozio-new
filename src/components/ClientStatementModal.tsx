import React, { useMemo } from 'react';
import { Customer, Invoice } from '../types';
import { SaaSStore } from '../utils/saasStore';
import { X, Printer, FileText } from 'lucide-react';
import { formatCurrency } from '../utils/currency';
import { parseLocalDate } from '../utils/helpers';

interface ClientStatementModalProps {
  customer: Customer;
  onClose: () => void;
  orgId: string;
}

export const ClientStatementModal: React.FC<ClientStatementModalProps> = ({ customer, onClose, orgId }) => {
  const invoices = useMemo(() => {
    const all = SaaSStore.getInvoices(orgId);
    return all.filter(inv => inv.customerDetails?.customerName === customer.customerName || inv.customerId === customer.id);
  }, [customer, orgId]);

  const sortedInvoices = useMemo(() => {
    return [...invoices].sort((a, b) => {
      const aDate = a.invoiceDate ? parseLocalDate(a.invoiceDate).getTime() : 0;
      const bDate = b.invoiceDate ? parseLocalDate(b.invoiceDate).getTime() : 0;
      return aDate - bDate;
    });
  }, [invoices]);

  const totalBilled = invoices.reduce((sum, inv) => sum + inv.grandTotal, 0);
  const totalPaid = invoices.reduce((sum, inv) => sum + (inv.amountPaid || 0), 0);
  const totalDue = totalBilled - totalPaid;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex justify-center items-start pt-10 px-4 z-50 animate-fade-in overflow-y-auto pb-10 print:static print:bg-white print:p-0 print:m-0 print:block">
      <div className="bg-white w-full max-w-4xl p-8 rounded-2xl border border-slate-200 md:shadow-2xl space-y-6 print:border-none print:shadow-none print:p-0">
        <div className="flex justify-between items-center print:hidden border-b border-slate-100 pb-4">
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600" />
            Client Account Statement
          </h3>
          <div className="flex items-center gap-3">
            <button
              onClick={handlePrint}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 font-bold text-xs uppercase tracking-wider text-white rounded-lg transition-all duration-200 active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-full transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Area */}
        <div className="space-y-8 font-sans text-slate-900 print:text-black">
          {/* Header */}
          <div className="flex justify-between items-start border-b-2 border-slate-900 pb-6">
            <div>
              <h1 className="text-3xl font-black uppercase tracking-tighter">Statement of Account</h1>
              <p className="text-slate-500 mt-1">Generated on {new Date().toLocaleDateString()}</p>
            </div>
            <div className="text-right">
              <h2 className="font-bold text-lg">{customer.customerName}</h2>
              {customer.address && <p className="text-sm text-slate-600 whitespace-pre-wrap max-w-xs">{customer.address}</p>}
              {customer.gstin && <p className="text-sm text-slate-600 mt-1">GSTIN: {customer.gstin}</p>}
            </div>
          </div>

          {/* Account Summary */}
          <div className="grid grid-cols-3 gap-6 bg-slate-50 border border-slate-200 p-6 rounded-xl print:bg-white print:border-slate-300">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Invoiced</p>
              <p className="text-2xl font-mono font-bold mt-1">{formatCurrency(totalBilled)}</p>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Paid</p>
              <p className="text-2xl font-mono font-bold mt-1 text-emerald-600">{formatCurrency(totalPaid)}</p>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Outstanding Balance</p>
              <p className="text-2xl font-mono font-black mt-1 text-rose-600">{formatCurrency(totalDue)}</p>
            </div>
          </div>

          {/* Statement Table */}
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-4 border-b border-slate-200 pb-2">Transaction History</h3>
            {sortedInvoices.length === 0 ? (
              <p className="text-center text-slate-500 py-8">No invoices found for this client.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-100 print:bg-slate-200 print-exact border-b-2 border-slate-300 text-xs uppercase tracking-wider">
                    <th className="py-3 px-4 font-bold">Date</th>
                    <th className="py-3 px-4 font-bold">Invoice No</th>
                    <th className="py-3 px-4 font-bold">Status</th>
                    <th className="py-3 px-4 font-bold text-right">Invoiced</th>
                    <th className="py-3 px-4 font-bold text-right">Paid</th>
                    <th className="py-3 px-4 font-bold text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedInvoices.map(inv => {
                    const balance = inv.grandTotal - (inv.amountPaid || 0);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50 print:hover:bg-transparent">
                        <td className="py-3 px-4 text-slate-600">{inv.invoiceDate ? parseLocalDate(inv.invoiceDate).toLocaleDateString() : '-'}</td>
                        <td className="py-3 px-4 font-mono font-semibold">{inv.invoiceNo}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase print-exact border ${
                            balance <= 0 ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 
                            (inv.amountPaid || 0) > 0 ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-rose-100 text-rose-800 border-rose-200'
                          }`}>
                            {balance <= 0 ? 'Paid' : (inv.amountPaid || 0) > 0 ? 'Partial' : 'Unpaid'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-700">{formatCurrency(inv.grandTotal)}</td>
                        <td className="py-3 px-4 text-right font-mono text-emerald-600">{formatCurrency(inv.amountPaid || 0)}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-rose-600">{formatCurrency(balance)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
