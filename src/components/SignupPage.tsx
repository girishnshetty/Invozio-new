/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  Building, 
  Mail, 
  Lock, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  AlertCircle, 
  Info, 
  PlusCircle, 
  ArrowLeft,
  User,
  Phone,
  CheckCircle2,
  Bookmark,
  Check
} from 'lucide-react';
import { SaaSStore } from '../utils/saasStore';
import { User as UserType, Organisation } from '../types';
import { Logo } from './LogoSVG';

interface SignupPageProps {
  initialPlan?: 'basic' | 'advanced' | 'enterprise';
  onSignupSuccess: (createdUser: UserType) => void;
  onNavigate: (view: 'landing' | 'login' | 'signup' | 'forgot-password', plan?: 'basic' | 'advanced' | 'enterprise') => void;
}

export const SignupPage: React.FC<SignupPageProps> = ({ initialPlan = 'advanced', onSignupSuccess, onNavigate }) => {
  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<'basic' | 'advanced' | 'enterprise'>(initialPlan);
  
  React.useEffect(() => {
    setSelectedPlan(initialPlan);
  }, [initialPlan]);
  
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [successText, setSuccessText] = useState('');
  const [validationErrors, setValidationErrors] = useState<{ [key: string]: string }>({});

  const handleValidation = (): boolean => {
    const errors: { [key: string]: string } = {};
    let isValid = true;

    if (!businessName.trim()) {
      errors.businessName = 'Business or company name is required.';
      isValid = false;
    }
    if (!ownerName.trim()) {
      errors.ownerName = 'Owner / administrator name is required.';
      isValid = false;
    }
    
    if (!email.trim()) {
      errors.email = 'Email address is required.';
      isValid = false;
    } else {
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(email.trim())) {
        errors.email = 'Please provide a valid email format (e.g., name@business.com).';
        isValid = false;
      }
    }

    if (!mobileNumber.trim()) {
      errors.mobileNumber = 'Mobile number is required for Indian compliance alerts.';
      isValid = false;
    } else if (!/^[6-9]\d{9}$/.test(mobileNumber.trim())) {
      errors.mobileNumber = 'Please specify a valid 10-digit Indian Mobile Number.';
      isValid = false;
    }

    if (!password) {
      errors.password = 'Security password is required.';
      isValid = false;
    } else if (password.length < 5) {
      errors.password = 'Password must be at least 5 characters long for safety.';
      isValid = false;
    }

    if (password !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match. Please verify.';
      isValid = false;
    }

    if (gstNumber.trim() && !/^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}[Z]{1}[A-Z\d]{1}$/.test(gstNumber.trim().toUpperCase())) {
      errors.gstNumber = 'Format doesn\'t match standard GSTIN. e.g. 29AAAAA1111A1Z1 (optional)';
    }

    setValidationErrors(errors);
    return isValid;
  };

  const handleSignupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    setSuccessText('');
    setValidationErrors({});

    if (!handleValidation()) {
      return;
    }

    setIsLoading(true);

    // Simulate database write sequence latency
    setTimeout(() => {
      // 1. Check duplicate user email
      const users = SaaSStore.getUsers();
      const duplicateUser = users.find(u => u.email.toLowerCase() === email.trim().toLowerCase());
      if (duplicateUser) {
        setErrorText('This email address is already registered on Invozio. Please sign in instead.');
        setIsLoading(false);
        return;
      }

      try {
        const cleanGstin = gstNumber.trim().toUpperCase();
        const generatedOrgId = `org-${Math.random().toString(36).substr(2, 9)}`;
        const generatedUserId = `user-${Math.random().toString(36).substr(2, 9)}`;

        // Dynamic prefix extraction
        const words = businessName.trim().replace(/[^a-zA-Z\s]/g, '').split(' ');
        let extractedPrefix = 'INV';
        if (words.length >= 2) {
          extractedPrefix = (words[0][0] + words[1][0]).toUpperCase();
        } else if (words[0].length >= 3) {
          extractedPrefix = words[0].substring(0, 3).toUpperCase();
        }

          // 2. Build organization
          const newOrg: Organisation = {
            id: generatedOrgId,
            name: businessName.trim().toUpperCase(),
            logoUrl: '',
            gstin: cleanGstin || '29TEMPORARY123Z',
            pan: cleanGstin ? cleanGstin.substring(2, 12) : 'TEMP9999F',
            address: 'Please set your corporate business address in Settings.',
            email: email.trim().toLowerCase(),
            phone: mobileNumber.trim(),
            accountName: ownerName.trim(),
            accountNumber: '99990150999999',
            ifsc: 'UTIB0000001',
            accountType: 'Current',
            bankName: 'Axis Bank',
            upiId: `${mobileNumber.trim()}@ybl`,
            invoicePrefix: extractedPrefix,
            receiptPrefix: `${extractedPrefix}-REC`,
            purchaseOrderPrefix: `${extractedPrefix}-PO`,
            financialYear: '2026-27',
            termsAndConditions: '1. GST charged as per statutory rates.\n2. Payment within credit period terms.',
            isActive: true,
            plan: selectedPlan
          };

        // 3. Build owner user
        const newAdminUser: UserType = {
          id: generatedUserId,
          name: ownerName.trim(),
          email: email.trim().toLowerCase(),
          mobile: mobileNumber.trim(),
          password: password,
          role: 'org_admin',
          isActive: true,
          
        };

        // System creator construct
        const systemCreatorUser: UserType = {
          id: 'system',
          name: 'Self Signup Gateway',
          email: 'gate@invozio.in',
          mobile: '',
          password: '',
          role: 'super_admin',
          isActive: true,
          
        };

        // Write directly to local store
        SaaSStore.createOrganisation(newOrg, systemCreatorUser);
        SaaSStore.createUser(newAdminUser, systemCreatorUser);

        setSuccessText('Success! Your enterprise organisation and account have been set up successfully!');
        
        setTimeout(() => {
          setIsLoading(false);
          // Redirect user into newly registered workspace environment directly!
          onSignupSuccess(newAdminUser);
        }, 1200);

      } catch (err) {
        setErrorText('Failed to save credentials to ledger database. Please try again.');
        setIsLoading(false);
      }

    }, 1500);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-stretch font-sans selection:bg-indigo-600 selection:text-white">
      
      {/* Left side highlights panel */}
      <div className="hidden lg:flex w-1/2 bg-slate-900 text-white p-12 flex-col justify-between relative overflow-hidden">
        <div className="absolute inset-0 bg-radial-gradient(ellipse_at_bottom_right,rgba(99,102,241,0.18),transparent_65%) pointer-events-none" />
        <div className="absolute inset-0 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:32px_32px] opacity-5 pointer-events-none" />
        
        <div className="flex items-center gap-3 cursor-pointer relative z-10" onClick={() => onNavigate('landing')}>
          <Logo className="h-12 w-auto" light={true} />
        </div>

        <div className="space-y-6 relative z-10 max-w-lg my-auto">
          <span className="px-3 py-1 text-[10px] font-bold uppercase tracking-widest bg-indigo-500/15 border border-indigo-500/20 rounded-full text-indigo-300">
            Enterprise Signup
          </span>
          <h2 className="text-3xl font-extrabold tracking-tight leading-normal">
            Bootstrap your GST billing workspace in seconds
          </h2>
          <p className="text-slate-300 text-sm leading-relaxed">
            Specify your company name, and our system automatically provisions a secure business workspace, registers your administrative ledger session, and calibrates local tax rates.
          </p>

          <div className="space-y-3 pt-3 text-xs text-slate-300">
            <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> Unified tax computational split rules</div>
            <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> Interactive ledger sheets and receipt files</div>
            <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> Zero installation. 100% compliant storage</div>
          </div>
        </div>

        <div className="text-slate-500 text-[10px] font-mono relative z-10 flex justify-between items-center">
          <span>Invozio.in &copy; {new Date().getFullYear()}</span>
          <span>SaaS Auto-Provision Module</span>
        </div>
      </div>

      {/* Right side Signup card */}
      <div className="w-full lg:w-1/2 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8 bg-white relative overflow-y-auto">
        <div className="absolute top-6 left-6 block lg:hidden">
          <button 
            onClick={() => onNavigate('landing')}
            className="flex items-center gap-1.5 text-slate-500 hover:text-indigo-600 transition text-xs font-bold uppercase tracking-wide cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </button>
        </div>

        <div className="max-w-md w-full mx-auto space-y-5 py-6">
          
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Create Your Invozio Sandbox Account
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Start building professional invoices in a secure multi-tenant dashboard.
            </p>
          </div>

          <form onSubmit={handleSignupSubmit} className="space-y-4">
            
            {/* Business name */}
            <div>
              <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                Company / Business Name *
              </label>
              <div className="relative rounded-md shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Building className="h-3.5 w-3.5 text-slate-400" />
                </div>
                <input
                  type="text"
                  className={`block w-full pl-9 pr-3 py-1.5 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-sans transition ${validationErrors.businessName ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                  placeholder="e.g. Designing Space Studios"
                  value={businessName}
                  onChange={(e) => { setBusinessName(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, businessName: '' })); }}
                  disabled={isLoading}
                />
              </div>
              {validationErrors.businessName && <p className="text-[10px] text-rose-500 font-bold mt-1">{validationErrors.businessName}</p>}
            </div>

            {/* Owner name */}
            <div>
              <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                Owner / Primary Admin Name *
              </label>
              <div className="relative rounded-md shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <User className="h-3.5 w-3.5 text-slate-400" />
                </div>
                <input
                  type="text"
                  className={`block w-full pl-9 pr-3 py-1.5 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-sans transition ${validationErrors.ownerName ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                  placeholder="e.g. Parvathi Girish"
                  value={ownerName}
                  onChange={(e) => { setOwnerName(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, ownerName: '' })); }}
                  disabled={isLoading}
                />
              </div>
              {validationErrors.ownerName && <p className="text-[10px] text-rose-500 font-bold mt-1">{validationErrors.ownerName}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Email address */}
              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                  Email Address *
                </label>
                <div className="relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                  <input
                    type="email"
                    className={`block w-full pl-9 pr-3 py-1.5 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-sans transition ${validationErrors.email ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                    placeholder="name@business.com"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, email: '' })); }}
                    disabled={isLoading}
                  />
                </div>
                {validationErrors.email && <p className="text-[10px] text-rose-500 font-bold mt-1">{validationErrors.email}</p>}
              </div>

              {/* Mobile number */}
              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                  Mobile Number (India) *
                </label>
                <div className="relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                  <input
                    type="text"
                    maxLength={10}
                    className={`block w-full pl-9 pr-3 py-1.5 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-sans transition ${validationErrors.mobileNumber ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                    placeholder="9611818296"
                    value={mobileNumber}
                    onChange={(e) => { setMobileNumber(e.target.value.replace(/\D/g, '')); setErrorText(''); setValidationErrors(prev => ({ ...prev, mobileNumber: '' })); }}
                    disabled={isLoading}
                  />
                </div>
                {validationErrors.mobileNumber && <p className="text-[10px] text-rose-500 font-bold mt-1">{validationErrors.mobileNumber}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Password */}
              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                  Security Password *
                </label>
                <div className="relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                  <input
                    type={showPassword ? "text" : "password"}
                    className={`block w-full pl-9 pr-3 py-1.5 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-mono transition ${validationErrors.password ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, password: '' })); }}
                    disabled={isLoading}
                  />
                </div>
                {validationErrors.password && <p className="text-[10px] text-rose-500 font-bold mt-1">{validationErrors.password}</p>}
              </div>

              {/* Confirm password */}
              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                  Confirm Password *
                </label>
                <div className="relative rounded-md shadow-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                  <input
                    type={showPassword ? "text" : "password"}
                    className={`block w-full pl-9 pr-3 py-1.5 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-mono transition ${validationErrors.confirmPassword ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                    placeholder="••••••••"
                    value={confirmPassword}
                    onChange={(e) => { setConfirmPassword(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, confirmPassword: '' })); }}
                    disabled={isLoading}
                  />
                </div>
                {validationErrors.confirmPassword && <p className="text-[10px] text-rose-500 font-bold mt-1">{validationErrors.confirmPassword}</p>}
              </div>
            </div>

            {/* Optional GST number */}
            <div>
              <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                Company GSTIN Number <span className="text-slate-400 font-normal font-sans">(Optional)</span>
              </label>
              <div className="relative rounded-md shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Bookmark className="h-3.5 w-3.5 text-slate-400" />
                </div>
                <input
                  type="text"
                  maxLength={15}
                  className={`block w-full pl-9 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-mono uppercase transition ${validationErrors.gstNumber ? 'border-rose-300' : ''}`}
                  placeholder="e.g. 29CVFPP2135P1ZZ"
                  value={gstNumber}
                  onChange={(e) => { setGstNumber(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, gstNumber: '' })); }}
                  disabled={isLoading}
                />
              </div>
              {validationErrors.gstNumber && <p className="text-[10px] text-rose-500 font-bold mt-1">{validationErrors.gstNumber}</p>}
            </div>

            {/* Choose Subscription Plan */}
            <div>
              <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1.5">
                Choose Subscription Plan *
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedPlan('basic')}
                  className={`p-2.5 rounded-xl border text-left transition relative cursor-pointer ${selectedPlan === 'basic' ? 'border-indigo-600 bg-indigo-50/10 ring-1 ring-indigo-600 font-bold' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  <div className="text-[10px] font-bold text-slate-800">Starter</div>
                  <div className="text-[9px] text-indigo-600 font-black font-mono mt-0.5">₹499/mo</div>
                  {selectedPlan === 'basic' && <Check className="w-3.5 h-3.5 absolute top-1.5 right-1.5 text-indigo-600" />}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedPlan('advanced')}
                  className={`p-2.5 rounded-xl border text-left transition relative cursor-pointer ${selectedPlan === 'advanced' ? 'border-indigo-600 bg-indigo-50/10 ring-1 ring-indigo-600 font-bold' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  <div className="text-[10px] font-bold text-slate-800">Business</div>
                  <div className="text-[9px] text-indigo-600 font-black font-mono mt-0.5">₹1,499/mo</div>
                  {selectedPlan === 'advanced' && <Check className="w-3.5 h-3.5 absolute top-1.5 right-1.5 text-indigo-600" />}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedPlan('enterprise')}
                  className={`p-2.5 rounded-xl border text-left transition relative cursor-pointer ${selectedPlan === 'enterprise' ? 'border-indigo-600 bg-indigo-50/10 ring-1 ring-indigo-600 font-bold' : 'border-slate-200 hover:bg-slate-50'}`}
                >
                  <div className="text-[10px] font-bold text-slate-800">Enterprise</div>
                  <div className="text-[9px] text-indigo-600 font-black font-mono mt-0.5">Custom</div>
                  {selectedPlan === 'enterprise' && <Check className="w-3.5 h-3.5 absolute top-1.5 right-1.5 text-indigo-600" />}
                </button>
              </div>
            </div>

            {/* Error notifications */}
            {errorText && (
              <div className="flex items-start gap-2 text-rose-600 text-xs p-3 bg-rose-50/80 border border-rose-100 rounded-lg font-medium">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            {/* Success notifications */}
            {successText && (
              <div className="flex items-start gap-2 text-emerald-600 text-xs p-3 bg-emerald-50/80 border border-emerald-100 rounded-lg font-medium">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-500" />
                <span>{successText}</span>
              </div>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={isLoading}
              className={`w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs tracking-wider uppercase rounded-lg transition-all shadow-md hover:shadow-lg active:scale-95 cursor-pointer flex items-center justify-center gap-2 ${isLoading ? 'opacity-80 cursor-wait' : ''}`}
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Provisioning Account  Ledger...</span>
                </>
              ) : (
                <>
                  <PlusCircle className="w-4 h-4" />
                  <span>Create Compliance </span>
                </>
              )}
            </button>
          </form>

          {/* Direct back to login */}
          <div className="text-center text-xs text-slate-500 pt-1">
            Already have an enterprise dashboard portal?{' '}
            <button 
              onClick={() => onNavigate('login')} 
              className="font-bold text-indigo-650 hover:text-indigo-700 cursor-pointer"
            >
              Sign In here
            </button>
          </div>

        </div>
      </div>

    </div>
  );
};
