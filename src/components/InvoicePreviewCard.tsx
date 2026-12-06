import { InvoiceCopyActions } from './InvoiceCopyActions';
import { formatCurrency } from '../utils/currency';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Invoice, CompanySettings, PrintConfig } from '../types';
import { SaaSStore } from '../utils/saasStore';
import { convertAmountToWords, downloadInvoiceHTML, downloadInvoicePDF, safeFormatDate } from '../utils/helpers';
import { Check, Printer, Download, Edit, FileJson, FileText, FileDown, Sliders, X, Eye, EyeOff, Send, MessageCircle, QrCode, Mail } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { Logo } from './LogoSVG';
import { dsLogoBase64 } from './dsLogoBase64';

interface InvoicePreviewCardProps {
  invoice: Invoice;
  settings: CompanySettings;
  onClose?: () => void;
  onEdit?: () => void;
  showActions?: boolean;
}

export const InvoicePreviewCard: React.FC<InvoicePreviewCardProps> = ({
  invoice,
  settings,
  onClose,
  onEdit,
  showActions = true
}) => {
  const [isConfigOpen, setIsConfigOpen] = React.useState(false);
  const [isQRModalOpen, setIsQRModalOpen] = React.useState(false);
  const [isEmailModalOpen, setIsEmailModalOpen] = React.useState(false);
  const [emailTo, setEmailTo] = React.useState('');
  const [emailSubject, setEmailSubject] = React.useState('');
  const [emailBody, setEmailBody] = React.useState('');

  const currentOrgPlan = React.useMemo(() => {
    
    const org = null;
    return org?.plan || 'basic';
  }, [invoice]);

  const [printConfig, setPrintConfig] = React.useState<PrintConfig>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(`ds_print_config_${invoice.type || 'invoice'}`);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (e) {
          // Fallback to default
        }
      }
    }
    return {
      showBankDetails: true,
      showUpiQr: false,
      showNotes: true,
      showSignature: true,
      showFooter: true,
      showCoverTheme: true
    };
  });

  const updatePrintConfig = (updates: Partial<PrintConfig>) => {
    const updated = { ...printConfig, ...updates };
    setPrintConfig(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem(`ds_print_config_${invoice.type || 'invoice'}`, JSON.stringify(updated));
    }
  };

  // Construct real-time UPI link
  const paypn = encodeURIComponent(settings.accountName || settings.businessName || '');
  const paypa = settings.upiId || '';
  const payam = invoice.grandTotal.toFixed(2);
  const paytn = encodeURIComponent(`Invoice ${invoice.invoiceNo}`);
  const upiUrl = `upi://pay?pa=${paypa}&pn=${paypn}&am=${payam}&cu=INR&tn=${paytn}`;

  const handlePrint = () => {
    window.print();
  };

  const isReceipt = invoice.type === 'receipt';
  const isPurchaseOrder = invoice.type === 'purchase_order';
  const isProforma = invoice.type === 'proforma' || (invoice.invoiceNo && invoice.invoiceNo.toUpperCase().startsWith('PRO'));
  const isLocalKarnataka = invoice.placeOfSupply ? invoice.placeOfSupply.toLowerCase().includes('karnataka') : true;

  const handleDownloadPDF = () => {
    downloadInvoicePDF(invoice, settings, printConfig);
  };

  // Download high-fidelity offline webpage HTML Doc
  const handleDownloadHTMLClick = () => {
    if (currentOrgPlan === 'basic') {
      alert("🔒 High-Fidelity HTML Document Export requires an Invozio Business Plan. Please upgrade your active workspace inside corporate Settings to download standalone offline-fidelity HTML document archives.");
      return;
    }
    downloadInvoiceHTML(invoice, settings, printConfig);
  };
  // Download raw JSON structured file
  const handleDownloadJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(invoice, null, 2));
    const dlAnchorElem = document.createElement('a');
    dlAnchorElem.setAttribute("href", dataStr);
    dlAnchorElem.setAttribute("download", `Invoice_${invoice.invoiceNo}.json`);
    dlAnchorElem.click();
  };

  const handleSendEmail = () => {
    const clientName = invoice.customerDetails?.customerName || 'Client';
    const email = invoice.customerDetails?.email || '';
    const typeLabel = isProforma ? 'Estimate / Pro-forma Invoice' : isPurchaseOrder ? 'Purchase Invoice' : isReceipt ? 'Receipt' : 'Invoice';
    const subject = `${typeLabel} from ${settings.businessName}: ${invoice.invoiceNo}`;
    const poLine = invoice.poNumber ? `Purchase Order No: ${invoice.poNumber}\n` : '';
    const body = 
      `Dear ${clientName},\n\n` +
      `Please find the details for ${typeLabel} ${invoice.invoiceNo}.\n\n` +
      `Total Amount: INR ${formatCurrency(invoice.grandTotal).replace('₹', '').trim()}\n` +
      `Date: ${safeFormatDate(invoice.invoiceDate)}\n` +
      poLine + `\n` +
      `If you have any questions, please feel free to reach out.\n\n` +
      `Best regards,\n${settings.businessName}`;

    setEmailTo(email);
    setEmailSubject(subject);
    setEmailBody(body);
    setIsEmailModalOpen(true);
  };

  const handleEmailInvoiceDirect = () => {
    const clientName = invoice.customerDetails?.customerName || 'Client';
    const email = invoice.customerDetails?.email || '';
    const typeLabel = isProforma ? 'Estimate / Pro-forma Invoice' : isPurchaseOrder ? 'Purchase Invoice' : isReceipt ? 'Receipt' : 'Invoice';
    const subject = `${typeLabel} from ${settings.businessName || 'Us'}: ${invoice.invoiceNo}`;
    const poLine = invoice.poNumber ? `Purchase Order No: ${invoice.poNumber}\n` : '';
    const body = 
      `Dear ${clientName},\n\n` +
      `Please find the details for ${typeLabel} ${invoice.invoiceNo}.\n\n` +
      `Total Amount: INR ${formatCurrency(invoice.grandTotal).replace('₹', '').trim()}\n` +
      `Date: ${safeFormatDate(invoice.invoiceDate)}\n` +
      poLine + `\n` +
      `If you have any questions, please feel free to reach out.\n\n` +
      `Best regards,\n${settings.businessName || 'Us'}`;

    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const handleShareWhatsApp = () => {
    const clientName = invoice.customerDetails?.customerName || 'Client';
    const typeLabel = isProforma ? 'Pro-forma Invoice' : isPurchaseOrder ? 'Purchase Invoice' : isReceipt ? 'Receipt' : 'Invoice';
    const appUrl = window.location.origin;
    const text = `Hi ${clientName},\n\nHere is your ${typeLabel} (${invoice.invoiceNo}) from ${settings.businessName} for INR ${formatCurrency(invoice.grandTotal).replace('₹', '').trim()}.\n\nYou can review your document details here: ${appUrl}\n\nThank you!`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  let displayStatus: string = invoice.status || 'Pending';
  if ((displayStatus === 'Pending' || displayStatus === 'Partially Paid') && invoice.dueDate) {
    const dueDateObj = new Date(invoice.dueDate);
    dueDateObj.setHours(0,0,0,0);
    const today = new Date();
    today.setHours(0,0,0,0);
    if (dueDateObj < today) {
      displayStatus = 'Overdue';
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Paid': return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'Partially Paid': return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'Overdue': return 'bg-red-100 text-red-800 border-red-200';
      case 'Cancelled': return 'bg-slate-100 text-slate-800 border-slate-200';
      case 'Pending':
      default:
        return 'bg-amber-100 text-amber-800 border-amber-200';
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 p-4 rounded-xl shadow-inner overflow-y-auto print:p-0 print:bg-transparent print:h-auto print:shadow-none print:overflow-visible">
      {/* Action controls header */}
      {showActions && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4 bg-white p-3.5 rounded-lg border border-slate-200">
          <div>
            <h3 className="text-sm font-bold text-slate-800 uppercase flex items-center gap-1.5 font-sans">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FACC15] inline-block"></span>
              Print &amp; Download Desk
            </h3>
            <p className="text-xs text-slate-500">Save offline formatted HTML files, system JSON logs or print PDF drafts</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onEdit && (
              <button
                onClick={onEdit}
                className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-amber-600 border border-amber-200 hover:bg-amber-50 transition active:scale-95 rounded-lg cursor-pointer"
                title="Revise Invoice details in edit workspace"
              >
                <Edit className="w-3.5 h-3.5" />
                Edit Details
              </button>
            )}

            {invoice.attachmentUrl && (
              <a 
                href={invoice.attachmentUrl} 
                target="_blank" rel="noreferrer"
                download={`Original_${invoice.invoiceNo}`}
                className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-blue-600 border border-blue-200 hover:bg-blue-50 transition active:scale-95 rounded-lg cursor-pointer"
                title="View original scanned file"
              >
                <FileDown className="w-3.5 h-3.5" />
                Original
              </a>
            )}

            {/* Direct PDF System print handler */}
            {(!invoice.type || invoice.type === "invoice") ? <InvoiceCopyActions invoice={invoice} settings={settings} config={printConfig} /> : (<button
              onClick={handleDownloadPDF}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-rose-600 border border-rose-200 hover:bg-rose-50 hover:text-rose-700 transition active:scale-95 rounded-lg cursor-pointer font-sans"
              title="Download standard PDF securely"
            >
              <FileDown className="w-3.5 h-3.5" />
              Download PDF
            </button>)}

            <button
              onClick={handleSendEmail}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-emerald-600 border border-emerald-200 hover:bg-emerald-50 transition active:scale-95 rounded-lg cursor-pointer"
              title="Email document to client"
            >
              <Send className="w-3.5 h-3.5" />
              Email Client
            </button>

            <button
              onClick={handleEmailInvoiceDirect}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#0F172A] border border-slate-300 hover:bg-slate-50 transition active:scale-95 rounded-lg cursor-pointer font-sans"
              title="Instantly launch native email client with pre-filled details"
            >
              <Mail className="w-3.5 h-3.5 text-indigo-600" />
              Email Invoice
            </button>

            <button
              onClick={handleShareWhatsApp}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-green-600 border border-green-200 hover:bg-green-50 transition active:scale-95 rounded-lg cursor-pointer"
              title="Share via WhatsApp"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Share via WhatsApp
            </button>

            {/* Layout Visibility Configuration Controls */}
            <button
              onClick={() => setIsConfigOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-indigo-600 border border-indigo-200 hover:bg-indigo-50 transition active:scale-95 rounded-lg cursor-pointer"
              title="Configure visible blocks, signatures, notes and inksaver mode"
            >
              <Sliders className="w-3.5 h-3.5" />
              Configure Layout
            </button>

            {/* UPI QR Code Generator */}
            {!isPurchaseOrder && (
              <button
                onClick={() => setIsQRModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-purple-600 border border-purple-200 hover:bg-purple-50 transition active:scale-95 rounded-lg cursor-pointer"
                title="Generate UPI QR Code for Payments"
              >
                <QrCode className="w-3.5 h-3.5" />
                Generate UPI QR
              </button>
            )}

            {/* Prompted PDF system print handler */}
            {invoice.type && invoice.type !== "invoice" && (<button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-blue-600 border border-blue-200 hover:bg-blue-50 transition active:scale-95 rounded-lg cursor-pointer font-sans"
              title="Generate a clean, branded PDF version using the system print dialog"
            >
              <Printer className="w-3.5 h-3.5" />
              Generate Branded PDF
            </button>)}

            <button
              onClick={handleDownloadHTMLClick}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-emerald-600 border border-emerald-200 hover:bg-emerald-50 transition active:scale-95 rounded-lg cursor-pointer"
              title="Download beautifully styled offline HTML file"
            >
              <Download className="w-3.5 h-3.5" />
              Download HTML
            </button>

            <button
              onClick={handleDownloadJSON}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 border border-slate-200 hover:bg-slate-50 transition active:scale-95 rounded-lg cursor-pointer animate-none"
              title="Download structured JSON dataset for files backups"
            >
              <FileJson className="w-3.5 h-3.5 text-slate-400" />
              JSON Data
            </button>
            
            {onClose && (
              <button
                onClick={onClose}
                className="px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-white bg-slate-900 hover:bg-slate-800 transition rounded-lg cursor-pointer border border-slate-800 font-sans"
              >
                Close Preview
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main A4 Document Workspace */}
      <div id="invoice-capture-area" className={`w-full flex-1 border border-slate-300 md:shadow-xl mx-auto print-container rounded-sm overflow-hidden relative flex flex-col template-${settings.invoiceTemplate || 'professional'} ${!printConfig.showCoverTheme ? 'print-plain-white' : ''}`} style={{ 
        maxWidth: '820px', 
        minHeight: '1120px',
        backgroundColor: printConfig.showCoverTheme ? '#e6eff9' : '#ffffff',
        backgroundImage: printConfig.showCoverTheme ? 'linear-gradient(135deg, #e4eff8 0%, #f6e8de 100%), linear-gradient(rgba(0,0,0,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,0.02) 1px, transparent 1px)' : 'none',
        backgroundSize: 'cover, 30px 30px, 30px 30px',
        backgroundRepeat: 'no-repeat, repeat, repeat'
      }}>
        
        {/* White Header Banner */}
        <div className="p-8 relative border-b border-slate-200/50 flex min-h-[140px] justify-between items-start flex-shrink-0" style={{ background: 'transparent' }}>
          <div className="w-1/3 flex flex-col items-start justify-start text-left">
            {/* Empty left side reserved for future info/address based on user "complete left side" request */}
          </div>
          
          <div className="w-1/3 flex flex-col items-center justify-start text-center">
            <Logo className="h-14 max-w-[200px] object-contain" variant="customize" logoUrl={settings.logoUrl} />
            <div className="font-extrabold text-[17px] text-slate-900 uppercase tracking-wide mt-2 whitespace-nowrap">{settings.businessName}</div>
            {settings.tagline && (
              <div className="text-[12px] italic text-[#F97316] font-bold whitespace-nowrap">{settings.tagline}</div>
            )}
          </div>

          <div className="w-1/3 text-right pt-2 flex flex-col justify-start items-end">
            <h2 className="text-[26px] font-light tracking-[0.1em] text-slate-800 uppercase m-0">{isProforma ? 'PRO-FORMA INVOICE' : isPurchaseOrder ? 'PURCHASE INVOICE' : isReceipt ? 'RECEIPT' : 'TAX INVOICE'}</h2>
          </div>
        </div>

        <div className="p-8 pt-6 text-slate-800 font-sans leading-relaxed text-[12px] bg-transparent flex flex-col flex-1 justify-between">
          
          <div className="grid grid-cols-3 gap-5 mb-8 pb-5 border-b border-slate-200">
            <div>
              <h4 className="text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-2">{isPurchaseOrder ? 'BUYER' : 'BILLED BY'}</h4>
              <p className="font-bold text-slate-900 text-[13px]">{settings.businessName}</p>
              <p className="text-slate-600 leading-relaxed text-[11px] whitespace-pre-wrap mt-1">{settings.address}</p>
              <div className="mt-2 space-y-0.5 font-mono text-[10.5px] text-slate-600">
                {!isReceipt && <div>GSTIN: {settings.gstin}</div>}
                <div>PAN: {settings.pan}</div>
                {settings.contactPerson && <div>Name: {settings.contactPerson}</div>}
                <div>Email: {settings.email}</div>
                <div>Phone: {settings.phone}</div>
              </div>
            </div>

            <div>
              <h4 className="text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-2">{isPurchaseOrder ? 'VENDOR' : 'BILLED TO'}</h4>
              <p className="font-bold text-slate-900 text-[13px]">{invoice.customerDetails.customerName}</p>
              <p className="text-slate-600 leading-relaxed text-[11px] whitespace-pre-wrap mt-1">{invoice.customerDetails.address}</p>
              <div className="mt-2 space-y-0.5 font-mono text-[10.5px] text-slate-600">
                {!isReceipt && <div>GSTIN: {invoice.customerDetails.gstin || 'Unregistered'}</div>}
                <div>PAN: {invoice.customerDetails.pan || 'N/A'}</div>
                {invoice.customerDetails.contactPerson && <div>Name: {invoice.customerDetails.contactPerson}</div>}
                <div>Email: {invoice.customerDetails.email}</div>
                <div>Phone: {invoice.customerDetails.phone}</div>
              </div>
            </div>

            <div>
              <h4 className="text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-2">INVOICE DETAILS</h4>
              <div className="space-y-1.5 text-[11.5px] text-slate-600">
                <div className="flex justify-between"><span>{isReceipt ? "Receipt No" : "Invoice No"}</span><span className="font-mono font-bold text-slate-900">{invoice.invoiceNo}</span></div>
                <div className="flex justify-between"><span>Date</span><span>{safeFormatDate(invoice.invoiceDate)}</span></div>
                {!isReceipt && <div className="flex justify-between"><span>Due Date</span><span>{safeFormatDate(invoice.dueDate)}</span></div>}
                {invoice.poNumber && <div className="flex justify-between"><span>Purchase Order No</span><span className="font-mono font-bold text-slate-900">{invoice.poNumber}</span></div>}
                <div className="flex justify-between"><span>Country of Supply</span><span>{invoice.countryOfSupply || 'India'}</span></div>
                <div className="flex justify-between"><span>Place of Supply</span><span>{invoice.placeOfSupply || 'Karnataka (29)'}</span></div>
              </div>
            </div>
          </div>

          <div className="mb-8 border border-slate-200 bg-white rounded">
            <table className="w-full text-left text-[11px] border-collapse bg-transparent [&_th]:border [&_th]:border-slate-200 [&_td]:border [&_td]:border-slate-200">
              <thead>
                <tr className="bg-slate-100/50 text-slate-700 text-[9.5px] font-semibold border-b border-t border-slate-200">
                  <th className="py-2 px-1 text-center w-4"></th>
                  <th className="py-2 px-1 text-center">Item</th>
                  {!isReceipt && <th className="py-2 px-1 text-center whitespace-nowrap">HSN/SAC</th>}
                  {!isReceipt && <th className="py-2 px-1 text-center whitespace-nowrap">GST</th>}
                  <th className="py-2 px-1 text-center whitespace-nowrap">Qty</th>
                  <th className="py-2 px-1 text-center whitespace-nowrap">Rate</th>
                  {!isReceipt && <th className="py-2 px-1 text-center whitespace-nowrap">Amount</th>}
                  {!isReceipt && (
                    isLocalKarnataka ? (
                      <>
                        <th className="py-2 px-1 text-center whitespace-nowrap">CGST</th>
                        <th className="py-2 px-1 text-center whitespace-nowrap">SGST</th>
                      </>
                    ) : (
                      <th className="py-2 px-1 text-center whitespace-nowrap">IGST</th>
                    )
                  )}
                  <th className="py-2 px-1 text-center whitespace-nowrap">Total</th>
                </tr>
              </thead>
              <tbody className="text-slate-700 font-medium bg-transparent">
                {invoice.items.map((item, idx) => (
                  <tr key={item.id} className="border-b border-slate-200 text-[9.5px]">
                    <td className="py-2 px-1 text-center font-mono">{idx + 1}.</td>
                    <td className="py-2 px-1 font-semibold text-slate-900 text-center">
                      <div className="w-full mx-auto" style={{ wordBreak: 'break-word', maxWidth: '280px' }}>
                        {item.productName}
                      </div>
                    </td>
                    {!isReceipt && <td className="py-2 px-1 text-center font-mono">{item.hsnSac}</td>}
                    {!isReceipt && <td className="py-2 px-1 text-center font-mono">{item.gstRate}%</td>}
                    <td className="py-2 px-1 text-center font-mono font-bold text-slate-800">{item.quantity}</td>
                    <td className="py-2 px-1 text-center font-mono">₹{item.rate.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                    {!isReceipt && <td className="py-2 px-1 text-center font-mono">₹{item.amount.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>}
                    {!isReceipt && (
                      isLocalKarnataka ? (
                        <>
                          <td className="py-2 px-1 text-center font-mono">₹{item.cgst.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                          <td className="py-2 px-1 text-center font-mono">₹{item.sgst.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                        </>
                      ) : (
                        <td className="py-2 px-1 text-center font-mono">₹{item.igst.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                      )
                    )}
                    <td className="py-2 px-1 text-center font-mono font-bold text-slate-900">₹{item.total.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                  </tr>
                ))}
                
                <tr className="font-bold bg-slate-100/50 text-[9.5px]">
                  <td colSpan={2} className="py-2 px-1 text-center">Total Summary</td>
                  {!isReceipt && <td className="py-2 px-1"></td>}
                  {!isReceipt && <td className="py-2 px-1"></td>}
                  <td className="py-2 px-1 text-center font-mono text-slate-900">{invoice.items.reduce((sum, item) => sum + item.quantity, 0)}</td>
                  <td className="py-2 px-1"></td>
                  {!isReceipt && <td className="py-2 px-1 text-center font-mono font-bold text-slate-900">₹{invoice.subtotal.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>}
                  {!isReceipt && (
                    isLocalKarnataka ? (
                      <>
                        <td className="py-2 px-1 text-center font-mono text-slate-900">{formatCurrency(invoice.cgstTotal)}</td>
                        <td className="py-2 px-1 text-center font-mono text-slate-900">{formatCurrency(invoice.sgstTotal)}</td>
                      </>
                    ) : (
                      <td className="py-2 px-1 text-center font-mono text-slate-900">{formatCurrency(invoice.igstTotal)}</td>
                    )
                  )}
                  <td className="py-2 px-1 text-center font-mono text-slate-900 font-bold">
                    ₹{isReceipt ? invoice.subtotal.toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : (invoice.subtotal + invoice.cgstTotal + invoice.sgstTotal + invoice.igstTotal).toLocaleString('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className={`grid ${!isPurchaseOrder ? (printConfig.showBankDetails /* || printConfig.showUpiQr */ ? 'grid-cols-3' : 'grid-cols-1') : 'grid-cols-1'} gap-5 pt-3 mb-8`}>
            {!isPurchaseOrder && (
              <>
                {printConfig.showBankDetails ? (
                  <div>
                    <h4 className="text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-3">BANK DETAILS FOR NEFT/RTGS</h4>
                    <div className="space-y-1.5 text-[11px] text-slate-600">
                      <div className="flex"><span className="w-24">Account Name</span><span className="font-semibold text-slate-900">{settings.accountName}</span></div>
                      <div className="flex"><span className="w-24">Account No</span><span className="font-mono font-semibold text-slate-900">{settings.accountNumber}</span></div>
                      <div className="flex"><span className="w-24">IFSC Code</span><span className="font-mono font-semibold text-slate-900">{settings.ifsc}</span></div>
                      <div className="flex"><span className="w-24">Account Type</span><span className="font-semibold text-slate-900">{settings.accountType}</span></div>
                      <div className="flex"><span className="w-24">Bank Name</span><span className="font-semibold text-slate-900">{settings.bankName}</span></div>
                    </div>
                  </div>
                ) : (
                  <div className="print:hidden"></div>
                )}

                {false && printConfig.showUpiQr ? (
                  currentOrgPlan === 'basic' ? (
                    <div className="flex flex-col items-center px-4 text-center select-none print:hidden border border-dashed border-slate-200 p-2.5 rounded bg-slate-50 shadow-xs max-w-[120px]">
                      <span className="text-[9px] text-amber-650 uppercase font-black mb-1 flex items-center gap-0.5 justify-center leading-none">
                        🔒 LOCKED
                      </span>
                      <span className="text-[8px] font-bold text-slate-500 leading-tight">UPI scanner is locked on Starter</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center px-4">
                      <span className="text-[9px] text-slate-900 uppercase font-bold mb-2">UPI PAYMENT CODE SCAN</span>
                      <div className="border border-slate-300 p-1 bg-white rounded flex-shrink-0">
                        <QRCodeCanvas value={upiUrl} size={100} level="M" includeMargin={true} />
                      </div>
                      <span className="text-[10px] font-mono font-bold text-slate-900 mt-1.5">VPA: {settings.upiId}</span>
                    </div>
                  )
                ) : (
                  <div className="print:hidden"></div>
                )}
              </>
            )}

            <div className="flex flex-col justify-end w-full pl-0">
              <table className="w-full text-right text-[12px] border-collapse">
                <tbody>
                  <tr className="border-b border-slate-100">
                    <td className="py-2 text-slate-600 font-medium">Pretax Subtotal:</td>
                    <td className="py-2 font-mono text-slate-900 font-bold">{formatCurrency(invoice.subtotal)}</td>
                  </tr>
                  
                  {!isReceipt && (
                    isLocalKarnataka ? (
                      <>
                        <tr className="border-b border-slate-100">
                          <td className="py-2 text-slate-600 font-medium">CGST Collected:</td>
                          <td className="py-2 font-mono text-slate-900 font-bold">{formatCurrency(invoice.cgstTotal)}</td>
                        </tr>
                        <tr className="border-b border-slate-100">
                          <td className="py-2 text-slate-600 font-medium">SGST Collected:</td>
                          <td className="py-2 font-mono text-slate-900 font-bold">{formatCurrency(invoice.sgstTotal)}</td>
                        </tr>
                      </>
                    ) : (
                      <tr className="border-b border-slate-100">
                        <td className="py-2 text-slate-600 font-medium">IGST Collected:</td>
                        <td className="py-2 font-mono text-slate-900 font-bold">{formatCurrency(invoice.igstTotal)}</td>
                      </tr>
                    )
                  )}

                  <tr className="border-b border-slate-100">
                    <td className="py-2 text-slate-600 font-medium">Fraction Rounded:</td>
                    <td className="py-2 font-mono text-slate-900 font-bold">{formatCurrency(invoice.roundOff)}</td>
                  </tr>

                  <tr>
                    <td colSpan={2} className="pt-5 mt-2">
                       <div className="flex justify-between items-center font-bold text-slate-900 bg-slate-100 border border-slate-200 px-3 py-2.5 rounded shadow-sm w-full">
                         <span className="text-[13.5px] uppercase tracking-wider">Total (INR)</span>
                         <span className="font-mono text-[16px]">₹{invoice.grandTotal.toLocaleString('en-IN', {minimumFractionDigits: 2})}</span>
                       </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-between items-end mt-8 pt-5 text-slate-800">
            <div className="flex-1 max-w-[65%]">
              <div className="text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-2">AMOUNT IN WORDS (INR)</div>
              <p className="font-bold italic text-[12px] leading-relaxed mb-4">
                {convertAmountToWords(invoice.grandTotal)}
              </p>
              
              {printConfig.showNotes && invoice.notes && (() => {
                const sanitizedNotes = invoice.notes
                  .replace(/Thank you for choosing Designing Space\. We truly appreciate your order and look forward to serving you again\.?/gi, '')
                  .replace(/Thank you for choosing Designing Space\.?/gi, '')
                  .replace(/We truly appreciate your order and look forward to serving you again\.?/gi, '')
                  .trim();
                return sanitizedNotes ? (
                  <div className="mt-4 border-t border-dashed border-slate-300 pt-3">
                    <div className="text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-1">NOTES / REMARKS</div>
                    <p className="text-[11px] text-slate-600 whitespace-pre-wrap">{sanitizedNotes}</p>
                  </div>
                ) : null;
              })()}
            </div>

            {!isPurchaseOrder && printConfig.showSignature ? (
              <div className="flex flex-col items-center w-[200px] border-t border-slate-300 pt-3">
                <div className="text-[10px] font-bold text-slate-500 tracking-wider uppercase mb-1 text-center w-full">For {settings.businessName}</div>
                
                <div className="h-12 flex items-center justify-center mb-1 w-full relative">
                  {settings.signatureUrl ? (
                    <img src={settings.signatureUrl} alt="Signature Autograph" className="h-10 object-contain max-w-[150px]" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="h-8 w-full" />
                  )}
                </div>
                
                <div className="text-[10px] text-slate-900 tracking-wider uppercase font-bold text-center w-full">AUTHORISED SIGNATORY</div>
              </div>
            ) : !isPurchaseOrder ? (
              <div className="w-[200px] print:hidden"></div>
            ) : null}
          </div>

          {printConfig.showFooter && (
            <div className="text-center mt-8 pt-4 border-t border-slate-200">
              <p className="text-[11px] text-slate-600 italic font-medium">Thank you for choosing {settings.businessName || 'DESIGNING SPACE'}. We appreciate your trust and look forward to serving you again.</p>
            </div>
          )}

        </div>
      </div>

      {/* Persistent Bottom Close CTA (no-print) */}
      {showActions && onClose && (
        <div className="flex justify-center items-center py-6 mt-2 no-print">
          <button
            onClick={onClose}
            className="flex items-center gap-2 px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition shadow-lg hover:shadow-xl active:scale-95 border border-slate-700 cursor-pointer"
            title="Return to the ledger dashboard list"
          >
            <Check className="w-4 h-4 text-emerald-400" />
            Done &amp; Close Preview
          </button>
        </div>
      )}

      {/* Email Preview Modal */}
      {isEmailModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4 animate-fade-in no-print">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 flex flex-col gap-4">
            <div className="flex justify-between items-center bg-slate-50 border-b border-slate-100 p-4 -mt-6 -mx-6 mb-2 rounded-t-xl">
              <h3 className="font-bold text-slate-800 flex items-center gap-2"><Send className="w-4 h-4 text-emerald-600" /> Send Email</h3>
              <button onClick={() => setIsEmailModalOpen(false)} className="text-slate-400 hover:text-slate-700 bg-white p-1 rounded hover:shadow-sm transition"><X className="w-5 h-5" /></button>
            </div>
            
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">To Address</label>
                <input
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  placeholder="client@example.com"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Subject</label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Message Body</label>
                <textarea
                  rows={8}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500 font-sans"
                />
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-100 p-3 rounded text-xs text-emerald-800 mb-2">
              <span className="font-semibold block mb-1">Note:</span>
              Please download the PDF first, and manually attach it in your email client after it opens.
            </div>
            
            <div className="flex justify-end gap-3 mt-4">
              <button
                onClick={() => downloadInvoicePDF(invoice, settings)}
                className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-sm font-semibold hover:bg-slate-50 transition cursor-pointer flex items-center gap-2"
              >
                <Download className="w-4 h-4" /> Download PDF First
              </button>
              <button 
                onClick={() => setIsEmailModalOpen(false)}
                className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-sm font-semibold hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  window.location.href = `mailto:${emailTo}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
                  setIsEmailModalOpen(false);
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold transition shadow-sm flex items-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" /> Open Email Client
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generate UPI QR Modal */}
      {isQRModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4 animate-fade-in no-print">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 flex flex-col gap-4 items-center">
            <div className="flex justify-between items-center w-full border-b border-slate-100 pb-3 mb-2">
              <h3 className="font-bold text-slate-800 flex items-center gap-2"><QrCode className="w-5 h-5 text-purple-600" /> UPI Payment QR</h3>
              <button onClick={() => setIsQRModalOpen(false)} className="text-slate-400 hover:text-slate-700 bg-white p-1 rounded hover:shadow-sm transition"><X className="w-5 h-5" /></button>
            </div>
            
            <p className="text-xs text-slate-500 text-center mb-2">
              Scan this QR code with any UPI app (GPay, PhonePe, Paytm, etc.) to securely pay this invoice.
            </p>

            <div className="border-4 border-slate-100 p-3 bg-white rounded-xl mb-2 flex-shrink-0">
              <QRCodeCanvas id="upi-qr-code" value={upiUrl} size={180} level="M" includeMargin={true} />
            </div>
            
            <div className="w-full bg-slate-50 p-3 rounded-lg border border-slate-100 flex flex-col items-center justify-center mb-4">
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 mb-0.5">Amount</span>
              <span className="text-xl font-bold text-slate-800 font-mono mb-2">{formatCurrency(invoice.grandTotal)}</span>
              
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 mb-0.5">UPI ID (VPA)</span>
              <span className="text-xs font-semibold text-slate-700 font-mono break-all text-center">{settings.upiId || 'Not configured'}</span>
            </div>

            <div className="flex w-full gap-3">
              <button
                onClick={() => {
                  const canvas = document.getElementById('upi-qr-code') as HTMLCanvasElement;
                  if (canvas) {
                    const url = canvas.toDataURL('image/png');
                    const link = document.createElement('a');
                    link.download = `UPI_QR_${invoice.invoiceNo}.png`;
                    link.href = url;
                    link.click();
                  }
                }}
                className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-semibold transition shadow-sm flex justify-center items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Save as PNG
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Configuration Print Dialog Modal */}
      {isConfigOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in unique-modal-container">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-100 overflow-hidden transform transition-all scale-100">
            {/* Header bar */}
            <div className="px-5 py-4 bg-slate-50 flex items-center justify-between border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                  <Sliders className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-xs tracking-wider uppercase">Layout Configuration</h3>
                  <p className="text-[10px] text-slate-500 font-medium">Toggle blocks before saving or printing</p>
                </div>
              </div>
              <button 
                onClick={() => setIsConfigOpen(false)}
                className="p-1 px-2 text-xs border border-slate-200 hover:border-slate-300 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer transition active:scale-95"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* List of section togglers */}
            <div className="p-5 space-y-4">
              
              {/* Cover Theme style toggle */}
              <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-100">
                <div className="flex-1 pr-3">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    Background Color Pattern
                  </div>
                  <p className="text-[10px] text-slate-500 leading-relaxed">Toggle between patterned gradient background or white ink-saver format</p>
                </div>
                <button
                  type="button"
                  onClick={() => updatePrintConfig({ showCoverTheme: !printConfig.showCoverTheme })}
                  className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${printConfig.showCoverTheme ? 'bg-indigo-600' : 'bg-slate-200'}`}
                >
                  <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${printConfig.showCoverTheme ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {/* Bank details toggle */}
              {!isPurchaseOrder && (
                <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-100">
                  <div className="flex-1 pr-3">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      Bank Transfer Details
                    </div>
                    <p className="text-[10px] text-slate-500 leading-relaxed">NEFT/RTGS beneficiary bank, account numbers and codes</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updatePrintConfig({ showBankDetails: !printConfig.showBankDetails })}
                    className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${printConfig.showBankDetails ? 'bg-indigo-600' : 'bg-slate-200'}`}
                  >
                    <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${printConfig.showBankDetails ? 'translate-x-5' : 'translate-x-0'}`} />
                  </button>
                </div>
              )}

              {/* UPI QR scan code toggle - disabled for now */}
              {false && !isPurchaseOrder && (
                <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-100">
                  <div className="flex-1 pr-3">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      UPI Scan Code QR
                    </div>
                    <p className="text-[10px] text-slate-500 leading-relaxed">Embed live-generated payment QR code to fast check-out scanner</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updatePrintConfig({ showUpiQr: !printConfig.showUpiQr })}
                    className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${printConfig.showUpiQr ? 'bg-indigo-600' : 'bg-slate-200'}`}
                  >
                    <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${printConfig.showUpiQr ? 'translate-x-5' : 'translate-x-0'}`} />
                  </button>
                </div>
              )}

              {/* Notes / Remarks toggle */}
              <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-100">
                <div className="flex-1 pr-3">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    Notes / Remarks / Terms
                  </div>
                  <p className="text-[10px] text-slate-500 leading-relaxed">Specific invoice guidelines, comments, or term and conditions notes</p>
                </div>
                <button
                  type="button"
                  onClick={() => updatePrintConfig({ showNotes: !printConfig.showNotes })}
                  className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${printConfig.showNotes ? 'bg-indigo-600' : 'bg-slate-200'}`}
                >
                  <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${printConfig.showNotes ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {/* Authorised signatory toggle */}
              {!isPurchaseOrder && (
                <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-100">
                  <div className="flex-1 pr-3">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      Signing Autograph Block
                    </div>
                    <p className="text-[10px] text-slate-500 leading-relaxed">Formal signatory autograph signature graphic or fallback text placeholder</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updatePrintConfig({ showSignature: !printConfig.showSignature })}
                    className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${printConfig.showSignature ? 'bg-indigo-600' : 'bg-slate-200'}`}
                  >
                    <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${printConfig.showSignature ? 'translate-x-5' : 'translate-x-0'}`} />
                  </button>
                </div>
              )}

              {/* Footer text notice toggle */}
              <div className="flex items-center justify-between">
                <div className="flex-1 pr-3">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    Thank You Footer Label
                  </div>
                  <p className="text-[10px] text-slate-500 leading-relaxed">Appreciative slogan text note displayed centered at the base of the document</p>
                </div>
                <button
                  type="button"
                  onClick={() => updatePrintConfig({ showFooter: !printConfig.showFooter })}
                  className={`relative inline-flex h-5 w-10 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${printConfig.showFooter ? 'bg-indigo-600' : 'bg-slate-200'}`}
                >
                  <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${printConfig.showFooter ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

            </div>

            {/* Footer buttons */}
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                onClick={() => setIsConfigOpen(false)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs uppercase tracking-wide cursor-pointer transition active:scale-95"
              >
                Apply Layout Configuration
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};


