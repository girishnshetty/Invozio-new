import React, { useState } from 'react';
import { ArrowRight, Check, ChevronDown, CreditCard, FileText, LayoutDashboard, Menu, Play, ShieldCheck, Users, X } from 'lucide-react';
import { Brand, Pill } from './StudioUI';

type Navigation = { onNavigate: (page: string) => void };
const scrollToSection = (section: string) => {
  const target = document.getElementById(section);
  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  else location.assign(`/website#${section}`);
};

export function EnterpriseHeader({ onNavigate }: Navigation) {
  const [open, setOpen] = useState(false);
  const anchor = (section: string) => { scrollToSection(section); setOpen(false); };
  return <>
    <header className="marketing-nav">
      <Brand />
      <nav aria-label="Main navigation">
        <button onClick={() => anchor('features')}>Product</button>
        <button onClick={() => anchor('workflow')}>How it works</button>
        <button onClick={() => anchor('pricing')}>Pricing</button>
        <button onClick={() => onNavigate('contact')}>Contact</button>
      </nav>
      <div className="marketing-nav-actions">
        <button className="text-button" onClick={() => onNavigate('login')}>Log in</button>
        <button className="btn secondary-nav-action" onClick={() => anchor('workflow')}>See how it works</button>
        <button className="btn primary" onClick={() => onNavigate('signup')}>Get started</button>
      </div>
      <button className="icon-button mobile-menu" aria-label="Toggle navigation" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={21} /> : <Menu size={21} />}</button>
    </header>
    {open && <nav className="marketing-mobile" aria-label="Mobile navigation">
      <button onClick={() => anchor('features')}>Product</button>
      <button onClick={() => anchor('workflow')}>How it works</button>
      <button onClick={() => anchor('pricing')}>Pricing</button>
      <button onClick={() => onNavigate('contact')}>Contact</button>
      <button onClick={() => onNavigate('login')}>Log in</button>
    </nav>}
  </>;
}

const tour = [
  { label: 'Create your invoice', state: 'Ready', icon: FileText, heading: 'Professional invoices. Ready to send.', text: 'Your customer, line items, and tax details in one document.', result: 'Your business details and invoice layout, consistently applied.', amountLabel: 'INVOICE TOTAL', badge: 'Draft' },
  { label: 'Review & approve', state: 'Reviewed', icon: ShieldCheck, heading: 'The right checks. Before you send.', text: 'Keep review, approval, and team context together.', result: 'A clear approval workflow, with the activity recorded.', amountLabel: 'READY FOR APPROVAL', badge: 'In review' },
  { label: 'Collect payment', state: 'Shared', icon: CreditCard, heading: 'A clear next step for your customer.', text: 'Share an expiring document link and track the balance.', result: 'Secure client access. Online payment when your provider is connected.', amountLabel: 'OUTSTANDING BALANCE', badge: 'Pending' },
  { label: 'Track your business', state: 'In view', icon: LayoutDashboard, heading: 'Every invoice. Part of the bigger picture.', text: 'See collections, outstanding balances, and receivables.', result: 'From individual invoices to a clear view of your business.', amountLabel: 'INVOICED VALUE', badge: 'Tracked' },
];

export function EnterpriseHero({ onNavigate, onDemo, busy, error }: Navigation & { onDemo: () => void; busy: boolean; error: string }) {
  const [step, setStep] = useState(0);
  const current = tour[step];
  return <>
    <section className="enterprise-hero" aria-labelledby="enterprise-hero-heading">
      <div className="enterprise-hero-content">
        <span className="eyebrow">BILLING & BUSINESS OPERATIONS</span>
        <h1 id="enterprise-hero-heading">Faster billing. <span>Clearer business.</span></h1>
        <p>Invoices, payments, approvals, and your entire billing workflow — in one connected workspace.</p>
        <div className="enterprise-hero-actions">
          <button className="btn primary large" onClick={() => onNavigate('signup')}>Create your workspace<ArrowRight size={17} /></button>
          <button className="btn large" disabled={busy} onClick={onDemo}><Play size={14} />{busy ? 'Opening demo…' : 'Explore live demo'}</button>
        </div>
        <div className="enterprise-hero-note"><Check size={14} />No card needed<span>·</span>Built for growing Indian businesses</div>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="enterprise-demo-stage">
          <div className="enterprise-demo-window" aria-label="Interactive billing workflow preview with sample data">
            <div className="enterprise-window-top"><div className="window-dots"><i /><i /><i /></div><span>invozio · billing workspace</span><Pill>Sample data</Pill></div>
            <div className="enterprise-demo-body">
              <div>
                <h3>{current.heading}</h3>
                <p>{current.text}</p>
                <div className="enterprise-demo-client"><Users size={17} color="#2563eb" /><span><strong>Northstar Creative</strong><small>INV/2026-27/024 · Design services</small></span></div>
                <div className="enterprise-tour-tabs" role="tablist" aria-label="Preview the billing workflow" aria-orientation="vertical">
                  {tour.map((item, index) => <button type="button" role="tab" key={item.label} id={`billing-tour-${index}`} aria-selected={step === index} aria-controls="billing-tour-panel" tabIndex={step === index ? 0 : -1} className={step === index ? 'active' : ''} onClick={() => setStep(index)} onKeyDown={event => {
                    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                      event.preventDefault();
                      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 3 : (index + (event.key === 'ArrowDown' ? 1 : 3)) % 4;
                      setStep(next); document.getElementById(`billing-tour-${next}`)?.focus();
                    }
                  }}><item.icon size={16} /><span>{item.label}</span><small>{step === index ? item.state : `0${index + 1}`}</small></button>)}
                </div>
              </div>
              <div className="enterprise-demo-summary" role="tabpanel" id="billing-tour-panel" aria-labelledby={`billing-tour-${step}`}>
                <span className="eyebrow">{current.amountLabel}</span>
                <strong>₹42,480.00</strong>
                <p>Sample invoice · due 06 November 2026</p>
                <div className="enterprise-demo-amounts"><div><span>Design services</span><b>₹36,000.00</b></div><div><span>GST</span><b>₹6,480.00</b></div><div><span>Total invoice value</span><b>₹42,480.00</b></div><div><span>Workflow status</span><Pill>{current.badge}</Pill></div></div>
                <div className="enterprise-demo-result"><Check size={15} /><span>{current.result}</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
    <div className="enterprise-facts" aria-label="Invozio product capabilities">
      <div><strong>One workspace</strong><span>From invoice creation to collection</span></div>
      <div><strong>18 invoice styles</strong><span>With your business branding</span></div>
      <div><strong>4 team roles</strong><span>Access that fits your team</span></div>
      <div><strong>7-day links</strong><span>Expiring client document access</span></div>
    </div>
  </>;
}
