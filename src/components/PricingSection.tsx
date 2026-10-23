import React, { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Minus, ShieldCheck } from 'lucide-react';
import { BillingCycle, PlanSelection, formatPlanPrice, planQuote, pricingPlans } from '../../shared/pricing';

export function PricingSection({ onSelect, onContact, initialCycle = 'annual', standalone = false }: { onSelect: (selection: PlanSelection) => void; onContact: () => void; initialCycle?: BillingCycle; standalone?: boolean }) {
  const [cycle, setCycle] = useState<BillingCycle>(initialCycle);
  const Heading = standalone ? 'h1' : 'h2';
  return <section id="pricing" className="marketing-section pricing-section" aria-labelledby="pricing-heading">
    <div className="pricing-intro"><span className="eyebrow">SMALL PRICE. ROOM FOR BIG PLANS.</span><Heading id="pricing-heading">Premium billing. <br />Grounded pricing.</Heading><p>Start with the essentials. Connect more of your business as you grow.</p></div>
    <div className="pricing-controls"><div className="billing-cycle" role="group" aria-label="Pricing billing period"><button aria-pressed={cycle === 'monthly'} onClick={() => setCycle('monthly')}>Monthly</button><button aria-pressed={cycle === 'annual'} onClick={() => setCycle('annual')}>Yearly<span>Annual savings</span></button></div><p>Proposed launch prices · no payment taken in preview<br />INR · per business · GST, if applicable, is additional</p></div>
    <div className="pricing-grid premium-pricing-grid">
      {pricingPlans.map(plan => { const quote = planQuote(plan.id, cycle); return <article key={plan.id} className={`pricing-card premium-plan ${plan.id === 'business' ? 'featured' : ''}`} aria-label={`${plan.name} plan`}>
        <div className="plan-card-heading"><span className="plan-symbol">{plan.id === 'starter' ? '01' : '02'}</span>{plan.id === 'business' && <span className="plan-recommendation">For growing teams</span>}</div>
        <h3>{plan.name}</h3><p className="plan-description">{plan.description}</p>
        <div className="plan-amount" aria-live="polite"><strong>{formatPlanPrice(quote.monthlyEquivalent)}</strong><span>/ month</span></div>
        <p className="plan-billing-total">{cycle === 'annual' ? `${formatPlanPrice(quote.billingTotal)} billed yearly` : `${formatPlanPrice(quote.billingTotal)} billed monthly`}</p>
        <div className="plan-saving">{cycle === 'annual' ? <><CheckCircle2 size={14} />Save {formatPlanPrice(quote.annualSaving)} a year vs monthly</> : 'One month at a time'}</div>
        <button className={`btn full ${plan.id === 'business' ? 'primary' : ''}`} onClick={() => onSelect({ planId: plan.id, cycle })}>Choose {plan.name}<ArrowRight size={16} /></button>
        <div className="plan-features-label">{plan.id === 'business' ? 'MORE OF YOUR BUSINESS, CONNECTED' : 'YOUR EVERYDAY ESSENTIALS'}</div><ul>{plan.features.map(feature => <li key={feature}><Check size={16} /><span>{feature}</span></li>)}</ul>
      </article>; })}
      <article className="pricing-card premium-plan enterprise-plan" aria-label="Enterprise plan"><div className="plan-card-heading"><span className="plan-symbol">03</span><ShieldCheck size={20} /></div><h3>Enterprise</h3><p className="plan-description">For a rollout shaped around your business.</p><div className="plan-amount custom-amount"><strong>Let’s talk</strong></div><p className="plan-billing-total">A quote for your scope and requirements</p><div className="plan-saving">Discuss your setup with us</div><button className="btn full" onClick={onContact}>Discuss Enterprise<ArrowRight size={16} /></button><div className="plan-features-label">PLAN YOUR NEXT STAGE</div><ul>{['Everything in Business', 'Workspace rollout planning', 'Team and approval requirements', 'Provider integration requirements', 'Hosting and deployment options'].map(feature => <li key={feature}><Check size={16} /><span>{feature}</span></li>)}</ul></article>
    </div>
    <div className="pricing-preview-note"><ShieldCheck size={19} /><p><strong>Explore before you commit.</strong> These are proposed launch prices. Your workspace opens in preview with all features available; no subscription starts and no payment is taken. Email and online payments require connected providers.</p></div>
    <details className="plan-comparison"><summary>Compare what’s included<span>Starter · Business · Enterprise</span></summary><div className="pricing-table-scroll" role="region" aria-label="Plan feature comparison" tabIndex={0}><table><thead><tr><th>Capabilities</th><th>Starter</th><th>Business</th><th>Enterprise</th></tr></thead><tbody>{[
      ['Branded invoices, estimates & exports', true, true, true], ['Customer records & manual receipts', true, true, true], ['Quick billing & wholesale pricing', false, true, true], ['Inventory, returns & credit notes', false, true, true], ['Recurring billing & reminders', false, true, true], ['Bank CSV reconciliation', false, true, true], ['Team roles & approval workflows', false, true, true], ['Rollout & integration planning', false, false, true],
    ].map(([label, ...values]) => <tr key={String(label)}><th scope="row">{label}</th>{values.map((value, index) => <td key={index}>{value ? <Check size={18} aria-label="Included" /> : <Minus size={16} aria-label="Not in proposed plan" />}</td>)}</tr>)}</tbody></table></div><p>Proposed plan packaging is shown above. Preview access is not restricted by these tiers.</p></details>
  </section>;
}
