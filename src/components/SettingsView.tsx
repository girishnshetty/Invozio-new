/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { CompanySettings } from '../types';
import { Save, Upload, Check, Trash2, Building, ShieldCheck, Download, Database } from 'lucide-react';
import { SaaSStore } from '../utils/saasStore';

interface SettingsViewProps {
  settings: CompanySettings;
  onSave: (settings: CompanySettings) => void;
  userRole?: string;
  currentOrgPlan?: 'basic' | 'advanced' | 'enterprise';
  onUpgradePlan?: (newPlan: 'advanced' | 'enterprise') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ 
  settings, 
  onSave, 
  userRole,
  currentOrgPlan = 'basic',
  onUpgradePlan 
}) => {
  // Local form states
  const [businessName, setBusinessName] = useState(settings.businessName);
  const [contactPerson, setContactPerson] = useState(settings.contactPerson || '');
  const [tagline, setTagline] = useState(settings.tagline || '');
  const [address, setAddress] = useState(settings.address);
  const [gstin, setGstin] = useState(settings.gstin);
  const [pan, setPan] = useState(settings.pan);
  const [email, setEmail] = useState(settings.email);
  const [phone, setPhone] = useState(settings.phone);

  // Bank Info
  const [accountName, setAccountName] = useState(settings.accountName);
  const [accountNumber, setAccountNumber] = useState(settings.accountNumber);
  const [ifsc, setIfsc] = useState(settings.ifsc);
  const [accountType, setAccountType] = useState(settings.accountType);
  const [bankName, setBankName] = useState(settings.bankName);
  const [upiId, setUpiId] = useState(settings.upiId);

  // Asset images in Base64
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl || '');
  const [signatureUrl, setSignatureUrl] = useState(settings.signatureUrl || '');
  const [theme, setTheme] = useState(settings.theme || 'light');
  const [compactMode, setCompactMode] = useState(settings.compactMode || false);
  const [invoiceTemplate, setInvoiceTemplate] = useState<CompanySettings['invoiceTemplate']>(settings.invoiceTemplate || 'modern');

  const [savedSuccess, setSavedSuccess] = useState(false);

  // Read local file as Base64 helper
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, target: 'logo' | 'sig') => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result as string;
        if (target === 'logo') {
          setLogoUrl(base64);
        } else {
          setSignatureUrl(base64);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleBackup = () => {
    const dataStr = SaaSStore.exportAllData();
    const blob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `SaaSStore_Backup_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Auto-save Settings hook
  useEffect(() => {
    if (userRole !== 'super_admin' && userRole !== 'org_admin') return;

    const updatedSettings: CompanySettings = {
      businessName: businessName.trim().toUpperCase() || 'MY BUSINESS',
      contactPerson: contactPerson.trim(),
      tagline: tagline.trim(),
      address: address.trim(),
      gstin: gstin.trim().toUpperCase(),
      pan: pan.trim().toUpperCase(),
      email: email.trim(),
      phone: phone.trim(),
      accountName: accountName.trim(),
      accountNumber: accountNumber.trim(),
      ifsc: ifsc.trim().toUpperCase(),
      accountType,
      bankName: bankName.trim(),
      upiId: upiId.trim(),
      logoUrl: logoUrl || undefined,
      signatureUrl: signatureUrl || undefined,
      theme: theme as 'navy' | 'light',
      compactMode,
      invoiceTemplate
    };

    const timer = setTimeout(() => {
      onSave(updatedSettings);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2000);
    }, 1500);

    return () => clearTimeout(timer);
  }, [
    businessName, contactPerson, tagline, address, gstin, pan, email, phone, 
    accountName, accountNumber, ifsc, accountType, bankName, upiId, logoUrl, 
    signatureUrl, theme, compactMode, invoiceTemplate
  ]);

  const handleFormSave = (e: React.FormEvent) => {
    e.preventDefault();
    // Auto-save handles everything now, but keep for manual enter submit
  };

  return (
    <div className="bg-white p-4 md:p-5 rounded-xl border border-slate-200 shadow-xs font-sans mx-auto max-w-4xl space-y-4">
      
      {/* Title */}
      <div className="border-b border-slate-100 pb-3">
        <h2 className="text-base font-bold text-slate-900">Company Identity &amp; Banking Parameters</h2>
        <p className="text-xs text-slate-500">Configure regulatory, corporate, and electronic transaction identifiers</p>
      </div>

      {savedSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-semibold flex items-center gap-1.5 animate-bounce">
          <ShieldCheck className="w-5 h-5 text-emerald-600" />
          Settings successfully persisted in client partition. Outgoing invoices will utilize updated records.
        </div>
      )}

      <form onSubmit={handleFormSave} className="space-y-6 text-xs text-slate-705">
        
        {/* Core Info */}
        <div className="space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Building className="w-4 h-4 text-slate-400" />
            Legal Firm Brand Properties
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Business Name (Billed By) *</label>
              <input
                type="text"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg text-slate-900 font-bold focus:outline-none"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
              />
            </div>
            
            <div className="md:col-span-1">
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Business Tagline</label>
              <input
                type="text"
                className="w-full px-3 py-2 border border-slate-201 rounded-lg text-slate-900 focus:outline-none"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="— V Customize for you —"
              />
            </div>

            <div className="md:col-span-1">
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Contact Person (Name)</label>
              <input
                type="text"
                className="w-full px-3 py-2 border border-slate-201 rounded-lg text-slate-900 focus:outline-none"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="e.g. John Doe"
              />
            </div>

            <div className="md:col-span-1">
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Corporate Phone *</label>
              <input
                type="text"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none font-mono"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div className="md:col-span-3">
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Operational Headquarter Addresses *</label>
              <textarea
                required
                rows={2}
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">GSTIN Number (15 Characters) *</label>
              <input
                type="text"
                maxLength={15}
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none font-mono uppercase font-bold"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Permanent Account Number (PAN) *</label>
              <input
                type="text"
                maxLength={10}
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none font-mono uppercase font-bold"
                value={pan}
                onChange={(e) => setPan(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Accounts Email Id *</label>
              <input
                type="email"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none font-mono"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Banking and settlement details */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Transactions &amp; Settlement Credentials</h3>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Account Holder Beneficiary Name *</label>
              <input
                type="text"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg text-slate-900 focus:outline-none font-medium"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Banking Account Number *</label>
              <input
                type="text"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none font-mono font-bold"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">IFSC Code Route *</label>
              <input
                type="text"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none font-mono font-bold uppercase"
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Account Category Type *</label>
              <select
                className="w-full px-3 py-2 border border-slate-201 bg-white rounded-lg focus:outline-none"
                value={accountType}
                onChange={(e) => setAccountType(e.target.value)}
              >
                <option value="Savings">Savings Account</option>
                <option value="Current">Current Account</option>
                <option value="Overdraft">Overdraft Facility</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Banking Entity Name *</label>
              <input
                type="text"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">UPI Address Virtual ID (Merchant/VPA) *</label>
              <input
                type="text"
                required
                className="w-full px-3 py-2 border border-slate-201 rounded-lg focus:outline-none font-mono text-blue-650 font-bold"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* SECTION: Theme Settings */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Application Visibility Theme</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className={`cursor-pointer flex flex-col p-4 rounded-xl border ${theme === 'light' ? 'border-[#FACC15] bg-yellow-50/20 shadow-sm' : 'border-slate-200 bg-slate-50'}`}>
              <div className="flex items-center gap-2 mb-2">
                <input type="radio" value="light" checked={theme === 'light'} onChange={() => setTheme('light')} className="cursor-pointer" />
                <span className="font-bold text-slate-900 text-sm">Minimalist Light</span>
              </div>
              <p className="text-xs text-slate-500">Clean, bright, high-contrast user interface.</p>
            </label>

            <label className={`cursor-pointer flex flex-col p-4 rounded-xl border ${theme === 'navy' ? 'border-indigo-500 bg-indigo-50/20 shadow-sm' : 'border-slate-200 bg-slate-50'}`}>
              <div className="flex items-center gap-2 mb-2">
                <input type="radio" value="navy" checked={theme === 'navy'} onChange={() => setTheme('navy')} className="cursor-pointer" />
                <span className="font-bold text-slate-900 text-sm">Professional Navy</span>
              </div>
              <p className="text-xs text-slate-500">Deep corporate blue themes and focused visuals.</p>
            </label>
          </div>
        </div>

        {/* SECTION: Density Settings */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Layout & density Preference</h3>
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <span className="font-bold text-slate-900 text-sm block">Compact Table View Mode</span>
              <p className="text-[11px] text-slate-500 max-w-xl leading-relaxed">Reduces row padding and shrinks text sizes within core ledger tables so you can view more invoices on a single screen without horizontal/vertical scrolling blockages.</p>
            </div>
            
            {/* Elegant slider switch */}
            <label className="relative inline-flex items-center cursor-pointer select-none">
              <input 
                type="checkbox" 
                checked={compactMode} 
                onChange={(e) => setCompactMode(e.target.checked)} 
                className="sr-only peer" 
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
            </label>
          </div>
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <span className="font-bold text-slate-900 text-sm block">Invoice Print Template</span>
              <p className="text-[11px] text-slate-500 max-w-xl leading-relaxed">Choose the layout style for your printed invoices and PDFs.</p>
            </div>
            
            <select
              title="Invoice Template Selector"
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              value={invoiceTemplate}
              onChange={(e) => setInvoiceTemplate(e.target.value as CompanySettings['invoiceTemplate'])}
            >
              <option value="advanced-gst">Advanced GST</option><option value="luxury">Signature</option><option value="modern">Uploaded format</option>
              <option value="minimal">Minimal</option>
              <option value="professional">Professional</option>
            </select>
          </div>
        </div>

        {/* SECTION: Subscription Plan Status */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <ShieldCheck className="w-4 h-4 text-slate-450" />
            Active Subscription Tier Status
          </h3>
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4 select-none">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-slate-905 uppercase font-mono tracking-tight">
                  Invozio {currentOrgPlan === 'basic' ? 'Starter' : currentOrgPlan === 'advanced' ? 'Business' : 'Enterprise'} Active
                </span>
                <span className={`px-2 py-0.5 text-[9px] font-mono font-bold uppercase rounded ${currentOrgPlan === 'basic' ? 'bg-blue-100 text-blue-800' : currentOrgPlan === 'advanced' ? 'bg-indigo-100 text-indigo-800' : 'bg-purple-100 text-purple-800'}`}>
                  {currentOrgPlan === 'basic' ? '₹499/mo' : currentOrgPlan === 'advanced' ? '₹1,499/mo' : 'Custom Enterprise Plan'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                {currentOrgPlan === 'basic' && 'Features: Unified client directory, A4 invoices, CGST/SGST taxes, and local database cache. Upgrade to Business to unlock payments tracking and net GST tools.'}
                {currentOrgPlan === 'advanced' && 'Features: everything in Starter, plus purchase uploads, GST payable net ledger, digital UPI scan codes, dynamic high-fidelity HTML exports, and financial reports.'}
                {currentOrgPlan === 'enterprise' && 'Features: everything in Business, plus multi-user permissions manager, dedicated compliance audit trials, digital authorized signature & organization logos.'}
              </p>
            </div>
            
            {currentOrgPlan !== 'enterprise' && (
              <button
                type="button"
                onClick={() => onUpgradePlan?.(currentOrgPlan === 'basic' ? 'advanced' : 'enterprise')}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg transition active:scale-95 text-[10px] uppercase tracking-wider whitespace-nowrap self-start md:self-auto shadow-xs cursor-pointer"
              >
                Upgrade to {currentOrgPlan === 'basic' ? 'Business' : 'Enterprise'} Tier
              </button>
            )}
          </div>
        </div>

        {/* SECTION 3: Dynamic Image Asset Uploads (Logo & Signature Base64 mapping) */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Electronic Imagery &amp; Authorization signatures</h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* LOGO UPLOAD MAPPING */}
            <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-200 relative overflow-hidden">
              {currentOrgPlan !== 'enterprise' && (
                <div className="absolute inset-0 bg-slate-900/85 backdrop-blur-[2px] flex flex-col items-center justify-center p-3 text-center z-20 select-none">
                  <span className="text-[10px] font-black text-amber-400 uppercase tracking-widest mb-1 shadow-xs bg-slate-950 px-2 py-0.5 rounded border border-amber-400/25">
                    🔒 Enterprise Plan Feature
                  </span>
                  <p className="text-[10px] text-slate-200 max-w-[190px] leading-relaxed font-sans">Business branding with custom logos is a premium Enterprise privilege.</p>
                  <button
                    type="button"
                    onClick={() => onUpgradePlan?.('enterprise')}
                    className="mt-2 px-3 py-1 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-[9px] uppercase rounded-lg active:scale-95 transition cursor-pointer"
                  >
                    Upgrade Now
                  </button>
                </div>
              )}
              <span className="text-[10px] uppercase font-bold text-slate-500 block mb-2">Corporate Brand Legal Logo</span>
              
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 bg-white border border-slate-200/80 rounded-xl flex items-center justify-center overflow-hidden">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Logo preview" className="w-full h-full object-contain" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="text-[10px] text-slate-400">No Image</span>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="cursor-pointer px-3 py-1.5 bg-white border border-slate-250 rounded-lg text-[11px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 shadow-xs">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Image
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e, 'logo')}
                    />
                  </label>
                  
                  {logoUrl && (
                    <button
                      type="button"
                      className="text-red-500 hover:text-red-750 font-semibold pl-2 py-1 text-[11px] block cursor-pointer"
                      onClick={() => setLogoUrl('')}
                    >
                      Delete Asset
                    </button>
                  )}
                  <p className="text-[9px] text-slate-400">Perfect size: JPG/PNG, 200px wide, max 500kb.</p>
                </div>
              </div>
            </div>

            {/* SIGNATURE UPLOAD MAPPING */}
            <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-200 relative overflow-hidden">
              {currentOrgPlan !== 'enterprise' && (
                <div className="absolute inset-0 bg-slate-900/85 backdrop-blur-[2px] flex flex-col items-center justify-center p-3 text-center z-20 select-none">
                  <span className="text-[10px] font-black text-amber-400 uppercase tracking-widest mb-1 shadow-xs bg-slate-950 px-2 py-0.5 rounded border border-amber-400/25">
                    🔒 Enterprise Plan Feature
                  </span>
                  <p className="text-[10px] text-slate-200 max-w-[190px] leading-relaxed font-sans">Formal signatory scans on cash receipt desks require Enterprise tier.</p>
                  <button
                    type="button"
                    onClick={() => onUpgradePlan?.('enterprise')}
                    className="mt-2 px-3 py-1 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-[9px] uppercase rounded-lg active:scale-95 transition cursor-pointer"
                  >
                    Upgrade Now
                  </button>
                </div>
              )}
              <span className="text-[10px] uppercase font-bold text-slate-500 block mb-2">Authorized Signatory Autograph Clip</span>
              
              <div className="flex items-center gap-4">
                <div className="w-24 h-16 bg-white border border-slate-200/80 rounded-xl flex items-center justify-center overflow-hidden">
                  {signatureUrl ? (
                    <img src={signatureUrl} alt="Sign preview" className="w-full h-full object-contain p-1" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="text-[10px] text-slate-400">No Sign</span>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="cursor-pointer px-3 py-1.5 bg-white border border-slate-250 rounded-lg text-[11px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 shadow-xs">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Scan
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e, 'sig')}
                    />
                  </label>
                  
                  {signatureUrl && (
                    <button
                      type="button"
                      className="text-red-500 hover:text-red-750 font-semibold pl-2 py-1 text-[11px] block cursor-pointer"
                      onClick={() => setSignatureUrl('')}
                    >
                      Delete Asset
                    </button>
                  )}
                  <p className="text-[9px] text-slate-400">Transparent PNG recommended. Maximum 300kb limit.</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION: Backup Data */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Database className="w-4 h-4 text-slate-450" />
            Data Backup & Recovery
          </h3>
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4 select-none">
            <div>
              <span className="font-bold text-slate-900 text-sm block">Export System Database Workspace</span>
              <p className="text-[11px] text-slate-500 mt-1 max-w-xl leading-relaxed">
                Download a secure JSON archive containing all local organizational settings, invoices, customers, and payment registries. Keep this file safe to restore the application state if the browser cache is flushed.
              </p>
            </div>
            <button
              type="button"
              onClick={handleBackup}
              className="px-5 py-2 bg-[#FACC15] hover:bg-[#E2B710] font-bold text-[#0F172A] uppercase tracking-wide rounded-lg shadow-md transition transform active:scale-95 flex items-center gap-2 cursor-pointer text-[10px] whitespace-nowrap self-start md:self-auto"
            >
              <Download className="w-4 h-4 text-[#0F172A]" />
              Export JSON Archive
            </button>
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-100">
          <p className="text-xs text-slate-500">All configurations are securely auto-saved by the system locally.</p>
          <div className="px-4 py-2 bg-indigo-50 border border-indigo-100 font-bold text-indigo-700 uppercase space-x-1 tracking-wide rounded-xl flex items-center gap-2">
            <Check className="w-4 h-4 text-indigo-700" />
            Live Sync Active
          </div>
        </div>

      </form>
    </div>
  );
};
