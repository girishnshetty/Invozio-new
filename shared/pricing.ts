export type BillingCycle = 'monthly' | 'annual';
export type PlanId = 'starter' | 'business';
export type PlanSelection = { planId: PlanId; cycle: BillingCycle };

// One catalogue for the website, comparison table and signup summary.
// Amounts exclude the operator-configured subscription tax. Checkout is separate.
export const pricingPlans = [
  { id: 'starter' as const, name: 'Starter', monthly: 249, annualMonthly: 199,
    description: 'A professional start for independent businesses.',
    features: ['GST invoices & estimates', 'Your logo, colours & invoice layouts', 'Customer and product records', 'Manual receipts & payment tracking', 'CSV imports and exports'] },
  { id: 'business' as const, name: 'Business', monthly: 499, annualMonthly: 399,
    description: 'Connected billing for your growing operation.',
    features: ['Everything in Starter', 'Quick billing & wholesale prices', 'Inventory, returns & credit notes', 'Recurring invoices & reminders', 'Customer ledgers & credit controls', 'Bank CSV reconciliation & team roles', 'GST workspace & inventory traceability'] },
];

export function planQuote(planId: PlanId, cycle: BillingCycle) {
  const plan = pricingPlans.find(p => p.id === planId);
  if (!plan || !['monthly', 'annual'].includes(cycle)) throw new Error('Choose a valid plan and billing period.');
  const monthlyEquivalent = cycle === 'annual' ? plan.annualMonthly : plan.monthly;
  return { ...plan, cycle, monthlyEquivalent, billingTotal: monthlyEquivalent * (cycle === 'annual' ? 12 : 1), annualSaving: (plan.monthly - plan.annualMonthly) * 12 };
}

export const formatPlanPrice = (amount: number) => `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(amount)}`;
