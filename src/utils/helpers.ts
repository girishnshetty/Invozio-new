import { printDimensions } from './compactInvoice';
import { renderInvoiceDocument } from './invoiceDocument';
import { formatCurrency } from '../utils/currency';

export const parseLocalDate = (dateStr: string) => {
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

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Customer, Product, Invoice, CompanySettings, InvoiceItem, PrintConfig } from '../types';
import { invozioLogoBase64 } from '../components/invozioLogoBase64';


// Safe Date Formatter to avoid RangeError
export function safeFormatDate(dateStr: string | undefined): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return dateStr;
  return date.toISOString().split('T')[0];
}

// Convert numbers to Indian Rupees in words format
export function numberToIndianWords(num: number): string {
  const a = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function numToWordsLessThanThousand(n: number): string {
    if (n === 0) return '';
    let tempStr = '';
    if (n >= 100) {
      tempStr += a[Math.floor(n / 100)] + ' Hundred ';
      n %= 100;
    }
    if (n > 0) {
      if (n < 20) {
        tempStr += a[n];
      } else {
        tempStr += b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
      }
    }
    return tempStr.trim();
  }

  // Sanitize input
  const totalVal = Math.round(num); // Invoices are rounded off
  if (totalVal === 0) return 'Zero Rupees Only';

  let remaining = totalVal;
  let wordResult = '';

  // Crores
  if (remaining >= 10000000) {
    const crores = Math.floor(remaining / 10000000);
    wordResult += numToWordsLessThanThousand(crores) + ' Crore ';
    remaining %= 10000000;
  }

  // Lakhs
  if (remaining >= 100000) {
    const lakhs = Math.floor(remaining / 100000);
    wordResult += numToWordsLessThanThousand(lakhs) + ' Lakh ';
    remaining %= 100000;
  }

  // Thousands
  if (remaining >= 1000) {
    const thousands = Math.floor(remaining / 1000);
    wordResult += numToWordsLessThanThousand(thousands) + ' Thousand ';
    remaining %= 1000;
  }

  // Hundreds & Below
  if (remaining > 0) {
    wordResult += numToWordsLessThanThousand(remaining);
  }

  return `${wordResult.trim()} Rupees Only`;
}



// Generate Invoice Number - INV/YYYY-YY/001
export function generateInvoiceNumber(sequence: number = 1, dateStr?: string, prefix: string = 'INV', financialYear?: string): string {
  const seqStr = String(sequence).padStart(3, '0');
  
  if (financialYear) {
    return `${prefix}/${financialYear}/${seqStr}`;
  }

  const date = dateStr ? new Date(dateStr) : new Date();
  const year = date.getFullYear();
  // Financial Year format: YYYY-YY (e.g., 2026-27)
  const currentMonth = date.getMonth(); // 0-indexed, where 3 is April
  let startYear = year;
  let endYear = year + 1;
  
  if (currentMonth < 3) {
    // Before April means previous financial year
    startYear = year - 1;
    endYear = year;
  }
  
  const shortEnd = String(endYear).slice(-2);
  return `${prefix}/${startYear}-${shortEnd}/${seqStr}`;
}

// Generate Receipt Number - REC/YYYY-YY/001
export function generateReceiptNumber(sequence: number = 1, dateStr?: string, prefix: string = 'REC', financialYear?: string): string {
  const seqStr = String(sequence).padStart(3, '0');
  
  if (financialYear) {
    return `${prefix}/${financialYear}/${seqStr}`;
  }

  const date = dateStr ? new Date(dateStr) : new Date();
  const year = date.getFullYear();
  // Financial Year format: YYYY-YY (e.g., 2026-27)
  const currentMonth = date.getMonth(); // 0-indexed, where 3 is April
  let startYear = year;
  let endYear = year + 1;
  
  if (currentMonth < 3) {
    // Before April means previous financial year
    startYear = year - 1;
    endYear = year;
  }
  
  const shortEnd = String(endYear).slice(-2);
  return `${prefix}/${startYear}-${shortEnd}/${seqStr}`;
}

