/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  Building, 
  Mail, 
  AlertCircle, 
  Info, 
  ArrowLeft,
  CheckCircle2,
  Send,
  LockKeyhole
} from 'lucide-react';
import { SaaSStore } from '../utils/saasStore';
import { Logo } from './LogoSVG';

interface ForgotPasswordPageProps {
  onNavigate: (view: 'landing' | 'login' | 'signup' | 'forgot-password') => void;
}

export const ForgotPasswordPage: React.FC<ForgotPasswordPageProps> = ({ onNavigate }) => {
  const [emailOrMobile, setEmailOrMobile] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [successText, setSuccessText] = useState('');

  const handleResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    setSuccessText('');

    if (!emailOrMobile.trim()) {
      setErrorText('Please enter your registered Email address or Mobile Number.');
      return;
    }

    setIsLoading(true);

    setTimeout(() => {
      const users = SaaSStore.getUsers();
      const userInput = emailOrMobile.trim().toLowerCase();
      
      const matchedUser = users.find(u => 
        u.email.toLowerCase() === userInput || 
        u.mobile === userInput
      );

      if (!matchedUser) {
        setErrorText('No corporate workspace user found matching the provided identity.');
        setIsLoading(false);
        return;
      }

      // Simulate sending secure OTP / password recovery email
      setIsLoading(false);
      setSuccessText(`Password reset link dispatched! An authentication token has been successfully sent to "${emailOrMobile}". Please check your email or SMS inbox.`);
      
      // Save password restore audit trail
      SaaSStore.addAuditLog(
        matchedUser.name,
        matchedUser.role === 'super_admin' ? 'SaaS Core' : 'Assigned Ledger',
        matchedUser.assignedOrgId,
        `Password recovery request logged for "${matchedUser.name}". Simulated token dispatched.`
      );
    }, 1200);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-stretch font-sans selection:bg-indigo-600 selection:text-white">
      
      {/* Left side info branding panel */}
      <div className="hidden lg:flex w-1/2 bg-slate-900 text-white p-12 flex-col justify-between relative overflow-hidden">
        <div className="absolute inset-0 bg-radial-gradient(ellipse_at_bottom_right,rgba(99,102,241,0.18),transparent_65%) pointer-events-none" />
        <div className="absolute inset-0 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:32px_32px] opacity-5 pointer-events-none" />
        
        <div className="flex items-center gap-3 cursor-pointer relative z-10" onClick={() => onNavigate('landing')}>
          <Logo className="h-12 w-auto" light={true} />
        </div>

        <div className="space-y-6 relative z-10 max-w-lg my-auto">
          <span className="px-3 py-1 text-[10px] font-bold uppercase tracking-widest bg-indigo-500/15 border border-indigo-500/20 rounded-full text-indigo-300">
            System Key Restoration
          </span>
          <h2 className="text-3xl font-extrabold tracking-tight leading-normal">
            Regain access to your compliance dashboard securely
          </h2>
          <p className="text-slate-300 text-sm leading-relaxed">
            Invozio.in implements rigorous isolation boundaries. Entering your registered business credentials alerts our simulated notification hub to dispatch a one-time restoration token safely.
          </p>
        </div>

        <div className="text-slate-500 text-[10px] font-mono relative z-10 flex justify-between items-center">
          <span>Invozio.in &copy; {new Date().getFullYear()}</span>
          <span>Access Recovery Suite V5</span>
        </div>
      </div>

      {/* Right side recovery card */}
      <div className="w-full lg:w-1/2 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 bg-white relative">
        <div className="absolute top-6 left-6">
          <button 
            onClick={() => onNavigate('login')}
            className="flex items-center gap-1.5 text-slate-500 hover:text-indigo-600 transition text-xs font-bold uppercase tracking-wide cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Login
          </button>
        </div>

        <div className="max-w-md w-full mx-auto space-y-6">
          {/* Logo only visible on small screens */}
          <div className="flex flex-col items-center justify-center lg:hidden pb-1">
            <Logo className="h-12 w-auto" light={false} />
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mt-1">Multi-Tenant Recovery</span>
          </div>

          <div className="space-y-2">
            <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center mb-1">
              <LockKeyhole className="w-5 h-5" />
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Restore Ledger Access Key
            </h2>
            <p className="text-xs text-slate-500 leading-normal">
              Enter your verified email or mobile number below, and we will dispatch a password reset link to your screen.
            </p>
          </div>

          <form onSubmit={handleResetSubmit} className="space-y-5">
            
            {/* Input field */}
            <div>
              <label className="text-[10px] uppercase font-bold tracking-wider text-slate-600 block mb-1">
                Your Registered Identity (Email / Mobile)
              </label>
              <div className="relative rounded-md shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                </div>
                <input
                  type="text"
                  className="block w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900 font-sans transition"
                  placeholder="e.g. dsadmin@designing.com"
                  value={emailOrMobile}
                  onChange={(e) => { setEmailOrMobile(e.target.value); setErrorText(''); setSuccessText(''); }}
                  disabled={isLoading}
                />
              </div>
            </div>

            {/* Error panel */}
            {errorText && (
              <div className="flex items-start gap-2 text-rose-600 text-xs p-3 bg-rose-50/80 border border-rose-100 rounded-lg font-medium">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            {/* Success panel */}
            {successText && (
              <div className="flex flex-col gap-3 text-emerald-700 text-xs p-4 bg-emerald-50/90 border border-emerald-100 rounded-xl leading-relaxed">
                <div className="flex items-start gap-2 font-bold font-sans">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-500 mt-0.5" />
                  <span>DISPATCH SYSTEM NOTICE COMPLETE</span>
                </div>
                <p className="pl-6 font-medium text-slate-700">{successText}</p>
                <div className="pl-6 flex gap-2 pt-1 font-sans">
                  {/* Since password is local, we can reveal it for Sandbox testing convenience! */}
                  <div className="p-2.5 bg-white border border-slate-200/60 rounded-lg w-full text-slate-600 space-y-1">
                    <div className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">Simulator Information:</div>
                    <div className="text-xs">Password in Local Sandbox Database is: <span className="font-mono font-bold text-amber-600 bg-amber-50 px-1 rounded">password</span></div>
                  </div>
                </div>
              </div>
            )}

            {/* Action buttons */}
            <button
              type="submit"
              disabled={isLoading}
              className={`w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs tracking-wider uppercase rounded-lg transition-all shadow-md hover:shadow-lg active:scale-95 cursor-pointer flex items-center justify-center gap-2 ${isLoading ? 'opacity-80 cursor-wait' : ''}`}
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Checking Vault Core Records...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Send Recovery Token</span>
                </>
              )}
            </button>
          </form>

          {/* Direct back to login */}
          <div className="text-center text-xs text-slate-500">
            Remembered your access credentials?{' '}
            <button 
              onClick={() => onNavigate('login')} 
              className="font-bold text-indigo-650 hover:text-indigo-700 cursor-pointer"
            >
              Sign In to Your Workspace
            </button>
          </div>

        </div>
      </div>

    </div>
  );
};
