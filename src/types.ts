/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { InvoiceTemplate } from './utils/invoiceTemplates';
export type UserRole = 'super_admin' | 'org_admin' | 'manager' | 'staff' | 'viewer' | 'accountant';

export type InvoiceCopies = "original" | "duplicate" | "both";

export interface CompanySettings {
  invoiceCopies?: InvoiceCopies;
  printFormat?: 'a4' | 'a5' | 'thermal80' | 'thermal58';
  id?: string;
  plan?: 'basic' | 'advanced' | 'enterprise';
  brandColor?: string;
  invoiceThemeColor?: string;
  invoicePrintConfig?: Partial<PrintConfig>;
  customFields?: string;
  defaultNotes?: string;
  reminders?: { enabled: boolean; days: number[]; subject: string; body: string };
  approvalRequired?: boolean;
  contactPerson?: string;
  businessName: string;
  tagline?: string;
  address: string;
  gstin: string;
  pan: string;
  email: string;
  phone: string;
  accountName: string;
  accountNumber: string;
  ifsc: string;
  accountType: string;
  bankName: string;
  upiId: string;
  logoUrl?: string;
  signatureUrl?: string;
  invoicePrefix?: string;
  receiptPrefix?: string;
  purchaseOrderPrefix?: string;
  financialYear?: string;
  theme?: string;
  compactMode?: boolean;
  invoiceTemplate?: InvoiceTemplate;
}

export interface Organisation {
  invoiceCopies?: InvoiceCopies;
  brandColor?: string;
  invoiceThemeColor?: string;
  invoicePrintConfig?: Partial<PrintConfig>;
  invoiceTemplate?: InvoiceTemplate;
  customFields?: string;
  defaultNotes?: string;
  approvalRequired?: boolean;
  id: string;
  name: string;
  tagline?: string;
  contactPerson?: string;
  logoUrl?: string; // Base64 or URL
  gstin: string;
  pan: string;
  address: string;
  email: string;
  phone: string;
  accountName: string;
  accountNumber: string;
  ifsc: string;
  accountType: string;
  bankName: string;
  upiId: string;
  invoicePrefix: string;  // e.g., "DS"
  receiptPrefix: string;  // e.g., "DS-REC"
  purchaseOrderPrefix: string; // e.g., "DS-PO"
  financialYear: string;  // e.g., "2026-27"
  termsAndConditions?: string;
  signatureUrl?: string;  // Base64 or URL
  isActive: boolean;
  plan?: 'basic' | 'advanced' | 'enterprise';
  theme?: string;
  compactMode?: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  mobile: string;
  password?: string; // Optional or for local mockup check
  role: UserRole;
  isActive: boolean;
  assignedOrgId?: string; // "all" for super_admin or specific organisation ID
}

export interface Customer {
  creditLimit?: number;
  paymentTerms?: number;
  priceTier?: 'standard' | 'wholesale';
  orgId?: string;
  id: string;
   // linked to organisation
  customerName: string;
  address: string;
  gstin: string;
  pan: string;
  contactPerson: string;
  email: string;
  phone: string;
}

export interface Product {
  trackingMode?: 'none' | 'batch' | 'serial';
  advancedTrackedFrom?: string;
  sku?: string;
  barcode?: string;
  category?: string;
  unit?: string;
  trackStock?: boolean;
  openingStock?: number;
  reorderLevel?: number;
  wholesaleRate?: number;
  stockTrackedFrom?: string;
  orgId?: string;
  id: string;
   // linked to organisation
  productName: string;
  hsnSac: string;
  gstRate: number; // e.g., 5, 12, 18, 28
  unitCost?: number; // Cost of the product for profit calculation
  defaultRate: number;
}

export interface InvoiceItem {
  cess?: number;
  warehouseId?: string;
  batchId?: string;
  serialNumbers?: string[];
  productId?: string;
  discountPercent?: number;
  listRate?: number;
  id: string;
  productName: string;
  hsnSac: string;
  gstRate: number; // e.g., 18 for 18%
  quantity: number;
  rate: number;
  amount: number; // qty * rate
  cgst: number;
  sgst: number;
  igst: number;
  total: number; // amount + taxes
  unitCost?: number; // Snapshot of the unit cost for profit calc
}

export type InvoiceStatus = 'Paid' | 'Pending' | 'Partially Paid' | 'Cancelled';

export interface Invoice {
  autoInvoiceNumber?: boolean;
  gstRegistrationId?: string;
  gstIssuerGSTIN?: string;
  gstSupplyType?: string;
  supplierInvoiceNo?: string;
  reverseCharge?: boolean;
  cessTotal?: number;
  refundedAmount?: number;
  offlineLocal?: boolean;
  offlineDraft?: boolean;
  creditAmount?: number;
  orgId?: string;
  amountPaid?: number;
  workflow?: 'draft' | 'review' | 'approved' | 'sent';
  recurringSourceId?: string;
  id: string;
   // linked to organisation
  invoiceNo: string;
  poNumber?: string;
  invoiceDate: string;
  dueDate: string;
  createdAt: string;
  customerId: string;
  customerDetails: Customer; // Inlined snapshot to prevent history corruption
  items: InvoiceItem[];
  countryOfSupply: string;
  placeOfSupply: string; // e.g. "Karnataka (29)" or other
  createdBy: string; // User Name or User ID
  
  // Financial totals
  subtotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  
  // Payment info
  status: InvoiceStatus;
  paymentDate?: string;
  paymentMode?: string;
  transactionRef?: string;
  reminderSentDate?: string;
  
  // Custom Receipt additions or billing info
  type?: 'invoice' | 'receipt' | 'purchase_order' | 'proforma' | 'credit_note';
  notes?: string;
  attachmentUrl?: string; // Stored base64 copy of uploaded invoice source
  projectId?: string;
  milestoneId?: string;
  fx?: {currency:string;exchangeRate:number;foreignTotal:number;baseCurrency:string;rateDate:string};
}

export type ExpenseCategory = 'Software' | 'Travel' | 'Office Supplies' | 'Marketing' | 'Utilities' | 'Salaries' | 'Other';

export interface Expense {
  id: string;
  
  date: string;
  category: ExpenseCategory | string;
  amount: number;
  description: string;
  paymentMode: string;
  referenceNo?: string;
  createdBy: string;
}

export interface AuditLog {
  id: string;
  userName: string;
  organisationName: string;
  assignedOrgId?: string; // for filtering logs
  action: string;
  dateTime: string;
  ipAddress?: string;
  actionType?: string;
  moduleName?: string;
  oldValue?: string;
  newValue?: string;
}

export interface AppState {
  organisations: Organisation[];
  users: User[];
  currentOrgId: string | 'all' | null; // Selected Org
  currentUserId: string | null;       // Current User
  customers: Customer[];
  products: Product[];
  invoices: Invoice[];
  auditLogs: AuditLog[];
}

export interface PrintConfig {
  showBankDetails: boolean;
  showUpiQr: boolean;
  showNotes: boolean;
  showSignature: boolean;
  showFooter: boolean;
  showCoverTheme: boolean; // Save ink / plain white background
}

