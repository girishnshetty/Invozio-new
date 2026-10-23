/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Customer, Invoice, CompanySettings, InvoiceStatus, User } from '../types';
import { SaaSStore } from '../utils/saasStore';
import { QRCodeCanvas } from 'qrcode.react';
import { 
  convertAmountToWords, 
  downloadInvoiceHTML, 
  downloadInvoicePDF, 
  safeFormatDate 
} from '../utils/helpers';
import { formatCurrency } from '../utils/currency';
import { 
  ArrowLeft, 
  Download, 
  FileDown, 
  FileCode, 
  CreditCard, 
  QrCode, 
  CheckCircle, 
  AlertCircle, 
  Clock, 
  Search, 
  Eye, 
  X, 
  LogOut, 
  Lock, 
  UserCheck, 
  Building,
  KeyRound,
  ExternalLink,
  Sparkles,
  Edit2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { InvoicePreviewCard } from './InvoicePreviewCard';

interface ClientPortalViewProps {
  onBackToLanding: () => void;
}

export const ClientPortalView: React.FC<ClientPortalViewProps> = ({ onBackToLanding }) => {
  // Login input states
  const [emailInput, setEmailInput] = useState('');
  const [invoiceNoInput, setInvoiceNoInput] = useState('');
  const [loginError, setLoginError] = useState('');
  
  // Authenticated customer session states
  const [authenticatedEmail, setAuthenticatedEmail] = useState<string | null>(null);
  const [customerInvoices, setCustomerInvoices] = useState<Invoice[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  
  // UPI QR Modal state
  const [activePaymentInvoice, setActivePaymentInvoice] = useState<Invoice | null>(null);
  const [transactionRef, setTransactionRef] = useState('');
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  
  // Search and filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Pending' | 'Paid' | 'Overdue'>('All');
  
  // Profile editing state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [masterCustomer, setMasterCustomer] = useState<Customer | null>(null);
  const [profileForm, setProfileForm] = useState<Partial<Customer>>({});

  // Reload counter for real-time reactivity
  const [refreshCounter, setRefreshCounter] = useState(0);

  // Helper to resolve CompanySettings for any invoice's parent organisation
  const getCompanySettingsForInvoice = (invoice: Invoice): CompanySettings => {
    const org = null;
    if (!org) {
      return {
        businessName: 'Invozio Central Ltd',
        address: 'HQ Compliance Tower, Bangalore',
        gstin: '29SYSTEMS1234F1Z9',
        pan: 'SYSTEM999F',
        email: 'billing@invozio.com',
        phone: '+91 80 4112 5555',
        accountName: 'Corporate Escrow',
        accountNumber: '99990150999999',
        ifsc: 'UTIB0000001',
        accountType: 'Current',
        bankName: 'Axis Bank',
        upiId: 'saascore@axis',
        theme: 'light',
        compactMode: false
      };
    }
    return {
      businessName: org.name,
      contactPerson: org.contactPerson,
      tagline: org.tagline,
      address: org.address,
      gstin: org.gstin,
      pan: org.pan,
      email: org.email,
      phone: org.phone,
      accountName: org.accountName,
      accountNumber: org.accountNumber,
      ifsc: org.ifsc,
      accountType: org.accountType,
      bankName: org.bankName,
      upiId: org.upiId,
      logoUrl: org.logoUrl,
      signatureUrl: org.signatureUrl,
      invoicePrefix: org.invoicePrefix,
      receiptPrefix: org.receiptPrefix,
      financialYear: org.financialYear,
      theme: org.theme || 'light',
      compactMode: org.compactMode || false
    };
  };

  // Run on mount to check for direct secure link logging in
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlEmail = params.get('clientEmail') || params.get('email');
    const urlInvoice = params.get('invoiceNo') || params.get('invoice');
    const urlClientId = params.get('clientId') || params.get('client');

    if (urlEmail) {
      // Direct Link Login via Email
      const allInvoices = SaaSStore.getInvoices('all');
      const filtered = allInvoices.filter(
        (inv) =>
          inv.customerDetails?.email?.toLowerCase().trim() === urlEmail.toLowerCase().trim()
      );

      if (filtered.length > 0) {
        setAuthenticatedEmail(urlEmail);
        setCustomerInvoices(filtered);
        // Clean query state from address bar without page reload
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (urlClientId) {
        // Fallback or Try customer id match
        const matchById = allInvoices.filter(
          (inv) => inv.customerId === urlClientId
        );
        if (matchById.length > 0) {
          const clientEmail = matchById[0].customerDetails.email;
          setAuthenticatedEmail(clientEmail);
          setCustomerInvoices(matchById);
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    } else if (urlInvoice) {
      // Link via single Invoice Number lookup
      const allInvoices = SaaSStore.getInvoices('all');
      const invoice = allInvoices.find(
        (inv) => inv.invoiceNo.toUpperCase().trim() === urlInvoice.toUpperCase().trim()
      );
      if (invoice && invoice.customerDetails?.email) {
        setAuthenticatedEmail(invoice.customerDetails.email);
        setCustomerInvoices(allInvoices.filter(
          (inv) => inv.customerDetails.email.toLowerCase() === invoice.customerDetails.email.toLowerCase()
        ));
        setSelectedInvoice(invoice);
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }
  }, [refreshCounter]);

  // Fetch / update invoices on reload or state update
  useEffect(() => {
    if (authenticatedEmail) {
      const allInvoices = SaaSStore.getInvoices('all');
      const filtered = allInvoices.filter(
        (inv) =>
          inv.customerDetails?.email?.toLowerCase().trim() === authenticatedEmail.toLowerCase().trim()
      );
      setCustomerInvoices(filtered);
      
      if (filtered.length > 0) {
        const firstInv = filtered[0];
        const allCusts = SaaSStore.getCustomers('all');
        const matchedCust = allCusts.find(c => c.id === firstInv.customerId);
        if (matchedCust) {
          setMasterCustomer(matchedCust);
        }
      }
    }
  }, [authenticatedEmail, refreshCounter]);

  // Authenticate customer manually
  const handleManualLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');

    if (!emailInput.trim()) {
      setLoginError('Please enter your billing email address.');
      return;
    }

    const allInvoices = SaaSStore.getInvoices('all');
    
    // Find absolute matches for this email
    const emailsMatch = allInvoices.filter(
      (inv) => inv.customerDetails?.email?.toLowerCase().trim() === emailInput.toLowerCase().trim()
    );

    if (emailsMatch.length === 0) {
      setLoginError('No matching customer account found with this email.');
      return;
    }

    // Secure Verification: If they also specified an invoice number, authenticate matches
    if (invoiceNoInput.trim()) {
      const isMatchFound = emailsMatch.some(
        (inv) => inv.invoiceNo.toLowerCase().trim() === invoiceNoInput.toLowerCase().trim()
      );
      if (!isMatchFound) {
        setLoginError('Invoice number does not match this billing email address.');
        return;
      }
    }

    // Success Authentication
    setAuthenticatedEmail(emailInput.trim());
    setCustomerInvoices(emailsMatch);
  };

  const handleLogout = () => {
    setAuthenticatedEmail(null);
    setCustomerInvoices([]);
    setSelectedInvoice(null);
    setEmailInput('');
    setInvoiceNoInput('');
    setLoginError('');
    setMasterCustomer(null);
    setIsEditingProfile(false);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!masterCustomer) return;

    // We assume customer portal acts on behalf of the customer
    const portalUser: User = { 
      id: 'client_portal', 
      name: masterCustomer.customerName + ' (Via Portal)', 
      email: masterCustomer.email, 
      mobile: masterCustomer.phone, 
      role: 'viewer',
      isActive: true,
      
    };

    const updatedCustomer: Customer = {
      ...masterCustomer,
      ...profileForm
    };

    SaaSStore.updateCustomer(updatedCustomer, portalUser);
    setMasterCustomer(updatedCustomer);
    setIsEditingProfile(false);
    setRefreshCounter(prev => prev + 1); // trigger refresh
  };

  // Pre-fill fields for easy testing
  const demoClients = useMemo(() => {
    const all = SaaSStore.getInvoices('all');
    // Group unique customers that have active invoices
    const uniqueMap = new Map<string, { email: string; name: string; invoiceNo: string }>();
    all.forEach((inv) => {
      if (inv.customerDetails?.email && (!inv.type || inv.type === 'invoice')) {
        uniqueMap.set(inv.customerDetails.email.toLowerCase(), {
          email: inv.customerDetails.email,
          name: inv.customerDetails.customerName,
          invoiceNo: inv.invoiceNo,
        });
      }
    });
    return Array.from(uniqueMap.values()).slice(0, 3);
  }, []);

  // Quick log in for demo testing
  const triggerDemoLogin = (email: string, invoiceNo: string) => {
    setEmailInput(email);
    setInvoiceNoInput(invoiceNo);
    setAuthenticatedEmail(email);
    const allInvoices = SaaSStore.getInvoices('all');
    setCustomerInvoices(allInvoices.filter(
      (inv) => inv.customerDetails?.email?.toLowerCase() === email.toLowerCase()
    ));
  };

  // Totals calculations
  const stats = useMemo(() => {
    let totalInvoiced = 0;
    let pendingBalance = 0;
    let paidAmount = 0;
    let overdueBalance = 0;

    const today = new Date();
    today.setHours(0,0,0,0);

    customerInvoices.forEach((inv) => {
      if (inv.type && inv.type !== 'invoice') return; // Only count core sales invoices

      totalInvoiced += inv.grandTotal;
      
      let displayStatus: string = inv.status || 'Pending';
      if ((displayStatus === 'Pending' || displayStatus === 'Partially Paid') && inv.dueDate) {
        const due = new Date(inv.dueDate);
        due.setHours(0,0,0,0);
        if (due < today) {
          displayStatus = 'Overdue';
        }
      }

      if (displayStatus === 'Paid') {
        paidAmount += inv.grandTotal;
      } else if (displayStatus === 'Overdue') {
        overdueBalance += inv.grandTotal;
        pendingBalance += inv.grandTotal;
      } else if (displayStatus === 'Pending' || displayStatus === 'Partially Paid') {
        pendingBalance += inv.grandTotal;
      }
    });

    return { totalInvoiced, pendingBalance, paidAmount, overdueBalance };
  }, [customerInvoices]);

  // Filtered lists
  const filteredInvoices = useMemo(() => {
    const today = new Date();
    today.setHours(0,0,0,0);

    return customerInvoices.filter((inv) => {
      // Exclude receipts or other documents unless it is invoice/proforma
      const docType = inv.type || 'invoice';
      if (docType !== 'invoice' && docType !== 'proforma') return false;

      // Status check
      let displayStatus: string = inv.status || 'Pending';
      if ((displayStatus === 'Pending' || displayStatus === 'Partially Paid') && inv.dueDate) {
        const due = new Date(inv.dueDate);
        due.setHours(0,0,0,0);
        if (due < today) {
          displayStatus = 'Overdue';
        }
      }

      const matchesStatus = statusFilter === 'All' || displayStatus === statusFilter;
      const matchesSearch = 
        inv.invoiceNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (inv.customerDetails?.customerName || '').toLowerCase().includes(searchTerm.toLowerCase());

      return matchesStatus && matchesSearch;
    });
  }, [customerInvoices, searchTerm, statusFilter]);

  // Construct merchant payment link
  const upiPaymentUrl = useMemo(() => {
    if (!activePaymentInvoice) return '';
    const company = getCompanySettingsForInvoice(activePaymentInvoice);
    const upiId = company.upiId || 'payments@bank';
    const merchantName = company.businessName;
    const amount = activePaymentInvoice.grandTotal;
    const invoiceNo = activePaymentInvoice.invoiceNo;
    
    // Standard UPI deep-link syntax spec
    return `upi://pay?pa=${upiId}&pn=${encodeURIComponent(merchantName)}&am=${amount}&cu=INR&tn=${encodeURIComponent('Inv ' + invoiceNo)}`;
  }, [activePaymentInvoice]);

  // Submit mock payment reference to core database
  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transactionRef.trim()) return;

    setPaymentSubmitting(true);

    setTimeout(() => {
      if (!activePaymentInvoice) return;

      const all = SaaSStore.getInvoices('all');
      const updated = all.map((inv) => {
        if (inv.id === activePaymentInvoice.id) {
          return {
            ...inv,
            status: 'Paid' as InvoiceStatus,
            paymentMode: 'UPI Mobile QR Direct',
            transactionRef: transactionRef.trim(),
            paymentDate: new Date().toISOString()
          };
        }
        return inv;
      });

      SaaSStore.saveInvoices(updated);
      
      // Log Secure Audit Log entry so corporate backdesk knows immediately
      const company = getCompanySettingsForInvoice(activePaymentInvoice);
      SaaSStore.addAuditLog(
        activePaymentInvoice.customerDetails.customerName,
        company.businessName,
        
        `Invoice ${activePaymentInvoice.invoiceNo} successfully paid by Client via Portal. Ref: ${transactionRef.trim()}. Amount: ${formatCurrency(activePaymentInvoice.grandTotal)}`,
        'Capture Invoice Payment',
        'Sales Invoices',
        undefined,
        `${formatCurrency(activePaymentInvoice.grandTotal)}`
      );

      setPaymentSubmitting(false);
      setPaymentSuccess(true);
      setRefreshCounter(prev => prev + 1);

      // Close modal gracefully after success
      setTimeout(() => {
        setActivePaymentInvoice(null);
        setPaymentSuccess(false);
        setTransactionRef('');
        // Sync selected preview if it is open
        if (selectedInvoice && selectedInvoice.id === activePaymentInvoice.id) {
          setSelectedInvoice(prev => prev ? { 
            ...prev, 
            status: 'Paid' as InvoiceStatus,
            paymentMode: 'UPI Mobile QR Direct',
            transactionRef: transactionRef.trim(),
            paymentDate: new Date().toISOString()
          } : null);
        }
      }, 2000);

    }, 1200);
  };

  // Resolve Dynamic Status Stylings
  const getBadgeStyle = (status: string, dueDateStr?: string) => {
    let finalStatus = status || 'Pending';
    if ((finalStatus === 'Pending' || finalStatus === 'Partially Paid') && dueDateStr) {
      const due = new Date(dueDateStr);
      due.setHours(0,0,0,0);
      const today = new Date();
      today.setHours(0,0,0,0);
      if (due < today) {
        finalStatus = 'Overdue';
      }
    }

    switch (finalStatus) {
      case 'Paid':
        return 'bg-emerald-50 text-emerald-700 border-emerald-100';
      case 'Partially Paid':
        return 'bg-blue-50 text-blue-700 border-blue-100';
      case 'Overdue':
        return 'bg-rose-50 text-rose-700 border-rose-100 animate-pulse';
      case 'Cancelled':
        return 'bg-slate-100 text-slate-700 border-slate-200';
      case 'Pending':
      default:
        return 'bg-amber-50 text-amber-700 border-amber-100';
    }
  };

  const getFriendlyStatus = (status: string, dueDateStr?: string): string => {
    let finalStatus = status || 'Pending';
    if ((finalStatus === 'Pending' || finalStatus === 'Partially Paid') && dueDateStr) {
      const due = new Date(dueDateStr);
      due.setHours(0,0,0,0);
      const today = new Date();
      today.setHours(0,0,0,0);
      if (due < today) {
        return 'Overdue';
      }
    }
    return finalStatus;
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 flex flex-col justify-between">
      
      {/* Header */}
      <header className="bg-white border-b border-slate-100 sticky top-0 z-30 no-print shadow-xs">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <button 
              onClick={authenticatedEmail ? handleLogout : onBackToLanding}
              className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-slate-900 transition active:scale-95 cursor-pointer"
              title={authenticatedEmail ? "Log out from Portal" : "Back to Landing"}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <span className="bg-gradient-to-br from-indigo-500 to-purple-600 text-white p-1.5 rounded-lg flex items-center justify-center">
                <Lock className="w-4 h-4" />
              </span>
              <div>
                <h1 className="font-bold text-base text-slate-900 leading-tight">Invozio Client Portal</h1>
                <p className="text-[10px] font-mono tracking-wider font-semibold uppercase text-purple-600">Secure Payments &amp; Audits</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {authenticatedEmail ? (
              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline bg-slate-100 text-slate-600 font-mono px-2.5 py-1 rounded-full font-semibold">
                  Client: {authenticatedEmail}
                </span>
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-1 bg-red-50 hover:bg-red-100 text-red-600 px-3 py-1.5 rounded-lg font-bold transition active:scale-95 cursor-pointer border border-red-100"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
            ) : (
              <span className="text-slate-400 font-mono tracking-tight font-medium">Verify credentials below to access</span>
            )}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 py-8">
        
        <AnimatePresence mode="wait">
          {!authenticatedEmail ? (
            /* Portal Login View */
            <motion.div 
              key="login"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="max-w-md mx-auto my-12"
            >
              <div className="bg-white border border-slate-100 rounded-2xl shadow-xl overflow-hidden p-8 flex flex-col gap-6">
                
                <div className="text-center flex flex-col items-center gap-2">
                  <div className="w-14 h-14 bg-purple-50 rounded-2xl flex items-center justify-center text-purple-600">
                    <KeyRound className="w-7 h-7" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 mt-2">Client Single Access</h2>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Access your account invoices to verify transactions, download tax files, or make immediate payments with dynamic QR codes.
                  </p>
                </div>

                <form onSubmit={handleManualLogin} className="flex flex-col gap-4">
                  
                  {loginError && (
                    <div className="bg-red-50 text-red-700 border border-red-100 p-3 rounded-lg text-xs flex gap-2 items-start">
                      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                      <span>{loginError}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Billing Email Address</label>
                    <input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="client@company.com"
                      className="w-full bg-slate-50 border border-slate-200 focus:border-purple-500 rounded-lg p-2.5 text-xs outline-hidden transition font-mono"
                      required
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Invoice No (Recommended)</label>
                      <span className="text-[10px] text-slate-400 capitalize">For enhanced security check</span>
                    </div>
                    <input
                      type="text"
                      value={invoiceNoInput}
                      onChange={(e) => setInvoiceNoInput(e.target.value)}
                      placeholder="e.g. DS-001"
                      className="w-full bg-slate-50 border border-slate-200 focus:border-purple-500 rounded-lg p-2.5 text-xs outline-hidden transition font-mono uppercase"
                    />
                    <p className="text-[10px] text-slate-400">If supplied, we verify matching combinations of billing records.</p>
                  </div>

                  <button
                    type="submit"
                    className="w-full mt-2 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer shadow-md"
                  >
                    <UserCheck className="w-4 h-4" /> Authenticate Wallet
                  </button>
                </form>

                {/* Demo Helper Tool to log in easily */}
                {demoClients.length > 0 && (
                  <div className="border-t border-slate-100 pt-5 mt-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5 mb-3.5"><Sparkles className="w-3.5 h-3.5 text-yellow-500 animate-pulse" /> Developer Mock Sandbox Accounts</span>
                    <div className="flex flex-col gap-2">
                      {demoClients.map((client, idx) => (
                        <button
                          key={idx}
                          onClick={() => triggerDemoLogin(client.email, client.invoiceNo)}
                          className="w-full text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 p-2.5 rounded-lg text-xs transition duration-200 flex justify-between items-center cursor-pointer group"
                        >
                          <div className="flex flex-col">
                            <span className="font-semibold text-slate-700">{client.name}</span>
                            <span className="text-[10px] text-slate-500 font-mono">{client.email}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[9px] px-2 py-0.5 bg-purple-100 text-purple-800 rounded font-bold uppercase">Code: {client.invoiceNo}</span>
                            <span className="text-purple-600 group-hover:translate-x-1 transition duration-150"><ExternalLink className="w-3.5 h-3.5" /></span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              </div>
            </motion.div>
          ) : (
            /* Customer Logged In Dashboard View */
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col gap-8"
            >
              
              {/* Account profile overview card */}
              <div className="bg-white border border-slate-150/80 rounded-2xl p-6 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center font-extrabold text-lg shadow-sm">
                    {(customerInvoices[0]?.customerDetails?.customerName?.[0] || 'C').toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-3">
                      <h2 className="text-xl font-bold text-slate-900 leading-tight">
                        {masterCustomer?.customerName || customerInvoices[0]?.customerDetails?.customerName || 'Valued Customer'}
                      </h2>
                      {masterCustomer && (
                        <button
                          onClick={() => {
                            setProfileForm(masterCustomer);
                            setIsEditingProfile(true);
                          }}
                          className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" /> Edit Info
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 mt-1 font-mono">
                      <span>GSTIN: {masterCustomer?.gstin || customerInvoices[0]?.customerDetails?.gstin || 'Unregistered Person'}</span>
                      <span>•</span>
                      <span>Phone: {masterCustomer?.phone || customerInvoices[0]?.customerDetails?.phone || 'N/A'}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-1 items-start md:items-end p-3 bg-slate-50 border border-slate-100 rounded-xl max-w-sm w-full md:w-auto">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 flex items-center gap-1.5"><Building className="w-3.5 h-3.5" /> Primary Merchant</span>
                  <span className="text-xs font-semibold text-slate-800">
                    {customerInvoices[0] ? getCompanySettingsForInvoice(customerInvoices[0]).businessName : 'Invozio Vendor'}
                  </span>
                </div>
              </div>

              {/* Financial mini dashboard tracker widgets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                
                <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-xs flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Invoiced Volume</span>
                    <span className="text-xl font-extrabold text-slate-900 mt-1 font-mono">{formatCurrency(stats.totalInvoiced)}</span>
                  </div>
                  <div className="w-10 h-10 bg-slate-50 text-slate-500 rounded-xl flex items-center justify-center font-bold text-xs font-mono">
                    {customerInvoices.length}
                  </div>
                </div>

                <div className="bg-emerald-50/50 border border-emerald-100 rounded-2xl p-5 shadow-xs flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest">Successful Payments</span>
                    <span className="text-xl font-extrabold text-emerald-800 mt-1 font-mono">{formatCurrency(stats.paidAmount)}</span>
                  </div>
                  <div className="w-10 h-10 bg-emerald-100/60 text-emerald-700 rounded-xl flex items-center justify-center">
                    <CheckCircle className="w-5 h-5" />
                  </div>
                </div>

                <div className="bg-amber-50/50 border border-amber-100 rounded-2xl p-5 shadow-xs flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-amber-600 uppercase tracking-widest font-sans">Pending Balance</span>
                    <span className="text-xl font-extrabold text-amber-800 mt-1 font-mono">{formatCurrency(stats.pendingBalance)}</span>
                  </div>
                  <div className="w-10 h-10 bg-amber-100/60 text-amber-700 rounded-xl flex items-center justify-center">
                    <Clock className="w-5 h-5 text-amber-600" />
                  </div>
                </div>

                <div className="bg-rose-50/60 border border-rose-100 rounded-2xl p-5 shadow-xs flex items-center justify-between">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-rose-600 uppercase tracking-widest">Overdue Amount</span>
                    <span className="text-xl font-extrabold text-rose-800 mt-1 font-mono">{formatCurrency(stats.overdueBalance)}</span>
                  </div>
                  <div className="w-10 h-10 bg-rose-100/60 text-rose-700 rounded-xl flex items-center justify-center">
                    <AlertCircle className="w-5 h-5 text-rose-600" />
                  </div>
                </div>

              </div>

              {/* Invoices List Grid/Section */}
              <div className="bg-white border border-slate-100 rounded-2xl shadow-xs overflow-hidden">
                
                <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4">
                  <div>
                    <h3 className="font-bold text-slate-800">Your Sales &amp; Pro-forma Invoices</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">Filter records, download certified print formats, or pay pending dues instantly.</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {/* Search bar */}
                    <div className="relative w-full md:w-56">
                      <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search Invoice No..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-250 rounded-lg pl-8 pr-3 py-1.5 text-xs outline-hidden focus:border-purple-500 font-mono"
                      />
                    </div>
                    {/* Filters */}
                    <div className="flex items-center gap-1.5 p-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold">
                      {(['All', 'Pending', 'Paid', 'Overdue'] as const).map((filter) => (
                        <button
                          key={filter}
                          onClick={() => setStatusFilter(filter)}
                          className={`px-3 py-1 rounded-md transition cursor-pointer ${
                            statusFilter === filter 
                              ? 'bg-purple-600 text-white shadow-xs' 
                              : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          {filter}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {filteredInvoices.length === 0 ? (
                  <div className="p-12 text-center flex flex-col items-center justify-center gap-3">
                    <div className="w-12 h-12 bg-slate-50 border border-slate-100 rounded-full flex items-center justify-center text-slate-400">
                      <Search className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-semibold text-slate-600">No matching billing invoices found.</p>
                    <p className="text-[10px] text-slate-400 mt-1 max-w-xs">Try selecting a different filter parameter above to see items.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50/75 text-slate-500 uppercase font-bold tracking-wider border-b border-slate-100 text-[10px]">
                          <th className="py-3 px-4">Invoice No</th>
                          <th className="py-3 px-4">Origin Company</th>
                          <th className="py-3 px-4">Date</th>
                          <th className="py-3 px-4">Due Date</th>
                          <th className="py-3 px-4 text-right">Grand Total</th>
                          <th className="py-3 px-4 text-center">Status</th>
                          <th className="py-3 px-4 text-right">Interactive Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredInvoices.map((inv) => {
                          const company = getCompanySettingsForInvoice(inv);
                          const activeStatus = getFriendlyStatus(inv.status, inv.dueDate);
                          return (
                            <tr key={inv.id} className="hover:bg-slate-50/50 transition">
                              <td className="py-4 px-4 font-mono font-bold text-slate-900 flex flex-col">
                                <span className="text-slate-900">{inv.invoiceNo}</span>
                                {inv.type === 'proforma' && (
                                  <span className="text-[9px] text-purple-600 font-semibold mt-0.5 tracking-wide uppercase">Pro-forma Estimate</span>
                                )}
                              </td>
                              <td className="py-4 px-4">
                                <span className="font-semibold text-slate-700">{company.businessName}</span>
                              </td>
                              <td className="py-4 px-4 text-slate-500">{safeFormatDate(inv.invoiceDate)}</td>
                              <td className="py-4 px-4 text-slate-500">{safeFormatDate(inv.dueDate)}</td>
                              <td className="py-4 px-4 text-right font-mono font-bold text-slate-800 text-sm">
                                {formatCurrency(inv.grandTotal)}
                              </td>
                              <td className="py-4 px-4 text-center">
                                <span className={`px-2.5 py-1 text-[10px] font-bold rounded-full uppercase border tracking-wider inline-block ${getBadgeStyle(inv.status, inv.dueDate)}`}>
                                  {activeStatus}
                                </span>
                              </td>
                              <td className="py-4 px-4 text-right">
                                <div className="flex items-center justify-end gap-2.5">
                                  
                                  {/* Pay via UPI button */}
                                  {(activeStatus === 'Pending' || activeStatus === 'Overdue' || activeStatus === 'Partially Paid') && (
                                    <button
                                      onClick={() => setActivePaymentInvoice(inv)}
                                      className="flex items-center gap-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-bold hover:scale-105 active:scale-95 transition-all text-[11px] px-3 py-1.5 rounded-lg border-0 cursor-pointer shadow-sm"
                                      title="Initiate instant payment"
                                    >
                                      <CreditCard className="w-3.5 h-3.5" /> Pay Now
                                    </button>
                                  )}

                                  {/* View online preview button */}
                                  <button
                                    onClick={() => setSelectedInvoice(inv)}
                                    className="p-1.5 hover:bg-slate-100 text-slate-600 rounded-lg transition active:scale-90 cursor-pointer border border-slate-200"
                                    title="View Invoice Sheet"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>

                                  {/* PDF Downloader */}
                                  <button
                                    onClick={() => downloadInvoicePDF(inv, company)}
                                    className="p-1.5 hover:bg-rose-50 text-rose-600 hover:border-rose-200 border border-slate-200 rounded-lg transition active:scale-90 cursor-pointer"
                                    title="Export formal PDF document"
                                  >
                                    <FileDown className="w-3.5 h-3.5" />
                                  </button>

                                  {/* HTML Downloader */}
                                  <button
                                    onClick={() => downloadInvoiceHTML(inv, company)}
                                    className="p-1.5 hover:bg-emerald-50 text-emerald-600 hover:border-emerald-200 border border-slate-200 rounded-lg transition active:scale-90 cursor-pointer"
                                    title="Export lightweight HTML file"
                                  >
                                    <FileCode className="w-3.5 h-3.5" />
                                  </button>

                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

            </motion.div>
          )}
        </AnimatePresence>

      </main>

      {/* Inline Viewer Modal Dialog for Full Branded Review */}
      {selectedInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-3 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl p-5 flex flex-col gap-4 max-h-[92vh] overflow-hidden">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3 flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm px-2.5 py-1 bg-slate-100 text-slate-700 font-bold rounded-lg uppercase">
                  Preview: {selectedInvoice.invoiceNo}
                </span>
                <span className="text-xs text-slate-400">Secure Audit Verified PDF Ledger view</span>
              </div>
              <button 
                onClick={() => setSelectedInvoice(null)}
                className="text-slate-400 hover:text-slate-700 bg-slate-50 hover:bg-slate-100 p-1.5 rounded-xl transition duration-150 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto pr-1 bg-slate-50 rounded-xl p-4 border border-slate-100">
              {/* Reuse of rich core branded preview card with strict context settings */}
              <InvoicePreviewCard 
                invoice={selectedInvoice}
                settings={getCompanySettingsForInvoice(selectedInvoice)}
                onClose={() => setSelectedInvoice(null)}
                showActions={true}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 flex-shrink-0 text-xs text-slate-500">
              <span>Verified Client Gateway Interface</span>
              <button
                onClick={() => setSelectedInvoice(null)}
                className="px-5 py-2 hover:bg-slate-100 border border-slate-200 rounded-lg font-bold transition text-slate-700 cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SEPARATE PRINT-MEDIA INJECTOR */}
      {selectedInvoice && (
        <div className="hidden print-only">
          <InvoicePreviewCard
            invoice={selectedInvoice}
            settings={getCompanySettingsForInvoice(selectedInvoice)}
            showActions={false}
          />
        </div>
      )}

      {/* Dynamic Payment Gate Modal with interactive Mobile friendly UPI and verification */}
      {activePaymentInvoice && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 no-print animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-100 flex flex-col">
            
            {/* Header */}
            <div className="bg-gradient-to-r from-purple-600 to-indigo-600 text-white p-5 flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <QrCode className="w-6 h-6 text-indigo-100" />
                <div>
                  <h3 className="font-bold text-base leading-tight">Instant UPI Payment Code</h3>
                  <p className="text-[10px] text-purple-100 font-mono">Invoice {activePaymentInvoice.invoiceNo}</p>
                </div>
              </div>
              <button
                disabled={paymentSubmitting || paymentSuccess}
                onClick={() => setActivePaymentInvoice(null)}
                className="text-purple-100 hover:text-white bg-white/10 hover:bg-white/20 p-1.5 rounded-xl transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <AnimatePresence mode="wait">
              {paymentSuccess ? (
                <motion.div 
                  key="success"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  className="p-8 flex flex-col items-center justify-center text-center gap-4 align-middle h-80"
                >
                  <div className="w-16 h-16 bg-emerald-50 rounded-full flex items-center justify-center text-emerald-500 border-2 border-emerald-100 shadow-xs animate-bounce">
                    <CheckCircle className="w-9 h-9" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-slate-800">Payment Capturing Successful!</h4>
                    <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
                      Your UPI Transaction ID has been mapped. The invoice has been updated as <strong>Paid</strong> in real time.
                    </p>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="form"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="p-6 flex flex-col gap-5 overflow-y-auto max-h-[75vh]"
                >
                  <div className="text-center text-xs text-slate-500 px-2 leading-relaxed">
                    Scan with BHIM, GPay, PhonePe, Paytm or any certified UPI merchant app to settle your payment.
                  </div>

                  {/* QR Canvas */}
                  <div className="flex justify-center items-center">
                    <div className="border-4 border-slate-100 p-4 bg-white rounded-2xl shadow-sm relative group flex-shrink-0">
                      <QRCodeCanvas 
                        id="portal-payment-qr" 
                        value={upiPaymentUrl} 
                        size={200} 
                        level="Q" 
                        includeMargin={true} 
                      />
                      <div className="absolute inset-0 bg-white/10 group-hover:bg-transparent transition duration-200 rounded-2xl pointer-events-none"></div>
                    </div>
                  </div>

                  {/* Summary of totals */}
                  <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl flex flex-col gap-2 shadow-inner">
                    <div className="flex justify-between items-center text-xs text-slate-500">
                      <span>Total Invoice Amount</span>
                      <span className="font-bold text-slate-900 font-mono text-sm">{formatCurrency(activePaymentInvoice.grandTotal)}</span>
                    </div>
                    <div className="flex justify-between items-center text-[11px] text-slate-400 border-t border-slate-200/50 pt-2 break-all gap-3">
                      <span>UPI Beneficiary ID (VPA)</span>
                      <span className="font-mono font-semibold text-slate-700">{getCompanySettingsForInvoice(activePaymentInvoice).upiId || 'Not Configured'}</span>
                    </div>
                  </div>

                  {/* Payment ID capture form for active reconciliations */}
                  <form onSubmit={handlePaymentSubmit} className="flex flex-col gap-3.5 pt-1">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex justify-between">
                        <span>UPI Transaction Reference ID</span>
                        <span className="text-red-500 font-bold">*Required</span>
                      </label>
                      <input
                        type="text"
                        value={transactionRef}
                        onChange={(e) => setTransactionRef(e.target.value)}
                        placeholder="e.g. 12-digit UPI Txn Ref No / RRN"
                        className="w-full bg-slate-50 border border-slate-250 focus:border-purple-500 rounded-lg p-2.5 text-xs outline-hidden transition font-mono uppercase"
                        disabled={paymentSubmitting}
                        required
                      />
                      <p className="text-[10px] text-slate-400">Inputting reference code synchronizes instant bookkeeping reconciliations.</p>
                    </div>

                    <div className="flex gap-3 mt-1.5">
                      <button
                        type="button"
                        disabled={paymentSubmitting}
                        onClick={() => setActivePaymentInvoice(null)}
                        className="flex-1 py-2.5 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-bold transition text-slate-700 cursor-pointer disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      
                      <button
                        type="submit"
                        disabled={paymentSubmitting || !transactionRef.trim()}
                        className="flex-1 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                      >
                        {paymentSubmitting ? (
                          <>
                            <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                            Updating...
                          </>
                        ) : (
                          'Confirm & Settle'
                        )}
                      </button>
                    </div>
                  </form>

                </motion.div>
              )}
            </AnimatePresence>

          </div>
        </div>
      )}

      {/* Customer Profile Edit Modal */}
      {isEditingProfile && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 no-print animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-100 flex flex-col">
            <div className="bg-slate-50 border-b border-slate-100 p-5 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-base text-slate-800 leading-tight">Update Billing Information</h3>
                <p className="text-[10px] text-slate-500 font-mono mt-1">Modifications reflect automatically on your master record.</p>
              </div>
              <button
                onClick={() => setIsEditingProfile(false)}
                className="text-slate-400 hover:text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 p-1.5 rounded-xl transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <form onSubmit={handleSaveProfile} className="p-5 flex flex-col gap-4 overflow-y-auto max-h-[75vh]">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Company / Individual Name</label>
                <input
                  type="text"
                  value={profileForm.customerName || ''}
                  onChange={e => setProfileForm({ ...profileForm, customerName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-lg p-2.5 text-xs outline-hidden transition"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Contact Person</label>
                <input
                  type="text"
                  value={profileForm.contactPerson || ''}
                  onChange={e => setProfileForm({ ...profileForm, contactPerson: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-lg p-2.5 text-xs outline-hidden transition"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Billing Address</label>
                <textarea
                  value={profileForm.address || ''}
                  onChange={e => setProfileForm({ ...profileForm, address: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-lg p-2.5 text-xs outline-hidden transition min-h-[80px]"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">GSTIN</label>
                  <input
                    type="text"
                    value={profileForm.gstin || ''}
                    onChange={e => setProfileForm({ ...profileForm, gstin: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-lg p-2.5 text-xs outline-hidden transition font-mono uppercase"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">PAN</label>
                  <input
                    type="text"
                    value={profileForm.pan || ''}
                    onChange={e => setProfileForm({ ...profileForm, pan: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-lg p-2.5 text-xs outline-hidden transition font-mono uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Phone</label>
                  <input
                    type="tel"
                    value={profileForm.phone || ''}
                    onChange={e => setProfileForm({ ...profileForm, phone: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-500 rounded-lg p-2.5 text-xs outline-hidden transition"
                  />
                </div>
                <div className="flex flex-col gap-1.5 opacity-60">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Email (Login Key)</label>
                  <input
                    type="email"
                    value={profileForm.email || ''}
                    className="w-full bg-slate-100 border border-slate-200 rounded-lg p-2.5 text-xs cursor-not-allowed"
                    disabled
                  />
                </div>
              </div>

              <div className="flex gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => setIsEditingProfile(false)}
                  className="flex-1 py-2.5 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-bold transition text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition active:scale-95 cursor-pointer shadow-sm"
                >
                  Save Profile Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-white border-t border-slate-100 py-6 text-center text-xs text-slate-400 no-print flex flex-col items-center gap-1.5">
        <div>&copy; {new Date().getFullYear()} Invozio Secure Tax Reconciliator. All transactions are securely sandboxed.</div>
        <div className="flex items-center gap-3 text-[11px] text-slate-400/80 mt-1 font-mono">
          <span>RSA-254 Compliance</span>
          <span>•</span>
          <span>Audit-Log Footprints Enabled</span>
        </div>
      </footer>

    </div>
  );
};

