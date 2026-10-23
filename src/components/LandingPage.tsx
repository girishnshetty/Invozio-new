/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { 
  ArrowRight, 
  Check, 
  Menu, 
  X, 
  Sparkles, 
  Layers, 
  TrendingUp, 
  FileCheck, 
  HelpCircle, 
  Github, 
  Coins, 
  ShieldCheck, 
  Users, 
  PlusCircle, 
  Receipt, 
  Landmark, 
  ClipboardList, 
  UserCheck, 
  AlertCircle,
  FileText,
  BarChart3,
  CheckCircle2,
  PhoneCall,
  Mail,
  MapPin,
  ChevronDown
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Logo } from './LogoSVG';

interface LandingPageProps {
  onNavigate: (view: 'landing' | 'login' | 'signup' | 'forgot-password' | 'client-portal', plan?: 'basic' | 'advanced' | 'enterprise') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeFaq, setActiveFaq] = useState<number | null>(null);

  // Interactive Indian GST Calculator State
  const [calcAmount, setCalcAmount] = useState<string>('50000');
  const [calcGstRate, setCalcGstRate] = useState<number>(18);
  const [calcIsInclusive, setCalcIsInclusive] = useState<boolean>(false);
  const [calcIsInterstate, setCalcIsInterstate] = useState<boolean>(false);
  const [calcInputItc, setCalcInputItc] = useState<string>('3000');

  const parsedAmount = useMemo(() => {
    const val = parseFloat(calcAmount);
    return isNaN(val) ? 0 : val;
  }, [calcAmount]);

  const parsedInputItc = useMemo(() => {
    const val = parseFloat(calcInputItc);
    return isNaN(val) ? 0 : val;
  }, [calcInputItc]);

  const calcOutputGst = useMemo(() => {
    if (calcIsInclusive) {
      const baseValue = parsedAmount / (1 + calcGstRate / 100);
      return Math.round(parsedAmount - baseValue);
    } else {
      return Math.round(parsedAmount * (calcGstRate / 100));
    }
  }, [parsedAmount, calcGstRate, calcIsInclusive]);

  const calcBaseAmount = useMemo(() => {
    if (calcIsInclusive) {
      return Math.round(parsedAmount - calcOutputGst);
    } else {
      return parsedAmount;
    }
  }, [parsedAmount, calcOutputGst, calcIsInclusive]);

  const calcTotalAmount = useMemo(() => {
    if (calcIsInclusive) {
      return parsedAmount;
    } else {
      return parsedAmount + calcOutputGst;
    }
  }, [parsedAmount, calcOutputGst, calcIsInclusive]);

  const calcCGST = useMemo(() => calcIsInterstate ? 0 : Math.round(calcOutputGst / 2), [calcOutputGst, calcIsInterstate]);
  const calcSGST = useMemo(() => calcIsInterstate ? 0 : Math.round(calcOutputGst / 2), [calcOutputGst, calcIsInterstate]);
  const calcIGST = useMemo(() => calcIsInterstate ? calcOutputGst : 0, [calcOutputGst, calcIsInterstate]);

  const calcNetPayable = useMemo(() => {
    return Math.max(0, calcOutputGst - parsedInputItc);
  }, [calcOutputGst, parsedInputItc]);

  const calcExcessItc = useMemo(() => {
    return Math.max(0, parsedInputItc - calcOutputGst);
  }, [calcOutputGst, parsedInputItc]);

  // Smooth scroll helper
  const scrollToId = (id: string) => {
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const faqData = [
    {
      q: "What is Invozio?",
      a: "Invozio.in is an intelligent multi-tenant SaaS application designed specifically for Indian SMEs, contractors, and growing businesses. It simplifies GST invoice creation, tracks input-output taxes, manages purchases, logs client workflows, and computes final GST payables in a secure visual dashboard."
    },
    {
      q: "Can I create GST invoices?",
      a: "Absolutely. Invozio facilitates compliant GST-ready tax invoicing, custom receipts, and purchase orders. It automatically splits local SGST/CGST or inter-state IGST, logs itemized HSN/SAC directory data, converts decimals into fully translated legal text strings, and embeds dynamic UPI payment codes."
    },
    {
      q: "Can I track GST payable?",
      a: "Yes. Invozio's core ledger engine dynamically calculates your Net GST Liability. By capturing 'Output GST' from sales tax invoices and 'Input GST' from purchase invoices, it automatically reconciles taxes, showing exactly what is payable to the government for any selected financial month."
    },
    {
      q: "Can I upload purchase invoices?",
      a: "Yes. You can record purchase invoices inside the application to preserve evidence of paid taxes. This captures your Input Tax Credit (ITC) automatically, feeding directly into the real-time GST computation ledger."
    },
    {
      q: "Can I manage customers and products?",
      a: "Yes. Invozio includes deep customer profile card directories and a product master index. Save standard tax tiers (0%, 5%, 12%, 18%, 28%), standard pricing, and state codes to automate error-free invoicing."
    },
    {
      q: "Can multiple users access the software?",
      a: "Yes. With role-based authorization controls, you can invite administrators, manager approvals, billing specialists, and auditors. This partitions access permissions while preserving absolute accounting fidelity."
    },
    {
      q: "Is my data secure?",
      a: "Security is our highest priority. Invozio applies strict local database encryption, isolation boundaries across platform tenants, and records a cryptographically resilient immutable audit log of all system changes for complete verification."
    },
    {
      q: "Can I export invoices and reports?",
      a: "Yes. Every record, document, and report can be generated as an offline-compliant HTML system document, printed directly in A4 with ink-saving layout settings, or exported as a clean structured JSON file for your tax accountant."
    }
  ];

  return (
    <div className="page-wrapper min-h-screen w-full bg-slate-50 text-slate-800 font-sans selection:bg-indigo-600 selection:text-white overflow-x-hidden antialiased">
      
      {/* 1. Header / Navbar */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16 sm:h-20">
            {/* Logo on Left */}
            <div className="flex items-center gap-2 cursor-pointer" onClick={() => scrollToId('home')}>
              <Logo className="h-10 md:h-12 w-auto" light={false} />
            </div>

            {/* Navigation links (Desktop) */}
            <nav className="hidden md:flex space-x-1 lg:space-x-2 text-sm font-bold text-slate-600">
              <button onClick={() => scrollToId('home')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">Home</button>
              <button onClick={() => scrollToId('features')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">Features</button>
              <button onClick={() => scrollToId('gst-billing')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">GST Billing</button>
              <button onClick={() => scrollToId('gst-calculator')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">GST Calculator</button>
              <button onClick={() => scrollToId('reports')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">Reports</button>
              <button onClick={() => scrollToId('pricing')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">Pricing</button>
              <button onClick={() => scrollToId('faq')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">FAQ</button>
              <button onClick={() => scrollToId('contact')} className="px-3 py-2 rounded-xl hover:text-indigo-600 hover:bg-indigo-50/50 transition-all duration-200 hover:scale-[1.04] active:scale-95 cursor-pointer">Contact</button>
            </nav>

            {/* Buttons on Right */}
            <div className="hidden md:flex items-center gap-3">
              <button 
                onClick={() => onNavigate('client-portal')}
                className="px-4 py-2 text-xs font-bold text-purple-600 border border-purple-200 hover:bg-purple-50 rounded-xl transition duration-200 cursor-pointer"
              >
                Client Portal
              </button>
              <button 
                onClick={() => onNavigate('login')}
                className="px-4 py-2 text-sm font-bold text-slate-700 hover:text-indigo-600 transition cursor-pointer"
              >
                Login
              </button>
              <button 
                onClick={() => onNavigate('signup')}
                className="px-5 py-2.5 bg-indigo-600 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-md hover:bg-indigo-700 hover:shadow-lg transition cursor-pointer active:scale-95"
              >
                Create Account
              </button>
            </div>

            {/* Mobile menu button */}
            <div className="md:hidden">
              <button 
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-2 text-slate-500 hover:text-indigo-600 focus:outline-none cursor-pointer"
              >
                {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="md:hidden border-t border-slate-200 bg-white overflow-hidden"
            >
              <div className="px-4 pt-2 pb-6 space-y-2 flex flex-col font-medium text-slate-700">
                <button onClick={() => scrollToId('home')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">Home</button>
                <button onClick={() => scrollToId('features')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">Features</button>
                <button onClick={() => scrollToId('gst-billing')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">GST Billing</button>
                <button onClick={() => scrollToId('gst-calculator')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">GST Calculator</button>
                <button onClick={() => scrollToId('reports')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">Reports</button>
                <button onClick={() => scrollToId('pricing')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">Pricing</button>
                <button onClick={() => scrollToId('faq')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">FAQ</button>
                <button onClick={() => scrollToId('contact')} className="text-left py-2.5 border-b border-slate-50 hover:text-indigo-600 transition">Contact</button>
                <div className="pt-4 flex flex-col gap-3">
                  <button 
                    onClick={() => onNavigate('client-portal')}
                    className="w-full py-2.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-xl font-bold text-center uppercase tracking-wider text-xs"
                  >
                    Client Portal
                  </button>
                  <button 
                    onClick={() => onNavigate('login')}
                    className="w-full py-2.5 border border-slate-200 rounded-xl font-bold bg-slate-50 text-slate-700 text-center uppercase tracking-wider text-xs"
                  >
                    Login
                  </button>
                  <button 
                    onClick={() => onNavigate('signup')}
                    className="w-full py-2.5 bg-indigo-600 text-white rounded-xl font-bold text-center uppercase tracking-wider text-xs"
                  >
                    Create Account
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* 2. Hero Section */}
      <section id="home" className="relative pt-12 pb-20 md:py-28 bg-linear-to-b from-indigo-50/60 via-slate-50 to-white overflow-hidden">
        {/* Subtle grid pattern background */}
        <div className="absolute inset-0 bg-[radial-gradient(#6366f1_1px,transparent_1px)] [background-size:24px_24px] opacity-10 pointer-events-none" />
        
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            
            {/* Hero text Left */}
            <div className="lg:col-span-6 space-y-6 text-center lg:text-left">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 border border-indigo-100 rounded-full text-indigo-700 text-xs font-bold uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                Made for Indian Growing Businesses
              </span>
              <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-slate-900 tracking-tight leading-tight">
                Smart GST Billing &amp; Business Invoice Software <br className="hidden sm:inline" />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-indigo-800">
                  for Growing Businesses
                </span>
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl mx-auto lg:mx-0">
                Create GST invoices, track purchases, manage payments, monitor GST payable, and view business reports from one powerful dashboard.
              </p>
              
              <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3">
                <button 
                  onClick={() => onNavigate('signup')}
                  className="w-full sm:w-auto px-8 py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-lg hover:shadow-indigo-500/20 hover:scale-[1.02] transition active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                >
                  Get Started Free
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button 
                  onClick={() => onNavigate('login')}
                  className="w-full sm:w-auto px-8 py-3.5 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-bold uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center justify-center gap-2"
                >
                  Login to Portal
                </button>
              </div>
            </div>

            {/* Right side Mockup Container */}
            <div className="lg:col-span-6">
              <div className="relative p-2 bg-slate-900/10 rounded-2xl border border-white/40 shadow-2xl backdrop-blur-xs transition-all duration-300 hover:shadow-indigo-500/10 hover:scale-[1.015] hover:border-indigo-200">
                {/* Visual application header bar */}
                <div className="absolute top-4 left-4 right-4 h-4 flex items-center gap-1.5 z-20">
                  <div className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  <div className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  <span className="text-[9px] text-slate-400 font-mono ml-2">invozio.in/dashboard</span>
                </div>
                
                {/* Mini mockup interface block */}
                <div className="bg-slate-900 rounded-xl pt-10 pb-6 px-4 md:px-6 text-white space-y-4 relative overflow-hidden">
                  <div className="absolute -right-12 -top-12 w-48 h-48 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />
                  
                  {/* Mock Navbar */}
                  <div className="flex items-center justify-between pb-3 border-b border-white/5">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 bg-indigo-600 rounded flex items-center justify-center text-xs font-black">I</div>
                      <span className="text-xs font-bold font-mono tracking-tight">Invozio Platform</span>
                    </div>
                    <div className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[8px] font-bold uppercase tracking-wider">
                      GST Registered
                    </div>
                  </div>

                  {/* Summary grid replica */}
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    <div className="p-3 bg-white/5 rounded-xl border border-white/10 flex flex-col">
                      <span className="text-[9px] text-slate-400 font-medium uppercase tracking-wider">Total Sales</span>
                      <span className="text-base font-bold font-mono mt-1 text-emerald-400">₹14,85,600</span>
                      <span className="text-[8px] text-emerald-400/80 font-medium mt-1">▲ CGST/SGST Included</span>
                    </div>
                    <div className="p-3 bg-white/5 rounded-xl border border-white/10 flex flex-col">
                      <span className="text-[9px] text-slate-400 font-medium uppercase tracking-wider">Total Purchases</span>
                      <span className="text-base font-bold font-mono mt-1 text-slate-100">₹4,22,500</span>
                      <span className="text-[8px] text-slate-400 font-medium mt-1">Reclaimed via ITC</span>
                    </div>
                    <div className="p-3 bg-white/5 rounded-xl border border-white/10 flex flex-col col-span-2 md:col-span-1">
                      <span className="text-[9px] text-slate-400 font-medium uppercase tracking-wider text-indigo-300">GST Payable Net</span>
                      <span className="text-base font-bold font-mono mt-1 text-indigo-400">₹1,91,358</span>
                      <span className="text-[8px] text-indigo-400/80 font-medium mt-1">To Govt of India</span>
                    </div>
                  </div>

                  {/* Visual flowchart list item mockup */}
                  <div className="p-3 bg-white/5 rounded-xl border border-white/10 space-y-2">
                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold border-b border-white/5 pb-1.5">
                      <span>Recent GST Invoice Logs</span>
                      <span className="text-indigo-400 cursor-pointer">View active list</span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300 font-mono">#INV-2026-042</span>
                        <span className="text-slate-100 font-semibold">Ofneeds Consultancy</span>
                        <span className="text-[#FACC15] font-bold font-mono">₹1,18,000</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300 font-mono">#INV-2026-041</span>
                        <span className="text-slate-100 font-semibold">SM Enterprises Ltd</span>
                        <span className="text-[#FACC15] font-bold font-mono">₹2,36,000</span>
                      </div>
                    </div>
                  </div>

                  {/* Aesthetic visual graphics (mini chart element) */}
                  <div className="flex items-center gap-2 pt-1 text-[10px] text-slate-400">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Dynamic GST reconciliation matches ledger requirements</span>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* 3. Trust / Highlight Section */}
      <section className="py-12 bg-white border-y border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-8">
            <h2 className="text-[10px] uppercase font-extrabold tracking-widest text-indigo-600">Enterprise Standards Made Scalable</h2>
            <p className="text-slate-500 text-xs mt-1">Engineered for accuracy, legal compliance, and operational speed</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            
            <div className="p-5 rounded-2xl bg-slate-50 hover:bg-slate-100/80 hover:-translate-y-1 hover:shadow-md transition duration-300 border border-slate-100">
              <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center mb-4">
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide mb-1.5">GST-ready Invoicing</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Automatically generate valid tax invoices split cleanly by local CGST/SGST or IGST depending on the place of supply.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 hover:bg-slate-100/80 hover:-translate-y-1 hover:shadow-md transition duration-300 border border-slate-100">
              <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center mb-4">
                <FileCheck className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide mb-1.5">Purchase Invoice Tracker</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Log and record input vendor receipts to correctly capture tax-deductible purchases and claiming Input Tax Credits (ITC).
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 hover:bg-slate-100/80 hover:-translate-y-1 hover:shadow-md transition duration-300 border border-slate-100">
              <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center mb-4">
                <Receipt className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide mb-1.5">Payments &amp; Receipts</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Authorize client receipts, reconcile outstanding payment balances, and match incoming sales logs instantly to payments.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 hover:bg-slate-100/80 hover:-translate-y-1 hover:shadow-md transition duration-300 border border-slate-100">
              <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center mb-4">
                <ClipboardList className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide mb-1.5">Reports &amp; Audit Logs</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Run deep financial summaries with automated, immutable audit trails tracking user access and state updates for transparency.
              </p>
            </div>

          </div>
        </div>
      </section>

      {/* 4. Features Section */}
      <section id="features" className="py-20 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-xs font-bold uppercase tracking-widest text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-100">Modules Core Overview</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-1000 tracking-tight mt-3">
              One Subscription. All Essential Billing Modules.
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-2">
              Everything required to run an enterprise-compliant accounting ledger, built for high structural performance.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            
            {/* Feature 1 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">GST Invoice Creation</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Create professional GST invoices with customer, product, tax, discount, and payment details. Supports custom prefixes and dynamic A4 high-fidelity prints.
              </p>
            </div>

            {/* Feature 2 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <Receipt className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">Purchase Invoice Management</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Upload and manage purchase invoices to track input GST. This captures all deductible trade business expenditures to maximize tax savings safely.
              </p>
            </div>

            {/* Feature 3 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <Coins className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">GST Payable Tracking</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Automatically calculate GST payable to government by comparing output GST collected from sales and input GST paid on purchase transactions.
              </p>
            </div>

            {/* Feature 4 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <Landmark className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">Receipts &amp; Payments</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Record received payments and track pending dues. Automatically map transactions to corresponding clients or open status balances dynamically.
              </p>
            </div>

            {/* Feature 5 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">Customer Management</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Store customer details, GST numbers, billing addresses, and transaction history. Includes full-text dynamic search of contacts, emails, and GSTINs.
              </p>
            </div>

            {/* Feature 6 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <PlusCircle className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">Products &amp; Services</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Maintain product and service master data with pricing, HSN/SAC, and GST percentage codes to expedite regular checkout operations.
              </p>
            </div>

            {/* Feature 7 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <BarChart3 className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">Reports Dashboard</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                View sales, purchases, GST summary, pending payments, and overall monthly business performance represented in high-contrast visualizer screens.
              </p>
            </div>

            {/* Feature 8 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <ClipboardList className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">Audit Logs</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Track important user actions, credit/debit updates, changes, and organization toggles for complete absolute internal platform transparency.
              </p>
            </div>

            {/* Feature 9 */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 space-y-3 transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-indigo-300 hover:bg-slate-50/20 cursor-pointer">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <UserCheck className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">User &amp; Role Management</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Invite staff billing operators, managers, or auditors and safely control their permissions. Includes dedicated multi-tenant Super Admin controllers.
              </p>
            </div>

          </div>
        </div>
      </section>

      {/* 5. GST Workflow Section */}
      <section id="gst-billing" className="py-20 bg-slate-900 text-white relative overflow-hidden">
        <div className="absolute inset-0 bg-radial-gradient(ellipse_at_center,rgba(99,102,241,0.15),transparent_60%) pointer-events-none" />
        
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 text-center">
          
          <div className="max-w-3xl mx-auto mb-16">
            <span className="text-xs font-bold uppercase tracking-widest text-[#FACC15] bg-[#FACC15]/10 px-3 py-1 rounded-full border border-[#FACC15]/20">Smart Taxes Reconciliation</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-3">
              How GST Liability is Solved inside Invozio
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-2 max-w-xl mx-auto">
              Invozio.in maps your output and input tax workflows to give you complete, error-free visibility into tax compliance liabilities.
            </p>
          </div>

          {/* Visual flow chart step list */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-5 text-center items-stretch justify-center">
            
            <motion.div 
              whileHover={{ scale: 1.02, y: -4 }}
              className="p-5 bg-white/5 rounded-2xl border border-white/10 flex flex-col items-center text-center justify-start hover:bg-white/8 transition duration-300 h-full"
            >
              <span className="w-9 h-9 rounded-full bg-indigo-600/40 text-[#FACC15] font-extrabold text-xs flex items-center justify-center mb-3.5 border border-indigo-400/40 shadow-inner">1</span>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-100 min-h-[32px] flex items-center justify-center mt-1">Sales Invoice Created</span>
              <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">Dynamic local or state tax splits are calculated on sales.</p>
            </motion.div>

            <motion.div 
              whileHover={{ scale: 1.02, y: -4 }}
              className="p-5 bg-white/5 rounded-2xl border border-white/10 flex flex-col items-center text-center justify-start hover:bg-white/8 transition duration-300 h-full"
            >
              <span className="w-9 h-9 rounded-full bg-indigo-600/40 text-[#FACC15] font-extrabold text-xs flex items-center justify-center mb-3.5 border border-indigo-400/40 shadow-inner">2</span>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-100 min-h-[32px] flex items-center justify-center mt-1">Output GST Collected</span>
              <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">Calculates total tax collected dynamically across month orders.</p>
            </motion.div>

            <motion.div 
              whileHover={{ scale: 1.02, y: -4 }}
              className="p-5 bg-white/5 rounded-2xl border border-white/10 flex flex-col items-center text-center justify-start hover:bg-white/8 transition duration-300 h-full"
            >
              <span className="w-9 h-9 rounded-full bg-indigo-600/40 text-[#FACC15] font-extrabold text-xs flex items-center justify-center mb-3.5 border border-indigo-400/40 shadow-inner">3</span>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-100 min-h-[32px] flex items-center justify-center mt-1">Purchase Uploaded</span>
              <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">Vendor business spending slips are scanned and loaded.</p>
            </motion.div>

            <motion.div 
              whileHover={{ scale: 1.02, y: -4 }}
              className="p-5 bg-white/5 rounded-2xl border border-white/10 flex flex-col items-center text-center justify-start hover:bg-white/8 transition duration-300 h-full"
            >
              <span className="w-9 h-9 rounded-full bg-indigo-600/40 text-[#FACC15] font-extrabold text-xs flex items-center justify-center mb-3.5 border border-indigo-400/40 shadow-inner">4</span>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-100 min-h-[32px] flex items-center justify-center mt-1">Input GST Captured</span>
              <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">Taxes paid on vendor logistics are added to Input Tax Credits.</p>
            </motion.div>

            <motion.div 
              whileHover={{ scale: 1.02, y: -4 }}
              className="p-5 bg-white/5 rounded-2xl border border-white/10 flex flex-col items-center text-center justify-start hover:bg-white/8 transition duration-300 h-full"
            >
              <span className="w-9 h-9 rounded-full bg-indigo-600/40 text-[#FACC15] font-extrabold text-xs flex items-center justify-center mb-3.5 border border-indigo-400/40 shadow-inner">5</span>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-100 min-h-[32px] flex items-center justify-center mt-1">GST Payable Solved</span>
              <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">Instantly reconcile output minus input taxes due dynamically.</p>
            </motion.div>

            <motion.div 
              whileHover={{ scale: 1.02, y: -4 }}
              className="p-5 bg-white/5 rounded-2xl border border-white/10 flex flex-col items-center text-center justify-start hover:bg-white/8 transition duration-300 h-full"
            >
              <span className="w-9 h-9 rounded-full bg-indigo-600/40 text-[#FACC15] font-extrabold text-xs flex items-center justify-center mb-3.5 border border-indigo-400/40 shadow-inner">6</span>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-100 min-h-[32px] flex items-center justify-center mt-1">Reports Generated</span>
              <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">High-fidelity summaries exported for compliant filing fast.</p>
            </motion.div>

          </div>

          <div className="mt-12 max-w-2xl mx-auto p-6 bg-white/5 border border-white/10 rounded-2xl text-center">
            <h4 className="text-[#FACC15] text-xs uppercase font-extrabold tracking-wider">The Compliance Solution</h4>
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
              “Invozio helps businesses clearly identify how much GST was collected, how much GST was already paid on purchases, and how much is payable to the government.”
            </p>
          </div>

        </div>
      </section>

      {/* 5.5 Interactive Indian GST Calculator Section */}
      <section id="gst-calculator" className="py-20 bg-slate-50 border-t border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-12">
            <span className="text-xs font-bold uppercase tracking-widest text-[#2563eb] bg-[#2563eb]/10 px-3 py-1 rounded-full border border-[#2563eb]/20">
              Live Compliance Utility
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-3">
              Interactive Indian GST Calculator
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-2">
              Calculate output GST, estimate your Input Tax Credit (ITC) reclaim, and see your final net tax payable instantly.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            
            {/* Left Controls Column */}
            <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6 flex flex-col justify-between">
              
              <div className="space-y-5">
                {/* 1. Transaction Amount */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Transaction Base Value (₹)
                    </label>
                    <span className="text-xs font-semibold text-[#2563eb] font-mono">
                      ₹{parsedAmount.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-slate-400 font-bold text-sm">₹</span>
                    <input 
                      type="text" 
                      value={calcAmount} 
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                        setCalcAmount(cleaned);
                      }}
                      placeholder="0"
                      className="w-full pl-8 pr-4 py-2 text-sm font-semibold rounded-xl border border-slate-200 focus:outline-hidden focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 transition font-mono text-slate-800 bg-slate-50/50"
                    />
                  </div>
                  {/* Preset Buttons */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {['10000', '25000', '50000', '100000', '250000'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCalcAmount(preset)}
                        className={`px-3 py-1 rounded-lg text-[10px] font-bold font-mono transition border ${
                          calcAmount === preset
                            ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                            : 'bg-white border-slate-200 hover:border-slate-350 text-slate-600'
                        }`}
                      >
                        ₹{parseInt(preset).toLocaleString('en-IN')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Slabs Buttons */}
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
                    GST Rate Slabs (%)
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[5, 12, 18, 28].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setCalcGstRate(rate)}
                        className={`py-2 px-3 text-center font-bold font-mono text-xs uppercase tracking-wide border rounded-xl transition ${
                          calcGstRate === rate
                            ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-355'
                        }`}
                      >
                        {rate}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3. Inclusive/Exclusive and interstate selections */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Inclusive / Exclusive Tag Group */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
                      Tax Valuation Type
                    </span>
                    <div className="flex border border-slate-200 rounded-xl overflow-hidden bg-slate-50 p-1 font-sans text-xs">
                      <button
                        type="button"
                        onClick={() => setCalcIsInclusive(false)}
                        className={`flex-1 py-1.5 text-center font-bold rounded-lg transition ${
                          !calcIsInclusive 
                            ? 'bg-white text-indigo-700 shadow-xs border border-slate-100' 
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Exclusive
                      </button>
                      <button
                        type="button"
                        onClick={() => setCalcIsInclusive(true)}
                        className={`flex-1 py-1.5 text-center font-bold rounded-lg transition ${
                          calcIsInclusive 
                            ? 'bg-white text-indigo-700 shadow-xs border border-slate-100' 
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Inclusive
                      </button>
                    </div>
                  </div>

                  {/* Supply Location */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
                      Location / Supply State
                    </span>
                    <div className="flex border border-slate-200 rounded-xl overflow-hidden bg-slate-50 p-1 font-sans text-xs">
                      <button
                        type="button"
                        onClick={() => setCalcIsInterstate(false)}
                        className={`flex-1 py-1.5 text-center font-bold rounded-lg transition ${
                          !calcIsInterstate 
                            ? 'bg-white text-indigo-700 shadow-xs border border-slate-100' 
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Intra-State (CGST+SGST)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCalcIsInterstate(true)}
                        className={`flex-1 py-1.5 text-center font-bold rounded-lg transition ${
                          calcIsInterstate 
                            ? 'bg-white text-indigo-700 shadow-xs border border-slate-100' 
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Inter-State (IGST)
                      </button>
                    </div>
                  </div>
                </div>

                {/* 4. Input Tax Credit paid on Purchases */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1">
                      Input tax credit paid on Purchases (₹)
                      <span className="text-[9px] lowercase bg-indigo-50 border border-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded-full font-sans">itc</span>
                    </label>
                    <span className="text-xs font-semibold text-emerald-650 font-mono">
                      ₹{parsedInputItc.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-slate-400 font-bold text-sm">₹</span>
                    <input 
                      type="text" 
                      value={calcInputItc} 
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                        setCalcInputItc(cleaned);
                      }}
                      placeholder="0"
                      className="w-full pl-8 pr-4 py-2 text-sm font-semibold rounded-xl border border-slate-200 focus:outline-hidden focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 transition font-mono text-slate-800 bg-slate-50/50"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 leading-normal">
                    This is the GST you already paid to vendors on your business raw materials or services. Invozio subtracts this to determine your net liability.
                  </p>
                </div>
              </div>

              {/* CTA Info Row */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1 text-[10px]">
                  <HelpCircle className="w-3.5 h-3.5 text-indigo-500" />
                  Formula regulated by the GST Act of India
                </span>
                <span className="font-bold text-indigo-600 font-sans">
                  Output tax minus Claim Credit
                </span>
              </div>

            </div>

            {/* Right Interactive Computation Audit Sheet */}
            <div className="lg:col-span-5 bg-slate-900 text-white p-6 rounded-2xl border border-slate-850 flex flex-col justify-between relative overflow-hidden shadow-xl">
              <div className="absolute -right-24 -top-24 w-48 h-48 bg-indigo-600/10 rounded-full blur-2xl pointer-events-none" />
              
              <div className="space-y-4 relative z-10">
                <div className="flex items-center justify-between border-b border-white/5 pb-3">
                  <div className="flex items-center gap-1.5 flex-1">
                    <div className="w-2.5 h-2.5 bg-emerald-400 rounded-full animate-pulse" />
                    <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-[#FACC15]">
                      Compliance Sheet Estimation
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 uppercase">
                    FY 2026-27
                  </span>
                </div>

                {/* Math Logic Visualization Header */}
                <div className="bg-white/5 px-3 py-2.5 rounded-xl border border-white/5 text-center space-y-1 select-none">
                  <span className="text-[8px] font-bold text-indigo-300 uppercase tracking-widest block leading-none">
                    Regulatory Formula
                  </span>
                  <div className="font-mono text-[11px] font-semibold text-[#FACC15] uppercase tracking-tight">
                    Net GST Payable = Output collected - Input claiming
                  </div>
                </div>

                {/* Computational list block */}
                <div className="space-y-3 divide-y divide-white/5 pt-1 font-sans text-xs text-slate-300">
                  
                  {/* Base Taxable Value */}
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-slate-400">Taxable Net Value</span>
                    <span className="font-mono font-bold text-white">
                      ₹{calcBaseAmount.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {/* output collected tax */}
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-indigo-300">
                      Output Collected GST ({calcGstRate}%)
                    </span>
                    <span className="font-mono font-bold text-white">
                      ₹{calcOutputGst.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {/* Tax splits breakdown */}
                  <div className="bg-white/5 rounded-xl p-2.5 space-y-1.5 border border-white/[0.04] text-[11px]">
                    {!calcIsInterstate ? (
                      <>
                        <div className="flex justify-between items-center text-slate-400">
                          <span>Central tax (CGST 50% split)</span>
                          <span className="font-mono">₹{calcCGST.toLocaleString('en-IN')}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-400">
                          <span>State tax (SGST 50% split)</span>
                          <span className="font-mono">₹{calcSGST.toLocaleString('en-IN')}</span>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between items-center text-indigo-300">
                        <span>Inter-state Integrated tax (IGST)</span>
                        <span className="font-mono">₹{calcIGST.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                  </div>

                  {/* Gross Billing Amount */}
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-slate-400">Gross Invoice Value</span>
                    <span className="font-mono font-bold text-[#FACC15]">
                      ₹{calcTotalAmount.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {/* Input Credit reclaim credit */}
                  <div className="flex justify-between items-center pt-2 text-emerald-400">
                    <span className="text-emerald-405/95 flex items-center gap-1">
                      Less Input Tax Credit (ITC)
                    </span>
                    <span className="font-mono font-black">
                      -₹{parsedInputItc.toLocaleString('en-IN')}
                    </span>
                  </div>

                </div>
              </div>

              {/* Net Payable Final Badge block */}
              <div className="mt-6 p-4 rounded-xl relative z-10 bg-[#FACC15]/10 border border-[#FACC15]/25 space-y-3">
                {calcNetPayable > 0 ? (
                  <>
                    <div className="flex justify-between items-center">
                      <div className="flex flex-col text-left">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#FACC15] leading-none">
                          Net GST Liability
                        </span>
                        <span className="text-[9px] text-slate-400 font-sans mt-1">
                          Payable to Government of India
                        </span>
                      </div>
                      <span className="text-lg font-black font-mono text-[#FACC15]">
                        ₹{calcNetPayable.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between items-center">
                      <div className="flex flex-col text-left">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400 leading-none">
                          Carry Forward ITC
                        </span>
                        <span className="text-[9px] text-slate-400 font-sans mt-1">
                          Tax Credit Balance in Ledger
                        </span>
                      </div>
                      <span className="text-lg font-black font-mono text-emerald-400">
                        ₹{calcExcessItc.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </>
                )}

                {/* Short message explanation */}
                <p className="text-[10px] text-slate-300 leading-relaxed font-sans border-t border-white/5 pt-2 select-none">
                  {calcNetPayable > 0 
                    ? `Reconciliation successfully computes output of ₹${calcOutputGst.toLocaleString('en-IN')} minus claiming ITC of ₹${parsedInputItc.toLocaleString('en-IN')}, leaving a net of ₹${calcNetPayable.toLocaleString('en-IN')} payable.`
                    : `No net tax is currently payable to government! Your purchase Input tax of ₹${parsedInputItc.toLocaleString('en-IN')} fully offsets output tax of ₹${calcOutputGst.toLocaleString('en-IN')}, holding a refund/credit of ₹${calcExcessItc.toLocaleString('en-IN')}.`
                  }
                </p>
              </div>

              <div className="pt-4 flex flex-col justify-end text-center relative z-10">
                <button
                  type="button"
                  onClick={() => onNavigate('signup')}
                  className="w-full py-2.5 bg-indigo-650 hover:bg-indigo-700 text-white rounded-xl font-bold uppercase tracking-wider text-[11px] transition duration-200 active:scale-95 shadow-md flex items-center justify-center gap-1 cursor-pointer"
                >
                  <span>Automate Your GSTR Records Now</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

            </div>

          </div>
        </div>
      </section>

      {/* 6. How It Works Section */}
      <section className="py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-xs font-bold uppercase tracking-widest text-indigo-600">Onboarding Flow</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-2">Get Started in 4 Simple Steps</h2>
            <p className="text-xs text-slate-500 mt-1">No complicated setup parameters. Begin working right away.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 relative">
            
            {/* Step 1 */}
            <div className="relative group text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-indigo-100 group-hover:bg-indigo-650 transition flex items-center justify-center font-bold text-slate-800 text-xs shadow-xs border border-indigo-200">
                01
              </div>
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-900">Add Customers &amp; Products</h3>
              <p className="text-xs text-slate-500 leading-relaxed px-2">
                Populate your customer profiles directory index and list of catalog items with HSN taxes fast.
              </p>
            </div>

            {/* Step 2 */}
            <div className="relative group text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-indigo-100 group-hover:bg-indigo-650 transition flex items-center justify-center font-bold text-slate-800 text-xs shadow-xs border border-indigo-200">
                02
              </div>
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-900">Create GST Invoice</h3>
              <p className="text-xs text-slate-500 leading-relaxed px-2">
                Draft compliant SGST/CGST tax splits dynamically and instantly print beautiful physical design worksheets.
              </p>
            </div>

            {/* Step 3 */}
            <div className="relative group text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-indigo-100 group-hover:bg-indigo-650 transition flex items-center justify-center font-bold text-slate-800 text-xs shadow-xs border border-indigo-200">
                03
              </div>
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-900">Record Payments &amp; Purchases</h3>
              <p className="text-xs text-slate-500 leading-relaxed px-2">
                Reconcile receipts, upload vendor business purchase sheets, and log paid logistics taxes.
              </p>
            </div>

            {/* Step 4 */}
            <div className="relative group text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-indigo-100 group-hover:bg-indigo-650 transition flex items-center justify-center font-bold text-slate-800 text-xs shadow-xs border border-indigo-200">
                04
              </div>
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-900">Track GST Payable &amp; Reports</h3>
              <p className="text-xs text-slate-500 leading-relaxed px-2">
                Log into your visual compliance screen to view nets, generate logs, and file correct compliance tax books.
              </p>
            </div>

          </div>
        </div>
      </section>

      {/* 7. Dashboard Preview Section */}
      <section id="reports" className="py-20 bg-slate-50 border-t border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-xs font-bold uppercase tracking-widest text-indigo-600">Visual Compliance Centre</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2">Everything You Need in One Business Dashboard</h2>
            <p className="text-xs text-slate-500 mt-1">Get immediate feedback regarding sales, expenses, and taxes computed directly from live data.</p>
          </div>

          {/* Interactive Preview Canvas */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-2xl overflow-hidden self-center max-w-4xl mx-auto">
            {/* Mock Dashboard Top Control Bar */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-pulse" />
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider font-mono">WORKSPACE LIVE METRICS FEED</span>
              </div>
              <div className="text-slate-500 text-[11px] font-mono select-none">
                Data Slice: <span className="font-semibold text-slate-800">FY 2026-27</span> &bull; Updated real-time
              </div>
            </div>

            {/* Dashboard grid panel replicates exactly */}
            <div className="p-6 md:p-8 space-y-6">
              
              {/* Financial Metrics Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 bg-[#e6eff9] border border-slate-200 rounded-2xl flex flex-col">
                  <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide">Total Sales (Turnover)</span>
                  <span className="text-xl font-bold text-slate-900 font-mono mt-1">₹14,85,600.00</span>
                  <span className="text-[9px] text-[#2563eb] font-semibold mt-1.5 flex items-center gap-0.5">₹2,26,616.94 Total Tax Included</span>
                </div>

                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col">
                  <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide">Total Purchases</span>
                  <span className="text-xl font-bold text-slate-900 font-mono mt-1">₹4,22,500.00</span>
                  <span className="text-[9px] text-slate-500 font-medium mt-1.5">₹64,449.15 Input GST claims</span>
                </div>

                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col">
                  <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide">Pending Payments</span>
                  <span className="text-xl font-bold text-rose-600 font-mono mt-1">₹1,18,000.00</span>
                  <span className="text-[9px] text-rose-500 font-medium mt-1.5">Unresolved receivables outstanding</span>
                </div>

                <div className="p-4 bg-[#e6eff9]/60 border border-indigo-200 rounded-2xl flex flex-col">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-wide">GST Payable Liabilities</span>
                  <span className="text-xl font-bold text-indigo-800 font-mono mt-1">₹1,91,358.55</span>
                  <span className="text-[9px] text-indigo-600 font-medium mt-1.5 font-sans">Compare Output tax vs Claim Inputs</span>
                </div>
              </div>

              {/* Monthly sales and purchase visual bar simulator */}
              <div className="p-5 border border-slate-100 rounded-2xl bg-slate-50 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-700 font-bold">
                  <span>Monthly Sales vs purchases performance</span>
                  <div className="flex items-center gap-3 text-[10px]">
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-indigo-600 rounded" /> Sales</span>
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-slate-350 rounded" /> Purchases</span>
                  </div>
                </div>

                {/* Graph bars representation */}
                <div className="space-y-2 pt-2">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>June (Turnover peak)</span>
                      <span className="font-mono font-bold text-slate-700">Sales: ₹5.2L &bull; Purchases: ₹1.4L</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 overflow-hidden flex gap-0.5">
                      <div className="h-full bg-indigo-600 rounded-full" style={{ width: '75%' }} />
                      <div className="h-full bg-slate-400 rounded-full" style={{ width: '20%' }} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>May (Aesthetic projects launch)</span>
                      <span className="font-mono font-bold text-slate-700">Sales: ₹4.8L &bull; Purchases: ₹1.8L</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 overflow-hidden flex gap-0.5">
                      <div className="h-full bg-indigo-600 rounded-full" style={{ width: '68%' }} />
                      <div className="h-full bg-slate-400 rounded-full" style={{ width: '25%' }} />
                    </div>
                  </div>
                </div>
              </div>

              {/* GST summary log table replica */}
              <div className="border border-slate-100 rounded-2xl overflow-hidden">
                <div className="bg-slate-50 p-3 text-[10px] uppercase font-bold text-slate-600 border-b border-slate-100">
                  Tax Reconciliation Ledger Breakdown
                </div>
                <div className="divide-y divide-slate-100 text-[11px] text-slate-600">
                  <div className="flex items-center justify-between p-3">
                    <span>CGST Output (Central Goods &amp; Services Tax)</span>
                    <span className="font-mono font-bold text-slate-850">₹90,296.61</span>
                  </div>
                  <div className="flex items-center justify-between p-3">
                    <span>SGST Output (State Goods &amp; Services Tax)</span>
                    <span className="font-mono font-bold text-slate-850">₹90,296.61</span>
                  </div>
                  <div className="flex items-center justify-between p-3">
                    <span>IGST Output (Integrated Goods &amp; Services Tax)</span>
                    <span className="font-mono font-bold text-slate-850">₹46,023.72</span>
                  </div>
                  <div className="flex items-center justify-between p-3 bg-indigo-50/20">
                    <span className="font-bold text-indigo-700">Less Input tax claims (Reclaimed via purchases)</span>
                    <span className="font-mono font-bold text-indigo-605">-₹64,449.15</span>
                  </div>
                </div>
              </div>

            </div>
          </div>

        </div>
      </section>

      {/* 8. Pricing Section */}
      <section id="pricing" className="py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-xs font-bold uppercase tracking-widest text-indigo-600">Pricing Structures</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-2">Transparent, Scalable SaaS Plans</h2>
            <p className="text-xs text-slate-500 mt-1">Choose the perfect plan to streamline invoices and secure compliance liabilities.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto items-stretch">
            
            {/* Plan 1 */}
            <div className="bg-slate-50 p-6 md:p-8 rounded-3xl border border-slate-200/80 flex flex-col justify-between space-y-6 transition-all duration-300 hover:shadow-xl hover:-translate-y-2 hover:border-indigo-300 hover:bg-slate-50/50 cursor-pointer">
              <div className="space-y-4">
                <span className="px-2.5 py-1 text-[9px] font-bold uppercase tracking-widest text-[#2563eb] bg-[#2563eb]/10 rounded-md">Starter</span>
                <p className="text-xs text-slate-600">For small businesses starting with invoicing.</p>
                <div className="flex items-baseline gap-1 pt-2">
                  <span className="text-3xl font-black text-slate-900 font-mono">₹499</span>
                  <span className="text-xs text-slate-500 font-medium">/ month</span>
                </div>
                <div className="border-t border-slate-200/60 pt-4 divide-y divide-slate-100 text-xs text-slate-600 space-y-2 pb-2">
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Unified Client Directory</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Fast A4 Invoicing Prints</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> GST Tax Splits SGST/CGST</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Local Database Cache</div>
                </div>
              </div>
              <button 
                onClick={() => onNavigate('signup', 'basic')}
                className="w-full py-2.5 bg-slate-900 text-white hover:bg-slate-800 text-xs uppercase tracking-wider font-bold rounded-xl transition-all duration-200 hover:scale-[1.03] hover:shadow-md cursor-pointer active:scale-95"
              >
                Start Free Trial
              </button>
            </div>

            {/* Plan 2 */}
            <div className="bg-white p-6 md:p-8 rounded-3xl border-2 border-indigo-600 flex flex-col justify-between space-y-6 transition-all duration-300 hover:shadow-2xl hover:-translate-y-2.5 relative ring-1 ring-indigo-100 cursor-pointer">
              <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3 py-0.5 bg-indigo-600 text-white rounded-full text-[9px] uppercase tracking-widest font-extrabold shadow-sm animate-pulse">
                Most Popular
              </div>
              <div className="space-y-4">
                <span className="px-2.5 py-1 text-[9px] font-bold uppercase tracking-widest text-indigo-700 bg-indigo-50 rounded-md">Business</span>
                <p className="text-xs text-slate-600 font-light">For growing businesses needing GST, purchase, payment, and report tracking.</p>
                <div className="flex items-baseline gap-1 pt-2">
                  <span className="text-3xl font-black text-slate-900 font-mono">₹1,499</span>
                  <span className="text-xs text-slate-500 font-medium">/ month</span>
                </div>
                <div className="border-t border-indigo-100 pt-4 divide-y divide-slate-100 text-xs text-slate-600 space-y-2 pb-2">
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> everything in Starter</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Purchase Invoice Uploads</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Visual GST Payable Net Ledger</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Offline HTML High-Fidelity Doc Exports</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Embed dynamic UPI Payment QR Codes</div>
                </div>
              </div>
              <button 
                onClick={() => onNavigate('signup', 'advanced')}
                className="w-full py-3 bg-indigo-600 text-white hover:bg-indigo-700 text-xs uppercase tracking-wider font-bold rounded-xl transition-all duration-200 hover:scale-[1.03] hover:shadow-lg hover:-translate-y-0.5 cursor-pointer active:scale-95"
              >
                Start Free Trial
              </button>
            </div>

            {/* Plan 3 */}
            <div className="bg-slate-50 p-6 md:p-8 rounded-3xl border border-slate-200/80 flex flex-col justify-between space-y-6 transition-all duration-300 hover:shadow-xl hover:-translate-y-2 hover:border-indigo-300 hover:bg-slate-50/50 cursor-pointer">
              <div className="space-y-4">
                <span className="px-2.5 py-1 text-[9px] font-bold uppercase tracking-widest text-slate-700 bg-slate-200 rounded-md">Enterprise</span>
                <p className="text-xs text-slate-600">For companies needing multi-user access, role control, audit logs, and advanced reports.</p>
                <div className="flex items-baseline gap-1 pt-2">
                  <span className="text-3xl font-black text-slate-900 font-mono">Custom</span>
                </div>
                <div className="border-t border-slate-200/60 pt-4 divide-y divide-slate-100 text-xs text-slate-600 space-y-2 pb-2">
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> everything in Business</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Multi-User Role Access controls</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Dedicated Org Audit Trail log records</div>
                  <div className="flex items-center gap-2 pt-2"><Check className="w-4 h-4 text-emerald-500 shrink-0" /> Custom signature and business logos</div>
                </div>
              </div>
              <button 
                onClick={() => scrollToId('contact')}
                className="w-full py-2.5 bg-white border border-slate-350 hover:bg-slate-50 hover:border-indigo-300 hover:text-indigo-600 text-xs uppercase tracking-wider font-bold text-slate-800 rounded-xl transition-all duration-200 hover:scale-[1.03] hover:shadow-md cursor-pointer active:scale-95"
              >
                Contact Sales
              </button>
            </div>

          </div>
        </div>
      </section>

      {/* 9. FAQ Section */}
      <section id="faq" className="py-20 bg-slate-50 border-t border-slate-200/80">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="text-xs font-bold uppercase tracking-widest text-indigo-600">Frequently Asked Questions</span>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-2">Any Questions? We have answers.</h2>
            <p className="text-xs text-slate-500 mt-1">All standard compliance and usability questions answered directly below.</p>
          </div>

          <div className="space-y-4">
            {faqData.map((faq, idx) => {
              const isOpen = activeFaq === idx;
              return (
                <div 
                  key={idx} 
                  className="bg-white rounded-2xl border border-slate-200/60 overflow-hidden shadow-xs hover:border-slate-300 transition"
                >
                  <button
                    onClick={() => setActiveFaq(isOpen ? null : idx)}
                    className="w-full px-5 py-4 text-left font-bold text-slate-850 hover:text-indigo-600 text-xs sm:text-sm uppercase tracking-wide flex justify-between items-center cursor-pointer transition active:bg-slate-50/50"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180 text-indigo-600' : ''}`} />
                  </button>
                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="px-5 pb-5 pt-1 text-xs text-slate-650 leading-relaxed border-t border-slate-50"
                      >
                        {faq.a}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

        </div>
      </section>

      {/* 10. Final CTA Section */}
      <section className="py-20 bg-linear-to-b from-indigo-900 to-slate-950 text-white relative overflow-hidden text-center">
        <div className="absolute inset-0 bg-radial-gradient(ellipse_at_top,rgba(99,102,241,0.2),transparent_70%) pointer-events-none" />
        
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-6">
          <span className="px-3.5 py-1 rounded-full bg-[#FACC15]/10 text-[#FACC15] text-[10px] font-extrabold uppercase tracking-widest border border-[#FACC15]/20">
            START YOUR WORKSPACE CONSOLE
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
            Ready to simplify your billing and GST tracking?
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto leading-relaxed">
            Invite your colleagues, compile compliance ledgers, draft state tax splits, and manage payments securely with Invozio.in immediately.
          </p>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => onNavigate('signup')}
              className="w-full sm:w-auto px-8 py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold uppercase tracking-widest rounded-xl shadow-lg transition cursor-pointer active:scale-95"
            >
              Create Free Account
            </button>
            <button
              onClick={() => onNavigate('login')}
              className="w-full sm:w-auto px-8 py-3.5 bg-white/10 hover:bg-white/15 text-white border border-white/10 text-xs font-bold uppercase tracking-widest rounded-xl transition cursor-pointer active:scale-95"
            >
              Login to Dashboard
            </button>
          </div>
        </div>
      </section>

      {/* 11. Footer */}
      <footer id="contact" className="bg-slate-950 border-t border-white/5 pt-16 pb-12 text-slate-400 text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-12 border-b border-white/5">
            
            {/* Left Corporate Description */}
            <div className="md:col-span-4 space-y-4">
              <Logo className="h-10 w-auto" light={true} />
              <p className="text-slate-400 text-xs leading-relaxed">
                Invozio.in is a secure, compliant SaaS tax billing ledger built specifically to automate invoice records, input tax reclamation, visual accounting audits and multi-tenant billing solutions for Indian trades.
              </p>
              <div className="flex items-center gap-2 text-slate-500 font-mono text-[9px]">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                <span>SECURE CLIENT CREDENTIALS STORAGE LAYER V5</span>
              </div>
            </div>

            {/* Quick Links Column */}
            <div className="md:col-span-2 space-y-3">
              <h4 className="text-slate-200 text-xs font-extrabold uppercase tracking-widest">PRODUCT SITEMAP</h4>
              <ul className="space-y-2">
                <li><button onClick={() => scrollToId('home')} className="hover:text-white transition cursor-pointer text-left">Home Base</button></li>
                <li><button onClick={() => scrollToId('features')} className="hover:text-white transition cursor-pointer text-left">Feature Grid</button></li>
                <li><button onClick={() => scrollToId('gst-billing')} className="hover:text-white transition cursor-pointer text-left">GST Liability split</button></li>
                <li><button onClick={() => scrollToId('reports')} className="hover:text-white transition cursor-pointer text-left">Tax metrics logs</button></li>
                <li><button onClick={() => scrollToId('pricing')} className="hover:text-white transition cursor-pointer text-left">SaaS Pricing tiers</button></li>
                <li><button onClick={() => scrollToId('faq')} className="hover:text-white transition cursor-pointer text-left">FAQ Support</button></li>
              </ul>
            </div>

            {/* Features Link Column */}
            <div className="md:col-span-3 space-y-3">
              <h4 className="text-slate-200 text-xs font-extrabold uppercase tracking-widest">GST COMPLIANCE</h4>
              <ul className="space-y-1.5 flex flex-col font-medium">
                <li className="text-[11px]">SGST &amp; CGST tax computations</li>
                <li className="text-[11px]">IGST inter-state splits</li>
                <li className="text-[11px]">Input Tax Credit (ITC) logs</li>
                <li className="text-[11px]">A4 physical invoice layouts</li>
                <li className="text-[11px]">Live Dynamic scan codes</li>
                <li className="text-[11px]">Immutable audits tracking</li>
              </ul>
            </div>

            {/* Contact details */}
            <div className="md:col-span-3 space-y-3">
              <h4 className="text-slate-200 text-xs font-extrabold uppercase tracking-widest">HELP &amp; AUDIT OFFICE</h4>
              <div className="space-y-2 font-mono text-[11px] text-slate-350">
                <div className="flex items-start gap-2">
                  <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                  <span>Kalyana Nagar, Moodalapalya, Bangalore, Karnataka, India - 560072</span>
                </div>
                <div className="flex items-center gap-2">
                  <PhoneCall className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span>+91 70907 95666</span>
                </div>
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="lowercase">support@invozio.in</span>
                </div>
              </div>
            </div>

          </div>

          {/* Base bottom details bar */}
          <div className="pt-8 flex flex-col sm:flex-row justify-between items-center gap-4 text-slate-500 text-[11px]">
            <div>
              &copy; {new Date().getFullYear()} Invozio.in &bull; All Rights Reserved. Fully compliant with GST rules of India.
            </div>
            <div className="flex items-center gap-3">
              <span className="hover:text-white cursor-pointer select-none">Terms of Service</span>
              <span>&bull;</span>
              <span className="hover:text-white cursor-pointer select-none">Privacy Security Policy</span>
            </div>
          </div>

        </div>
      </footer>

    </div>
  );
};