// Default Seed/Initial Data
export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  businessName: '', tagline: '', address: '', gstin: '', pan: '', email: '', phone: '',
  accountName: '', accountNumber: '', ifsc: '', accountType: 'Current', bankName: '', upiId: '',
  invoicePrefix: 'INV', receiptPrefix: 'REC', purchaseOrderPrefix: 'PUR', financialYear: '',
  compactMode: false, invoiceTemplate: 'modern', brandColor: '#635bff'
};
export const SEED_CUSTOMERS: Customer[] = [];

export const SEED_PRODUCTS: Product[] = [];

// Helper to construct seed invoice exactly matching reference
export const SEED_INVOICE: Invoice = {} as any;

// State initializers for local storage
export function getLocalStorageState() {
  if (typeof window === 'undefined') return { invoices: [], customers: [], products: [], settings: DEFAULT_COMPANY_SETTINGS, currentUser: null };
  
  const safeParse = (key: string, fallback: any) => {
    try {
      const val = localStorage.getItem(key);
      return val ? JSON.parse(val) : fallback;
    } catch (e) {
      console.error(`Error parsing ${key} from localStorage`, e);
      return fallback;
    }
  };

  const settings = safeParse('ds_settings', DEFAULT_COMPANY_SETTINGS);
  const customers = safeParse('ds_customers', []);
  const products = safeParse('ds_products', []);
  const invoices = safeParse('ds_invoices', []);
  const currentUser = localStorage.getItem('ds_current_user') || 'Admin (Invozio)';

  return { settings, customers, products, invoices, currentUser };
}

export function calculateLineItem(
  qtyStr: number | string,
  rateStr: number | string,
  rGst: number,
  isReceipt: boolean,
  isPurchaseOrder: boolean,
  companyStateCode: string,
  customerStateCode: string,
  productUnitCost: number = 0
): Partial<InvoiceItem> {
  const qty = Number(qtyStr) || 0;
  
  if (isReceipt) {
    const rate = Number(rateStr) || 0;
    const total = Number((qty * rate).toFixed(2));
    return {
      amount: total,
      cgst: 0,
      sgst: 0,
      igst: 0,
      total,
      unitCost: productUnitCost
    };
  }

  const isLocal = companyStateCode === customerStateCode;
  let amount = 0;
  let cgst = 0, sgst = 0, igst = 0;
  let total = 0;

  if (isPurchaseOrder) {
    // GST is EXCLUSIVE for purchase orders (Purchase Invoices)
    const rateExclusive = Number(rateStr) || 0;
    amount = Number((qty * rateExclusive).toFixed(2));
    const totalGst = Number((amount * (rGst / 100)).toFixed(2));
    total = Number((amount + totalGst).toFixed(2));

    if (isLocal) {
      cgst = Number((totalGst / 2).toFixed(2));
      sgst = Number((totalGst - cgst).toFixed(2));
    } else {
      igst = totalGst;
    }
  } else {
    // GST is INCLUSIVE for standard GST sales invoices
    const rateInclusive = Number(rateStr) || 0;
    total = Number((qty * rateInclusive).toFixed(2));
    amount = Number((total / (1 + rGst / 100)).toFixed(2));
    const totalGst = Number((total - amount).toFixed(2));

    if (isLocal) {
      cgst = Number((totalGst / 2).toFixed(2));
      sgst = Number((totalGst - cgst).toFixed(2));
    } else {
      igst = totalGst;
    }
  }
  
  return { amount, cgst, sgst, igst, total, unitCost: productUnitCost };
}

export function validateHSN(hsnSac: string): boolean {
  return typeof hsnSac === 'string' && hsnSac.trim().length > 0;
}

export function calculateGrandTotal(items: InvoiceItem[], placeOfSupply: string = 'Karnataka') {
  let subtotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;
  let cessTotal = 0;

  for (const item of items) {
    subtotal += item.amount || 0;
    cgstTotal += item.cgst || 0;
    sgstTotal += item.sgst || 0;
    igstTotal += item.igst || 0;
    cessTotal += item.cess || 0;
  }

  subtotal = Number(subtotal.toFixed(2));
  cgstTotal = Number(cgstTotal.toFixed(2));
  sgstTotal = Number(sgstTotal.toFixed(2));
  igstTotal = Number(igstTotal.toFixed(2));
  cessTotal = Number(cessTotal.toFixed(2));

  const rawGrandTotal = Number((subtotal + cgstTotal + sgstTotal + igstTotal + cessTotal).toFixed(2));
  const grandTotal = Math.round(rawGrandTotal);
  const roundOff = Number((grandTotal - rawGrandTotal).toFixed(2));

  return {
    subtotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    cessTotal,
    roundOff,
    grandTotal
  };
}

