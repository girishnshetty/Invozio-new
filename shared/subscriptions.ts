import { planQuote, pricingPlans } from './pricing';
import Decimal from 'decimal.js';
type Row = Record<string, any>;
export const billingCollections = [
  'billing_accounts',
  'billing_preferences',
  'billing_orders',
  'billing_periods',
  'billing_events',
];
export function initializeBilling(db: Record<string, Row[]>, now: string) {
  let changed = false;
  for (const name of billingCollections)
    if (!db[name]) {
      db[name] = [];
      changed = true;
    }
  for (const org of db.organisations)
    if (!db.billing_accounts.some((r) => r.orgId === org.id)) {
      db.billing_accounts.push({
        id: org.id,
        orgId: org.id,
        access: org.demo ? 'demo' : 'legacy',
        createdAt: now,
      });
      changed = true;
    }
  return changed;
}
export function startTrial(
  db: Record<string, Row[]>,
  orgId: string,
  now: string,
) {
  if (db.billing_accounts.some((r) => r.orgId === orgId)) return;
  const end = new Date(now);
  end.setUTCDate(end.getUTCDate() + 14);
  db.billing_accounts.push({
    id: orgId,
    orgId,
    access: 'trial',
    trialStart: now,
    trialEnd: end.toISOString(),
    createdAt: now,
  });
}
export function subscriptionState(
  db: Record<string, Row[]>,
  orgId: string,
  now = new Date().toISOString(),
  enforced = false,
) {
  const account = db.billing_accounts.find((r) => r.orgId === orgId),
    periods = db.billing_periods
      .filter(
        (r) =>
          r.orgId === orgId &&
          r.status === 'active' &&
          (!enforced || r.environment === 'live'),
      )
      .sort((a, b) => a.start.localeCompare(b.start));
  const active = periods.find((r) => r.start <= now && r.end > now),
    next = periods.find((r) => r.start > now),
    trial = account?.access === 'trial' && account.trialEnd > now;
  const status = active
    ? active.environment === 'test'
      ? 'test_active'
      : 'active'
    : account?.access === 'legacy'
      ? 'legacy'
      : account?.access === 'demo'
        ? 'demo'
        : trial
          ? 'trial'
          : 'expired';
  const planId = active?.planId || 'business';
  return {
    status,
    planId,
    planName: pricingPlans.find((p) => p.id === planId)?.name || 'Business',
    periodEnd: active?.end || account?.trialEnd || null,
    trialStart: account?.trialStart || null,
    daysRemaining: Math.max(
      0,
      Math.ceil(
        (Date.parse(active?.end || account?.trialEnd || now) -
          Date.parse(now)) /
          86400000,
      ),
    ),
    next: next
      ? { planId: next.planId, start: next.start, end: next.end }
      : null,
    enforced,
    canWrite: !enforced || status !== 'expired',
    businessFeatures:
      !enforced ||
      ['legacy', 'demo', 'trial'].includes(status) ||
      (status === 'active' && planId === 'business'),
    environment: active?.environment || null,
    renewal: 'manual',
  };
}
export function subscriptionQuote(planId: any, cycle: any, taxRate?: string) {
  const plan = planQuote(planId, cycle);
  let rate: Decimal | undefined;
  if (taxRate !== undefined && taxRate !== '') {
    rate = new Decimal(taxRate);
    if (!rate.isFinite() || rate.lt(0) || rate.gt(100))
      throw new Error('Subscription tax rate must be from 0 to 100.');
  }
  const tax = rate
    ? new Decimal(plan.billingTotal)
        .times(rate)
        .div(100)
        .toDecimalPlaces(2)
        .toNumber()
    : 0;
  return {
    ...plan,
    base: plan.billingTotal,
    tax,
    taxRate: rate?.toNumber() ?? null,
    taxConfigured: !!rate,
    total: new Decimal(plan.billingTotal)
      .plus(tax)
      .toDecimalPlaces(2)
      .toNumber(),
    currency: 'INR',
    term: cycle === 'annual' ? '12 months' : '1 month',
  };
}
export function termEnd(start: string, cycle: string) {
  const d = new Date(start),
    day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (cycle === 'annual' ? 12 : 1));
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}
export function requiredPlanFeature(
  path: string,
  method: string,
  body: Row = {},
) {
  if (method === 'GET' || method === 'HEAD') return null;
  if (
    /^\/(commerce|reconciliation|operations\/(warehouses|tracking|batches|serials|stock-receipts|stock-transfers|store-settings|store-orders|loyalty)|gst|recurring)(\/|$)/.test(
      path,
    )
  )
    return 'business';
  if (/^\/data\/users\//.test(path)) return 'business';
  if (/^\/data\/organisations\//.test(path) && body.reminders?.enabled)
    return 'business';
  if (
    /^\/data\/customers\//.test(path) &&
    (Number(body.creditLimit) > 0 || body.priceTier === 'wholesale')
  )
    return 'business';
  if (
    /^\/data\/products\//.test(path) &&
    (body.trackStock === true || body.wholesaleRate !== undefined)
  )
    return 'business';
  return null;
}
