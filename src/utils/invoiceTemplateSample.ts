import type { CompanySettings, Invoice, PrintConfig } from '../types';

export const defaultInvoicePrintConfig: PrintConfig = { showBankDetails: true, showUpiQr: true, showNotes: true, showSignature: true, showFooter: true, showCoverTheme: true };
export const templateSampleSettings: CompanySettings = {
  businessName: 'Your Business', address: 'Your business address', email: 'accounts@example.test', phone: '', gstin: '', pan: '',
  accountName: '', accountNumber: '', accountType: '', bankName: '', ifsc: '', upiId: '', brandColor: '#245fa6',
};
/** Presentation sample only. Never persisted, posted or mixed into business totals. */
export const templateSampleInvoice: Invoice = {
  id: 'template-preview-only', invoiceNo: 'SAMPLE / 001', type: 'invoice', status: 'Pending', workflow: 'draft',
  invoiceDate: '2026-10-23', dueDate: '2026-11-06', createdAt: '2026-10-23T00:00:00Z', createdBy: 'Preview', customerId: 'preview-customer',
  customerDetails: { id: 'preview-customer', customerName: 'Sample customer', address: 'Customer billing address', phone: '', email: '', gstin: '', pan: '', contactPerson: '' },
  countryOfSupply: 'India', placeOfSupply: 'Karnataka (29)',
  items: [
    { id: 'preview-1', productName: 'Professional services', hsnSac: '9983', quantity: 2, rate: 5000, gstRate: 18, amount: 10000, cgst: 900, sgst: 900, igst: 0, total: 11800 },
    { id: 'preview-2', productName: 'Business essentials', hsnSac: '4820', quantity: 5, rate: 200, gstRate: 12, amount: 1000, cgst: 60, sgst: 60, igst: 0, total: 1120 },
  ],
  subtotal: 11000, cgstTotal: 960, sgstTotal: 960, igstTotal: 0, roundOff: 0, grandTotal: 12920, amountPaid: 0,
  notes: 'Sample document for choosing an invoice design. No sale has been recorded.',
};