export function saveLocalStorageState(key: 'settings' | 'customers' | 'products' | 'invoices', data: any) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(`ds_${key}`, JSON.stringify(data));
}

export function generateInvoiceHTMLString(invoice: Invoice, settings: CompanySettings, isPDF = false, printConfig?: PrintConfig): string {
  return renderInvoiceDocument(invoice, settings, printConfig);
}
export function downloadInvoiceHTML(invoice: Invoice, settings: CompanySettings, printConfig?: PrintConfig) {
  const htmlContent = generateInvoiceHTMLString(invoice, settings, false, printConfig);
  const blob = new Blob([htmlContent], { type: 'text/html' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  
  const isProforma = invoice.type === 'proforma' || (invoice.invoiceNo && invoice.invoiceNo.toUpperCase().startsWith('PRO'));
  const typePrefix = invoice.type === 'credit_note' ? 'Credit_Note' : isProforma ? 'Proforma' : invoice.type === 'purchase_order' ? 'Purchase_Order' : invoice.type === 'receipt' ? 'Receipt' : 'Invoice';
  a.download = `${typePrefix}_${invoice.invoiceNo}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function downloadInvoicePDF(invoice: Invoice, settings: CompanySettings, printConfig?: PrintConfig) {
  if (!invoice.type || invoice.type === 'invoice') {
    const { exportInvoiceCopies, invoiceCopyPreference } = await import('./invoiceCopies');
    return exportInvoiceCopies(invoice, settings, invoiceCopyPreference(settings.invoiceCopies), 'download', printConfig);
  }
  if(invoice.fx)settings={...settings,printFormat:'a4',invoiceTemplate:'modern'};
  const html2pdf = (await import('html2pdf.js')).default;
  const htmlString = generateInvoiceHTMLString(invoice, settings, true, printConfig);
  const element = document.createElement('div');
  const parsed = new DOMParser().parseFromString(htmlString, 'text/html');
  parsed.querySelectorAll('style').forEach(style => element.appendChild(style.cloneNode(true)));
  Array.from(parsed.body.children).forEach(child => element.appendChild(child.cloneNode(true)));
  
  // Set some styling for the render block so the content doesn't affect the exact view,
  // but html2pdf can still parse it safely.
  const paper = printDimensions(settings, invoice.items.length);
  element.style.width = `${paper.width}mm`;
  element.style.padding = '0';
  element.style.margin = '0';
  
  const isProforma = invoice.type === 'proforma' || (invoice.invoiceNo && invoice.invoiceNo.toUpperCase().startsWith('PRO'));
  const typePrefix = invoice.type === 'credit_note' ? 'Credit_Note' : isProforma ? 'Proforma' : invoice.type === 'purchase_order' ? 'Purchase_Order' : invoice.type === 'receipt' ? 'Receipt' : 'Invoice';
  
  const opt = {
    margin: [0, 0, 0, 0] as [number, number, number, number], // The HTML template already has padding
    filename: `${typePrefix}_${invoice.invoiceNo}.pdf`,
    image: { type: 'jpeg' as const, quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, windowWidth: paper.pixels, backgroundColor: '#ffffff', ignoreElements: (node: Element) => node.tagName === 'IFRAME' },
    pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.bb-masthead', '.bb-metadata', '.bb-parties', '.bb-lower', '.bb-words', '.bb-closing', '.bb-footer', '.reference-parties', '.reference-payment', '.reference-closing', '.reference-notes', '.reference-footer'] },
    jsPDF: { unit: 'mm' as const, format: paper.pdf, orientation: 'portrait' as const }
  };

  await html2pdf().set(opt).from(element).save();
}

export function convertAmountToWords(amount: number): string {
  return numberToIndianWords(amount);
}



