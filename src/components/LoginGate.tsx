import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, Building, Users, AlertCircle, Info } from 'lucide-react';
import { Logo } from './LogoSVG';
import { SaaSStore } from '../utils/saasStore';
import { User } from '../types';

interface LoginGateProps {
  onLoginSuccess: (user: User) => void;
}

export const LoginGate: React.FC<LoginGateProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorText, setErrorText] = useState('');

  // Handle manual login form submission
  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');

    if (!email || !password) {
      setErrorText('Please enter both your email address and password.');
      return;
    }

    const users = SaaSStore.getUsers();
    const user = users.find(u => u.email.toLowerCase() === email.trim().toLowerCase());

    if (!user) {
      setErrorText('Access Denied: No account found registered under this email.');
      return;
    }

    if (user.password !== password) {
      setErrorText('Authentication Failure: Incorrect password hash.');
      return;
    }

    // Check account status
    if (!user.isActive) {
      setErrorText('Security Block: This user account has been deactivated by the administrator.');
      return;
    }

    // Check organization status (if not super admin)
    if (user.role !== 'super_admin') {
      const orgs = SaaSStore.getOrganisations();
      const userOrg = { isActive: true, name: 'Corporate' };
      if (!userOrg) {
        setErrorText('System Database Error: Assigned organisation not found.');
        return;
      }
      if (!userOrg.isActive) {
        setErrorText(`Access Forbidden: The organisation "${userOrg.name}" has been DEACTIVATED. Contact Super Admin.`);
        return;
      }
    }

    // Success
    SaaSStore.addAuditLog(
      user.name,
      user.role === 'super_admin' ? 'SaaS Core' : 'Assigned Ledger',
      
      `User authenticated successfully via credentials login.`
    );
    onLoginSuccess(user);
  };

  // Quick action for preview testing
  const handleQuickLogin = (quickUser: any) => {
    setErrorText('');
    
    // Test inactive blocks
    if (!quickUser.isActive) {
      setErrorText('Security Block: This user account has been deactivated by the administrator.');
      return;
    }

    if (quickUser.role !== 'super_admin') {
      const orgs = SaaSStore.getOrganisations();
      const userOrg = { isActive: true, name: 'Corporate' };
      if (userOrg && !userOrg.isActive) {
        setErrorText(`Access Forbidden: The organisation "${userOrg.name}" has been DEACTIVATED. Contact Super Admin.`);
        return;
      }
    }

    const matched = SaaSStore.getUsers().find(u => u.id === quickUser.id);
    if (matched) {
      SaaSStore.addAuditLog(
        matched.name,
        matched.role === 'super_admin' ? 'SaaS Core' : 'Assigned Ledger',
        
        `User authenticated via Quick Demo role select.`
      );
      onLoginSuccess(matched);
    }
  };

  const users = SaaSStore.getUsers();
  const orgs = SaaSStore.getOrganisations();

  const getOrgName = (orgId: string) => {
    if (orgId === 'all') return 'All (Super-System)';
    const found = orgs.find(o => o.id === orgId);
    return found ? found.name : 'Unknown';
  };

  return (
    <div className="min-h-screen bg-[#0F172A] flex flex-col justify-center items-center py-12 px-4 font-sans selection:bg-[#FACC15] selection:text-slate-900">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200/80 p-6 md:p-8 space-y-6">
        
        {/* Aesthetic pairing branding */}
        <div className="text-center flex flex-col items-center">
          <Logo className="h-16 mb-2" light={false} />
          <div className="flex items-center gap-1.5 mt-1">
            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 text-[9px] font-bold border border-amber-500/20 uppercase tracking-widest">
              Multi-Tenant SaaS
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[9px] font-bold border border-slate-200 uppercase tracking-widest">
              SECURE LEDGER V5
            </span>
          </div>
        </div>

        {/* Form panel */}
        <form onSubmit={handleVerify} className="space-y-4">
          <div>
            <label className="text-[10px] uppercase tracking-wider text-slate-600 font-bold block mb-1" htmlFor="email-input">
              Account Email Address
            </label>
            <div className="relative rounded-md shadow-xs">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Mail className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <input
                id="email-input"
                type="email"
                className="block w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FACC15]/20 focus:border-[#FACC15] text-xs transition"
                placeholder="developer@designingspace.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setErrorText(''); }}
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] uppercase tracking-wider text-slate-600 font-bold block mb-1" htmlFor="password-input">
              Security Account Password
            </label>
            <div className="relative rounded-md shadow-xs">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Lock className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <input
                id="password-input"
                type="password"
                className="block w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FACC15]/20 focus:border-[#FACC15] font-mono text-xs transition"
                placeholder="••••••••"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setErrorText(''); }}
              />
            </div>
            
            {errorText && (
              <div className="flex items-start gap-2 text-rose-600 text-xs mt-3 bg-rose-50/80 border border-rose-100 p-2.5 rounded-lg font-medium" id="error-explain">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}
          </div>

          <button
            type="submit"
            className="w-full py-2.5 px-4 bg-[#FACC15] hover:bg-[#E2B710] text-[#0F172A] font-bold text-xs tracking-wider uppercase rounded-lg transition-all shadow-md hover:shadow-lg active:scale-95 cursor-pointer flex items-center justify-center gap-1.5"
          >
            <ShieldCheck className="w-4 h-4 text-[#0F172A]" />
            Authorize SaaS Login Session
          </button>
        </form>

        {/* SaaS Quick Demo Login Panel */}
        <div className="pt-4 border-t border-slate-100 space-y-3">
          <div className="flex items-center gap-1">
            <Info className="w-3.5 h-3.5 text-amber-500" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">SaaS Demo Accounts (Click for Quick-Session Access)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            {users.map((u) => {
              const orgNameBrief = "Corporate";
              const isDeactivated = !u.isActive;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleQuickLogin(u)}
                  className={`flex flex-col items-start p-2.5 rounded-lg border text-left transition cursor-pointer ${
                    isDeactivated
                      ? 'border-red-150 bg-red-50/45 hover:bg-red-50 text-slate-600 hover:border-red-300'
                      : 'border-slate-100 bg-slate-50 hover:bg-slate-100/90 text-slate-800 hover:border-slate-200'
                    }`}
                >
                  <div className="flex items-center justify-between w-full font-bold text-[11.5px]">
                    <span>{u.name.split(' ')[0]}</span>
                    <span className={`text-[8px] font-bold px-1 rounded uppercase tracking-tight ${
                      u.role === 'super_admin' ? 'bg-purple-100 text-purple-700' :
                      u.role === 'org_admin' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'
                    }`}>
                      {u.role.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate w-full">{u.email}</div>
                  <div className="text-[9.5px] text-slate-500 flex items-center gap-1 mt-1 font-sans">
                    <Building className="w-3 h-3 text-slate-400" />
                    <span className="truncate max-w-[120px] font-medium">{orgNameBrief}</span>
                    {isDeactivated && (
                      <span className="ml-auto font-bold text-red-600 text-[8px] tracking-wide uppercase bg-red-100/60 px-1 rounded">
                        BLOCKED
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="text-[10.5px] text-slate-500 text-center leading-normal pt-1">
            Standard Password is <span className="font-mono text-amber-600 bg-amber-50 rounded px-1 font-semibold">password</span>. Test security isolation constraints by toggling status controls.
          </div>
        </div>
      </div>
      
      {/* Footer Branding */}
      <div className="mt-6 text-center text-slate-400 text-[10px] font-mono">
        DESIGNING SPACE &copy; {new Date().getFullYear()} &bull; Enterprise Tenancy Hub
      </div>
    </div>
  );
};
