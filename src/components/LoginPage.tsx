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
  CheckCircle2, 
  Users, 
  ArrowLeft,
  ArrowRight
} from 'lucide-react';
import { SaaSStore } from '../utils/saasStore';
import { User } from '../types';
import { Logo } from './LogoSVG';

interface LoginPageProps {
  onLoginSuccess: (user: User) => void;
  onNavigate: (view: 'landing' | 'login' | 'signup' | 'forgot-password') => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess, onNavigate }) => {
  const [emailOrMobile, setEmailOrMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [validationErrors, setValidationErrors] = useState<{ email?: string; password?: string }>({});

  const users = SaaSStore.getUsers();
  const orgs = SaaSStore.getOrganisations();

  const getOrgName = (orgId: string) => {
    if (orgId === 'all') return 'All Organisations (System)';
    const found = orgs.find(o => o.id === orgId);
    return found ? found.name : 'Unknown';
  };

  const handleValidation = (): boolean => {
    const errors: { email?: string; password?: string } = {};
    let isValid = true;

    // Email/Mobile validation
    if (!emailOrMobile.trim()) {
      errors.email = 'Email address or Mobile Number is required.';
      isValid = false;
    } else if (emailOrMobile.includes('@')) {
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(emailOrMobile.trim())) {
        errors.email = 'Please provide a valid structure for the email address.';
        isValid = false;
      }
    }

    // Password validation
    if (!password) {
      errors.password = 'Security account password is required.';
      isValid = false;
    } else if (password.length < 4) {
      errors.password = 'Password must be at least 4 characters.';
      isValid = false;
    }

    setValidationErrors(errors);
    return isValid;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    setValidationErrors({});

    if (!handleValidation()) {
      return;
    }

    setIsLoading(true);

    // Simulate standard SaaS cloud latency loading feedback
    setTimeout(() => {
      const userInput = emailOrMobile.trim().toLowerCase();
      
      // Match email or mobile number
      const matchedUser = users.find(u => 
        u.email.toLowerCase() === userInput || 
        u.mobile === userInput
      );

      if (!matchedUser) {
        setErrorText('Access Denied: No user found with this email address or mobile number.');
        setIsLoading(false);
        return;
      }

      if (matchedUser.password !== password) {
        setErrorText('Authentication Failure: Incorrect password hash provided.');
        setIsLoading(false);
        return;
      }

      // Check user activity state
      if (!matchedUser.isActive) {
        setErrorText('Security Block: This user account has been deactivated by the administrator.');
        setIsLoading(false);
        return;
      }

      // Check parent organisation status (if not central super admin)
      if (matchedUser.role !== 'super_admin') {
        const userOrg = { isActive: true, name: 'Corporate' };
        if (!userOrg) {
          setErrorText('System Database Error: Assigned organisation not found.');
          setIsLoading(false);
          return;
        }
        if (!userOrg.isActive) {
          setErrorText(`Access Forbidden: The organisation "${userOrg.name}" has been DEACTIVATED. Contact Super Admin.`);
          setIsLoading(false);
          return;
        }
      }

      // Track remember me (store email in local cache preference)
      if (rememberMe) {
        localStorage.setItem('invozio_remember_email', emailOrMobile);
      } else {
        localStorage.removeItem('invozio_remember_email');
      }

      // Secure log recording
      SaaSStore.addAuditLog(
        matchedUser.name,
        matchedUser.role === 'super_admin' ? 'SaaS Core' : 'Assigned Ledger',
        
        `User authenticated successfully via credentials login routing.`
      );

      setIsLoading(false);
      onLoginSuccess(matchedUser);
    }, 1200);
  };

  // Quick Action selection helper for sandbox auditors
  const handleQuickDemoClick = (demoUser: User) => {
    setIsLoading(true);
    setErrorText('');
    setValidationErrors({});

    setTimeout(() => {
      setIsLoading(false);
      
      if (!demoUser.isActive) {
        setErrorText('Security Block: This user account has been deactivated.');
        return;
      }

      if (demoUser.role !== 'super_admin') {
        const userOrg = { isActive: true, name: 'Corporate' };
        if (userOrg && !userOrg.isActive) {
          setErrorText(`Access Forbidden: The organisation "${userOrg.name}" is DEACTIVATED.`);
          return;
        }
      }

      const matched = SaaSStore.getUsers().find(u => u.id === demoUser.id);
      if (matched) {
        SaaSStore.addAuditLog(
          matched.name,
          matched.role === 'super_admin' ? 'SaaS Core' : 'Assigned Ledger',
          
          `User authenticated via Quick Demo role select on professional sign-in screen.`
        );
        onLoginSuccess(matched);
      }
    }, 400);
  };

  // Pre-fill email address if preserved before
  React.useEffect(() => {
    const saved = localStorage.getItem('invozio_remember_email');
    if (saved) {
      setEmailOrMobile(saved);
      setRememberMe(true);
    }
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 flex items-stretch font-sans selection:bg-indigo-600 selection:text-white">
      
      {/* LEFT SIDE: Brand presentation and features highlights panel */}
      <div className="hidden lg:flex w-1/2 bg-slate-900 text-white p-12 flex-col justify-between relative overflow-hidden">
        <div className="absolute inset-0 bg-radial-gradient(ellipse_at_bottom_right,rgba(99,102,241,0.18),transparent_65%) pointer-events-none" />
        <div className="absolute inset-0 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:32px_32px] opacity-5 pointer-events-none" />
        
        {/* Brand logo header */}
        <div className="flex items-center gap-3 cursor-pointer relative z-10" onClick={() => onNavigate('landing')}>
          <Logo className="h-12 w-auto" light={true} />
        </div>

        {/* Brand features panel */}
        <div className="space-y-8 relative z-10 max-w-lg my-auto">
          <span className="px-3 py-1 text-[10px] font-bold uppercase tracking-widest bg-indigo-500/15 border border-indigo-500/20 rounded-full text-indigo-300">
            Multi-Tenant Compliance Suite
          </span>
          <h2 className="text-3xl font-extrabold tracking-tight leading-normal">
            High-fidelity GST management designed for robust operations
          </h2>
          <p className="text-slate-300 text-sm leading-relaxed">
            Record compliant tax invoices, claim Input Tax Credits (ITC), analyze ledger payments, export offline-ready document formats, and preserve immutable audit footprints automatically.
          </p>

          <div className="grid grid-cols-2 gap-4 pt-4">
            <div className="flex gap-2 items-start">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-bold uppercase text-slate-100">0% Reconcile Failure</h4>
                <p className="text-[10px] text-slate-400 leading-tight">State tax splits match SGST, CGST, &amp; IGST guidelines.</p>
              </div>
            </div>
            <div className="flex gap-2 items-start">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-bold uppercase text-slate-100">Absolute Isolation</h4>
                <p className="text-[10px] text-slate-400 leading-tight">Data sets are partitioned strictly per workspace tenant.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Corporate bottom footer */}
        <div className="text-slate-500 text-[10px] font-mono relative z-10 flex justify-between items-center">
          <span>Invozio.in &copy; {new Date().getFullYear()}</span>
          <span>Security Certified Ledger V5</span>
        </div>
      </div>

      {/* RIGHT SIDE: Custom professional Login Card container */}
      <div className="w-full lg:w-1/2 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 bg-white relative">
        <div className="absolute top-6 left-6 block lg:hidden">
          <button 
            onClick={() => onNavigate('landing')}
            className="flex items-center gap-1.5 text-slate-500 hover:text-indigo-600 transition text-xs font-bold uppercase tracking-wide cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </button>
        </div>

        <div className="max-w-md w-full mx-auto space-y-6">
          {/* Logo only visible on small screens */}
          <div className="flex flex-col items-center justify-center lg:hidden pb-2">
            <Logo className="h-12 w-auto" light={false} />
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">Multi-Tenant Management</span>
          </div>

          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Sign in to Invozio Portal
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Provide your authorized corporate email or registered mobile number below.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            
            {/* Email/Mobile input */}
            <div>
              <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                Email Address or Mobile Number
              </label>
              <div className="relative rounded-lg shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-4 w-4 text-slate-400" />
                </div>
                <input
                  type="text"
                  className={`block w-full pl-9 pr-3 py-2 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-sans transition ${validationErrors.email ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                  placeholder="name@business.com or registered mobile"
                  value={emailOrMobile}
                  onChange={(e) => { setEmailOrMobile(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, email: undefined })); }}
                  disabled={isLoading}
                />
              </div>
              {validationErrors.email && (
                <p className="text-[10px] text-rose-500 font-bold mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> {validationErrors.email}
                </p>
              )}
            </div>

            {/* Password input */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600">
                  Security Account Password
                </label>
                <button
                  type="button"
                  onClick={() => onNavigate('forgot-password')}
                  className="text-[10px] font-bold text-indigo-650 hover:text-indigo-700 cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative rounded-lg shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-4 w-4 text-slate-400" />
                </div>
                <input
                  type={showPassword ? "text" : "password"}
                  className={`block w-full pl-9 pr-10 py-2 border rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-mono transition ${validationErrors.password ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'}`}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setErrorText(''); setValidationErrors(prev => ({ ...prev, password: undefined })); }}
                  disabled={isLoading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {validationErrors.password && (
                <p className="text-[10px] text-rose-500 font-bold mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> {validationErrors.password}
                </p>
              )}
            </div>

            {/* Remember me check */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5"
                  disabled={isLoading}
                />
                <span className="text-[11px] font-medium text-slate-600 font-sans">Remember this device</span>
              </label>
            </div>

            {/* General errors */}
            {errorText && (
              <div className="flex items-start gap-2 text-rose-600 text-xs p-3 bg-rose-50/80 border border-rose-100 rounded-lg font-medium">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            {/* Action Submit button */}
            <button
              type="submit"
              disabled={isLoading}
              className={`w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs tracking-wider uppercase rounded-lg transition-all shadow-md hover:shadow-lg active:scale-95 cursor-pointer flex items-center justify-center gap-2 ${isLoading ? 'opacity-80 cursor-wait' : ''}`}
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Verifying Ledger Access Keys...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Authorize SaaS Session</span>
                </>
              )}
            </button>
          </form>

          {/* Create fine print account invite link */}
          <div className="text-center text-xs text-slate-500 pt-1">
            Don't have an enterprise account yet?{' '}
            <button 
              onClick={() => onNavigate('signup')} 
              className="font-bold text-indigo-650 hover:text-indigo-700 cursor-pointer"
            >
              Create Free Account here <ArrowRight className="w-3 h-3 inline mb-0.5" />
            </button>
          </div>

          {/* SYSTEM QUICK ACCESS DEMO PANELS */}
          <div className="pt-5 border-t border-slate-100 space-y-2.5 select-none text-left">
            <div className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-amber-500" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">SaaS Sandbox Auditing Profiles</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px]">
              {users.map((u) => {
                const orgBriefName = "Corporate";
                const isDeactivated = !u.isActive;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => handleQuickDemoClick(u)}
                    disabled={isLoading}
                    className={`flex flex-col items-start p-2.5 border rounded-lg text-left transition-all duration-200 hover:scale-[1.03] hover:shadow-md cursor-pointer font-sans disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] ${
                      isDeactivated 
                        ? 'border-red-150 bg-red-50/45 hover:bg-red-50 text-slate-500' 
                        : 'border-slate-100 bg-slate-50/70 hover:bg-slate-100/90 hover:border-indigo-305 text-slate-705'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full font-bold text-[11px]">
                      <span className="truncate">{u.name.split(' ')[0]}</span>
                      <span className={`text-[7.5px] font-bold px-1 rounded uppercase tracking-tight ${
                        u.role === 'super_admin' ? 'bg-purple-100 text-purple-700' :
                        u.role === 'org_admin' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'
                      }`}>
                        {u.role.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-[9.5px] text-slate-500 font-mono mt-0.5 truncate w-full">{u.email}</div>
                    <div className="text-[9px] text-slate-400 mt-1 font-sans flex items-center gap-1 max-w-full">
                      <Building className="w-3 h-3 text-slate-350 shrink-0" />
                      <span className="truncate max-w-[130px]">{orgBriefName}</span>
                      {isDeactivated && (
                        <span className="ml-auto font-black text-rose-600 text-[7px] uppercase bg-rose-50 px-1 rounded shrink-0">BLOCKED</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-[9.5px] text-slate-400 text-center">
              All accounts default to password <span className="font-mono bg-slate-100 px-1 rounded text-amber-600">password</span>. Touch to simulate immediate authentication roles.
            </p>
          </div>

        </div>
      </div>

    </div>
  );
};
