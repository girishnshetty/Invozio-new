import type { CompanySettings, Invoice } from '../../src/types';

export const referenceSettings: CompanySettings = {
  businessName: 'Acme Design Studio', address: '31, Studio Road, Kalyana Nagar,\nBengaluru, Karnataka, India - 560043',
  gstin: '29ABCDE1234F1Z5', pan: 'ABCDE1234F', contactPerson: 'Alex Morgan', email: 'accounts@example.test', phone: '+91 90000 00000',
  accountName: 'Acme Design Studio', accountNumber: '000012345678', ifsc: 'TEST0001234', accountType: 'Current', bankName: 'Example Bank', upiId: '', invoiceTemplate: 'modern',
};
export const referenceInvoice: Invoice = {
  id: 'format-sample', invoiceNo: 'INV/2026-27/006', invoiceDate: '2026-09-04', dueDate: '2026-10-04', poNumber: 'PO-2026-1003', createdAt: '2026-09-04T00:00:00Z',
  customerId: 'sample-customer', customerDetails: { id: 'sample-customer', customerName: 'Northstar Retail Services Pvt Ltd', address: '67/71, Business Park,\nYelahanka, Bengaluru, Karnataka,\nIndia - 560064', gstin: '29AABCN1234A1Z5', pan: 'AABCN1234A', contactPerson: 'Jamie Taylor', email: 'billing@example.test', phone: '+91 90000 00001' },
  items: [{ id: 'sample-line', productName: 'Finch Navy Blue / White Tipping with Custom Embroidery', hsnSac: '61091000', gstRate: 5, quantity: 150, rate: 525, amount: 75000, cgst: 1875, sgst: 1875, igst: 0, total: 78750 }],
  countryOfSupply: 'India', placeOfSupply: 'Karnataka (29)', createdBy: 'Alex Morgan', subtotal: 75000, cgstTotal: 1875, sgstTotal: 1875, igstTotal: 0, roundOff: 0, grandTotal: 78750, status: 'Pending', type: 'invoice',
};
