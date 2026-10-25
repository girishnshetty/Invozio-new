import React from 'react';
import { ArrowRight } from 'lucide-react';
import { EnterpriseHeader } from './EnterpriseHero';
import { PricingSection } from './PricingSection';
import { PlanSelection } from '../../shared/pricing';
import { Brand } from './StudioUI';

export function PricingPage({ onNavigate, planSelection }: { onNavigate: (page: string, selection?: PlanSelection) => void; planSelection?: PlanSelection }) {
  return <div className="marketing pricing-page"><EnterpriseHeader onNavigate={onNavigate} /><main><PricingSection standalone initialCycle={planSelection?.cycle} onSelect={selection => onNavigate('signup', selection)} onContact={() => onNavigate('contact')} /><section className="pricing-questions" aria-label="Pricing questions"><h2>A few details before you start.</h2><div><article><h3>What happens when I choose a plan?</h3><p>Create a workspace with a 14-day trial and save your plan preference. Payment is a separate checkout in Billing & plan, available when the operator connects their provider. No automatic charges.</p></article><article><h3>What does yearly billing mean?</h3><p>The monthly equivalent helps you compare plans. The full yearly amount is shown on each card, along with the exact saving against twelve monthly payments.</p></article><article><h3>Are provider charges included?</h3><p>Online payments and email require connected providers. Any provider fees are separate from the software price.</p></article></div><a className="text-button" href="/website">Explore the product<ArrowRight size={16} /></a></section></main><footer className="marketing-footer"><div><Brand /><p>Your work. Your business. In balance.</p></div><div><button onClick={() => onNavigate('privacy')}>Privacy</button><button onClick={() => onNavigate('terms')}>Service terms</button><button onClick={() => onNavigate('contact')}>Contact</button><a className="text-button" href="/">Open workspace<ArrowRight size={14} /></a></div></footer></div>;
}
