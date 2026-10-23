import { formatCurrency } from '../utils/currency';
import React, { useState, useMemo, useEffect } from 'react';
import { Landmark, AlertCircle, Save, Download, Printer, Calendar } from 'lucide-react';
import { Invoice, InvoiceItem, User } from '../types';
import { SaaSStore } from '../utils/saasStore';

interface GstToGovtViewProps {
  invoices: Invoice[];
  orgId: string;
  currentUser: User;
}

interface GstMappingRow {
  rowId: string;
  sInv: Invoice;
  sItem: InvoiceItem;
  pInv: Invoice | null;
  pItem: InvoiceItem | null;
  
  // Editable fields initialized from invoices
  overrideQuantity: number;
  salesInclusive: boolean;
  purchaseGstRateOverride: number;
}

export const GstToGovtView: React.FC<GstToGovtViewProps> = ({ invoices, orgId, currentUser }) => {
  const [mappings, setMappings] = useState<Record<string, { qty: number; inclusive: boolean; pRate: number }>>({});

  // Load saved adjustments from local storage
  useEffect(() => {
    const saved = localStorage.getItem(`billora_gst_mappings_${orgId}`);
    if (saved) {
      try {
        setMappings(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse saved mappings");
      }
    }
  }, [orgId]);

  const salesInvoices = useMemo(() => invoices.filter(i => i.type === 'invoice' && i.status !== 'Cancelled'), [invoices]);
  const purchaseInvoices = useMemo(() => invoices.filter(i => i.type === 'purchase_order' && i.status !== 'Cancelled'), [invoices]);

  const rows = useMemo(() => {
    const computedRows: GstMappingRow[] = [];
    salesInvoices.forEach(sInv => {
      sInv.items.forEach((sItem, index) => {
        const rowId = `${sInv.id}_${index}`;
        let pFoundInv = null;
        let pFoundItem = null;
        
        for (const pInv of purchaseInvoices) {
          const matched = pInv.items.find(i => i.productName === sItem.productName);
          if (matched) {
            pFoundInv = pInv;
            pFoundItem = matched;
            break;
          }
        }
        
        const savedMap: { qty?: number; inclusive?: boolean; pRate?: number } = mappings[rowId] || {};
        computedRows.push({
          rowId,
          sInv,
          sItem,
          pInv: pFoundInv,
          pItem: pFoundItem,
          overrideQuantity: savedMap.qty !== undefined ? savedMap.qty : sItem.quantity,
          salesInclusive: savedMap.inclusive !== undefined ? savedMap.inclusive : true, // default inclusive matching standard sales invoices
          purchaseGstRateOverride: savedMap.pRate !== undefined ? savedMap.pRate : (pFoundItem ? pFoundItem.gstRate : 0),
        });
      });
    });
    return computedRows;
  }, [salesInvoices, purchaseInvoices, mappings]);

  const handleUpdateRow = (rowId: string, updates: Partial<{ qty: number; inclusive: boolean; pRate: number }>, rowData: any) => {
    setMappings(prev => {
      const current = prev[rowId] || { qty: rowData.overrideQuantity, inclusive: rowData.salesInclusive, pRate: rowData.purchaseGstRateOverride };
      const nextMap = {
        ...prev,
        [rowId]: { ...current, ...updates }
      };
      localStorage.setItem(`billora_gst_mappings_${orgId}`, JSON.stringify(nextMap));
      
      // Audit log entry
      if (updates.qty !== undefined || updates.pRate !== undefined || updates.inclusive !== undefined) {
         SaaSStore.addAuditLog(
           currentUser.name,
           orgId,
           orgId,
           `GST payable recalculated for ${rowData.sItem.productName}. Values adjusted (Qty: ${updates.qty ?? current.qty}, GST Rate: ${updates.pRate ?? current.pRate}).`
         );
      }
      
      return nextMap;
    });
  };

  const handleExportCSV = () => {
    let csv = "Purchase Invoice No,Sales Invoice No,Product Name,Quantity,Purchase Taxable Value,Purchase GST Rate,GST Already Paid / Input GST,Sales Value Inclusive of Tax,Sales Taxable Value,Output GST Collected,GST Need to Pay to Government,Status,Remarks\n";
    calculatedRows.forEach(r => {
      csv += `"${r.pInvNo}","${r.sInvNo}","${r.productName}",${r.qty},${r.pTaxableValue.toFixed(2)},${r.pGstRate},${r.inputGst.toFixed(2)},${r.sInclusiveVal.toFixed(2)},${r.sTaxableVal.toFixed(2)},${r.outputGst.toFixed(2)},${r.gstPayable.toFixed(2)},"${r.status}","${r.remarks}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GST_Report_${orgId}.csv`;
    a.click();
  };

  const handlePrint = () => {
    document.body.classList.add('print-gst-report');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('print-gst-report');
    }, 1000);
  };

  const calculatedRows = rows.map(r => {
    const qty = Math.max(0, r.overrideQuantity); // No negative qty
    const pRate = r.purchaseGstRateOverride;
    
    // Purchase Calcs
    // If we have a P-Item, we check its base rate. 
    const pUnitTaxable = r.pItem ? (r.pItem.rate) : 0;
    const pTaxableValue = pUnitTaxable * qty;
    const inputGst = (pTaxableValue * pRate) / 100;
    
    // Sales Calcs
    const sRate = r.sItem.gstRate;
    let sInclusiveVal = 0;
    let sTaxableVal = 0;
    let outputGst = 0;
    const totalSalesUnitVal = (r.sItem.total / (r.sItem.quantity || 1)); // average out the total saved in DB
    const totalSalesAmount = totalSalesUnitVal * qty;

    if (r.salesInclusive) {
      // Inclusive of GST
      sInclusiveVal = totalSalesAmount;
      sTaxableVal = (sInclusiveVal * 100) / (100 + sRate);
      outputGst = sInclusiveVal - sTaxableVal;
    } else {
      // Exclusive
      sTaxableVal = (r.sItem.rate * qty);
      outputGst = (sTaxableVal * sRate) / 100;
      sInclusiveVal = sTaxableVal + outputGst;
    }

    const gstPayable = outputGst - inputGst;
    
    let status = 'GST Payable';
    let statusColor = 'text-red-500 bg-red-50 border-red-200';
    if (gstPayable < 0) {
       status = 'Input GST Credit Available';
       statusColor = 'text-green-600 bg-green-50 border-green-200';
    } else if (Math.abs(gstPayable) < 0.01) {
       status = 'No GST Payable';
       statusColor = 'text-slate-500 bg-slate-50 border-slate-200';
    }

    let remarks = '';
    if (!r.pInv) remarks = 'No Purchase Matched';
    if (r.pItem && pRate === 0) remarks = 'Zero Rated PI';

    return {
      ...r,
      pInvNo: r.pInv ? r.pInv.invoiceNo : '-',
      sInvNo: r.sInv.invoiceNo,
      productName: r.sItem.productName,
      qty,
      pTaxableValue,
      pGstRate: pRate,
      inputGst,
      sInclusiveVal,
      sTaxableVal,
      outputGst,
      gstPayable,
      status,
      statusColor,
      remarks
    };
  });

  const dashboardTotals = useMemo(() => {
    let inputGst = 0;
    let outputGst = 0;
    let pTotal = 0;
    let sTotal = 0;

    purchaseInvoices.forEach(inv => {
      const gst = inv.cgstTotal + inv.sgstTotal + inv.igstTotal;
      inputGst += gst;
      pTotal += (inv.subtotal + gst);
    });

    salesInvoices.forEach(inv => {
      const gst = inv.cgstTotal + inv.sgstTotal + inv.igstTotal;
      outputGst += gst;
      sTotal += (inv.subtotal + gst);
    });

    const gstPayable = outputGst - inputGst;

    return { inputGst, outputGst, gstPayable, pTotal, sTotal };
  }, [purchaseInvoices, salesInvoices]);

  const finalPayable = Math.max(0, dashboardTotals.gstPayable);
  const finalCredit = dashboardTotals.gstPayable < 0 ? Math.abs(dashboardTotals.gstPayable) : 0;


  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between min-h-[40px]">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Landmark className="h-6 w-6 text-slate-700" />
            GST to Government Integration
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Calculate your GST payable to government securely mapping purchase and sales items.
          </p>
        </div>
        <div className="flex gap-2">
           <button onClick={handleExportCSV} className="flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-700 font-medium rounded-lg hover:bg-slate-200 transition">
             <Download className="w-4 h-4" /> Export CSV
           </button>
           <button onClick={handlePrint} className="flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-700 font-medium rounded-lg hover:bg-slate-200 transition">
             <Printer className="w-4 h-4" /> Print
           </button>
        </div>
      </div>

      {/* Dashboard Summary Cards */}
       <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
         <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-center">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Total Purchase GST Already Paid</div>
            <div className="text-2xl font-bold text-blue-600">{formatCurrency(dashboardTotals.inputGst)}</div>
         </div>
         <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-center">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Total Sales GST Collected</div>
            <div className="text-2xl font-bold text-slate-800">{formatCurrency(dashboardTotals.outputGst)}</div>
         </div>
         <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-center">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">GST Need to Pay to Government</div>
            <div className="text-2xl font-bold text-red-600">{formatCurrency(finalPayable)}</div>
         </div>
         <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-center">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Available Input GST Credit</div>
            <div className="text-2xl font-bold text-green-600">{formatCurrency(finalCredit)}</div>
         </div>
         <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-center">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Total Purchase Value</div>
            <div className="text-xl font-bold text-slate-700">{formatCurrency(dashboardTotals.pTotal)}</div>
         </div>
         <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-center">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Total Sales Value</div>
            <div className="text-xl font-bold text-slate-700">{formatCurrency(dashboardTotals.sTotal)}</div>
         </div>
      </div>

      {/* Main Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase tracking-wider text-[10px] font-bold text-slate-500">
              <tr>
                <th className="p-3 border-r border-slate-200">Purchase Inv No</th>
                <th className="p-3 border-r border-slate-200">Sales Inv No</th>
                <th className="p-3 border-r border-slate-200 w-48">Product Name</th>
                <th className="p-3 border-r border-slate-200 text-center">Quantity</th>
                <th className="p-3 border-r border-slate-200 text-right">Purchase Taxable Value</th>
                <th className="p-3 border-r border-slate-200 text-center">Purchase GST Rate</th>
                <th className="p-3 border-r border-slate-200 text-right bg-blue-50 text-blue-700">GST Already Paid / Input GST</th>
                <th className="p-3 border-r border-slate-200 text-center">Sales Inclusive?</th>
                <th className="p-3 border-r border-slate-200 text-right">Sales Value Inclusive of Tax</th>
                <th className="p-3 border-r border-slate-200 text-right">Sales Taxable Value</th>
                <th className="p-3 border-r border-slate-200 text-right bg-slate-100">Output GST Collected</th>
                <th className="p-3 border-r border-slate-200 text-right bg-red-50 text-red-700 font-bold">GST Need to Pay to Government</th>
                <th className="p-3 border-r border-slate-200">GST Status</th>
                <th className="p-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans text-slate-700">
              {calculatedRows.map((row) => (
                <tr key={row.rowId} className="hover:bg-slate-50/50">
                  <td className="p-3 border-r border-slate-100 font-mono text-[10.5px]">{row.pInvNo}</td>
                  <td className="p-3 border-r border-slate-100 font-mono text-[10.5px]">{row.sInvNo}</td>
                  <td className="p-3 border-r border-slate-100 font-medium">{row.productName}</td>
                  <td className="p-3 border-r border-slate-100 text-center">
                    <input 
                      type="number" 
                      min="0"
                      value={row.overrideQuantity}
                      onChange={(e) => handleUpdateRow(row.rowId, { qty: parseFloat(e.target.value) || 0 }, row)}
                      className="w-16 p-1 border border-slate-200 rounded text-center text-xs outline-none focus:border-teal-500"
                    />
                  </td>
                  <td className="p-3 border-r border-slate-100 text-right font-mono text-[10.5px]">{formatCurrency(row.pTaxableValue)}</td>
                  <td className="p-3 border-r border-slate-100 text-center">
                    <input 
                      type="number" 
                      min="0"
                      value={row.pGstRate}
                      onChange={(e) => handleUpdateRow(row.rowId, { pRate: parseFloat(e.target.value) || 0 }, row)}
                      className="w-14 p-1 border border-slate-200 rounded text-center text-xs outline-none focus:border-teal-500"
                    />%
                  </td>
                  <td className="p-3 border-r border-slate-100 text-right font-bold text-blue-600 font-mono text-[10.5px] bg-blue-50/30">
                    {formatCurrency(row.inputGst)}
                  </td>
                  <td className="p-3 border-r border-slate-100 text-center">
                    <input 
                      type="checkbox" 
                      checked={row.salesInclusive}
                      onChange={(e) => handleUpdateRow(row.rowId, { inclusive: e.target.checked }, row)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                  </td>
                  <td className="p-3 border-r border-slate-100 text-right font-mono text-[10.5px]">{formatCurrency(row.sInclusiveVal)}</td>
                  <td className="p-3 border-r border-slate-100 text-right font-mono text-[10.5px]">{formatCurrency(row.sTaxableVal)}</td>
                  <td className="p-3 border-r border-slate-100 text-right font-mono text-[10.5px] bg-slate-50">{formatCurrency(row.outputGst)}</td>
                  <td className="p-3 border-r border-slate-100 text-right font-bold font-mono text-[10.5px] bg-red-50/20 text-red-600 tracking-tight">
                    {formatCurrency(row.gstPayable)}
                  </td>
                  <td className="p-3 border-r border-slate-100">
                     <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${row.statusColor}`}>
                       {row.status}
                     </span>
                  </td>
                  <td className="p-3 text-slate-400 text-[10px]">{row.remarks}</td>
                </tr>
              ))}
              {calculatedRows.length === 0 && (
                <tr>
                  <td colSpan={14} className="p-8 text-center text-slate-400 italic">
                    No sales invoices found to map GST. Start by creating a sales invoice.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Summary section below table requested as "below existing audit logs" but user asked it inside GST tab */}
      <div className="mt-8 bg-slate-900 rounded-xl p-6 shadow-md border border-slate-800 text-slate-100 max-w-2xl">
         <h3 className="text-sm font-bold uppercase tracking-widest text-slate-400 mb-4 border-b border-slate-700 pb-2">GST Payable Summary</h3>
         <div className="space-y-3 font-mono text-sm">
            <div className="flex justify-between items-center py-1">
               <span className="text-slate-300">Total Purchase GST Already Paid</span>
               <span className="font-bold">{formatCurrency(dashboardTotals.inputGst)}</span>
            </div>
            <div className="flex justify-between items-center py-1">
               <span className="text-slate-300">Total Sales GST Collected</span>
               <span className="font-bold">{formatCurrency(dashboardTotals.outputGst)}</span>
            </div>
            <div className="flex justify-between items-center py-1 text-red-400 border-t border-slate-800 pt-2">
               <span>GST Need to Pay to Government</span>
               <span className="font-bold text-lg">{formatCurrency(finalPayable)}</span>
            </div>
            <div className="flex justify-between items-center py-1 text-green-400">
               <span>Available Input GST Credit</span>
               <span className="font-bold">{formatCurrency(finalCredit)}</span>
            </div>
         </div>
      </div>
    </div>
  );
};

