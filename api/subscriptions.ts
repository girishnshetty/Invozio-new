import express from 'express';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  ExpansionContext,
  apiRoute as route,
  textValue as text,
} from './warehouses';
import {
  requiredPlanFeature,
  subscriptionQuote,
  subscriptionState,
  termEnd,
} from '../shared/subscriptions';
type Row = Record<string, any>;
export function saasPaymentConfig() {
  const keyId = process.env.INVOZIO_BILLING_KEY_ID || '',
    keySecret = process.env.INVOZIO_BILLING_KEY_SECRET || '',
    webhookSecret = process.env.INVOZIO_BILLING_WEBHOOK_SECRET || '';
  return /^rzp_(test|live)_/.test(keyId) && keySecret && webhookSecret
    ? {
        keyId,
        keySecret,
        webhookSecret,
        environment: keyId.startsWith('rzp_live_') ? 'live' : 'test',
      }
    : null;
}
export const enforceBilling = () =>
  process.env.INVOZIO_ENFORCE_BILLING === 'true';
export function billingTaxConfigured() {
  try {
    return subscriptionQuote(
      'starter',
      'monthly',
      process.env.INVOZIO_BILLING_TAX_RATE,
    ).taxConfigured;
  } catch {
    return false;
  }
}
const sameSignature = (raw: string | Buffer, signature: any, key: string) => {
  const actual = String(signature || ''),
    expected = createHmac('sha256', key).update(raw).digest('hex');
  return (
    /^[a-f0-9]{64}$/i.test(actual) &&
    timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'))
  );
};
async function provider(
  config: NonNullable<ReturnType<typeof saasPaymentConfig>>,
  suffix: string,
  method = 'GET',
  body?: Row,
) {
  let response: Response;
  try {
    response = await fetch(`https://api.razorpay.com/v1/${suffix}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw Object.assign(
      new Error(
        'The payment provider could not be reached. Retry reconciliation before creating another checkout.',
      ),
      { status: 502 },
    );
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(
      new Error(
        'The payment provider rejected this request. Check the server merchant configuration.',
      ),
      { status: 502 },
    );
  return result;
}
export function subscriptionService(ctx: ExpansionContext) {
  const { db, id, now, persist, fail, audit } = ctx;
  const quoteFor = (plan: any, cycle: any) => {
    try {
      return subscriptionQuote(
        plan,
        cycle,
        process.env.INVOZIO_BILLING_TAX_RATE,
      );
    } catch (e: any) {
      fail(400, e.message);
    }
  };
  const admin = (req: any) => {
    if (!['org_admin', 'super_admin'].includes(req.user.role))
      fail(403, 'Administrator access is required for subscription billing.');
  };
  const event = (
    orgId: string,
    type: string,
    detail: string,
    orderId?: string,
  ) =>
    db.billing_events.unshift({
      id: id(),
      orgId,
      type,
      detail,
      orderId,
      at: now(),
    });
  const captured = (order: Row, payment: Row) => {
    if (order.status === 'refunded')
      fail(409, 'A refunded order cannot activate access again.');
    if (
      !/^pay_[A-Za-z0-9]+$/.test(payment.id || '') ||
      payment.order_id !== order.providerOrderId ||
      payment.currency !== 'INR' ||
      payment.status !== 'captured' ||
      Number(payment.amount) !== order.amountPaise ||
      Number(payment.amount_refunded || 0) > 0
    )
      fail(
        409,
        'Payment is not fully captured for this exact order and amount. Access has not been activated.',
      );
    if (order.status === 'captured') {
      if (order.paymentId !== payment.id)
        fail(409, 'This order has already been settled by another payment.');
      return db.billing_periods.find((p) => p.orderId === order.id);
    }
    if (db.billing_periods.some((p) => p.paymentId === payment.id))
      fail(409, 'This payment has already activated another billing period.');
    const existing = db.billing_periods
      .filter(
        (p) =>
          p.orgId === order.orgId &&
          p.status === 'active' &&
          p.environment === order.environment &&
          p.end > now(),
      )
      .sort((a, b) => b.end.localeCompare(a.end));
    const start = existing[0]?.end || now(),
      period = {
        id: id(),
        orgId: order.orgId,
        orderId: order.id,
        paymentId: payment.id,
        planId: order.planId,
        cycle: order.cycle,
        start,
        end: termEnd(start, order.cycle),
        status: 'active',
        environment: order.environment,
        amount: order.quote.total,
        quote: order.quote,
        confirmedAt: now(),
      };
    db.billing_periods.push(period);
    Object.assign(order, {
      status: 'captured',
      paymentId: payment.id,
      capturedAt: now(),
    });
    event(
      order.orgId,
      'payment_captured',
      `${order.environment} ${order.planId} ${order.cycle} period confirmed`,
      order.id,
    );
    persist();
    return period;
  };
  const refunded = (order: Row, payment: Row) => {
    if (
      !/^pay_[A-Za-z0-9]+$/.test(payment.id || '') ||
      payment.order_id !== order.providerOrderId ||
      payment.currency !== 'INR' ||
      Number(payment.amount) !== order.amountPaise ||
      !(Number(payment.amount_refunded) >= order.amountPaise) ||
      (order.paymentId && order.paymentId !== payment.id)
    )
      return false;
    const period = db.billing_periods.find((p) => p.orderId === order.id);
    if (period) period.status = 'refunded';
    if (order.status !== 'refunded')
      event(
        order.orgId,
        'payment_refunded',
        'Full refund confirmed by payment provider',
        order.id,
      );
    Object.assign(order, { status: 'refunded', paymentId: payment.id });
    persist();
    return true;
  };
  const webhook = route((req, res) => {
    const config = saasPaymentConfig();
    if (
      !config ||
      !Buffer.isBuffer(req.body) ||
      !sameSignature(
        req.body,
        req.headers['x-razorpay-signature'],
        config.webhookSecret,
      )
    )
      fail(401, 'Invalid SaaS billing webhook signature.');
    let body: Row;
    try {
      body = JSON.parse(req.body.toString());
    } catch {
      fail(400, 'Invalid webhook body.');
    }
    const payment = body.payload?.payment?.entity,
      order = db.billing_orders.find(
        (o) =>
          o.providerOrderId === payment?.order_id &&
          o.environment === config.environment &&
          o.merchantKeyId === config.keyId,
      );
    if (!order) return res.json({ received: true, ignored: true });
    const key = createHash('sha256').update(req.body).digest('hex');
    if (db.billing_events.some((e) => e.webhookHash === key))
      return res.json({ received: true, replayed: true });
    if (body.event === 'payment.captured') captured(order, payment);
    if (body.event === 'payment.refunded') refunded(order, payment);
    db.billing_events.push({
      id: id(),
      orgId: order.orgId,
      orderId: order.id,
      type: body.event || 'webhook',
      webhookHash: key,
      at: now(),
    });
    persist();
    res.json({ received: true });
  });
  const gate = (req: any, _res: any, next: any) => {
    const state = subscriptionState(
      db,
      req.user.assignedOrgId,
      now(),
      enforceBilling(),
    );
    if (
      !enforceBilling() ||
      ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
      /^\/(billing|auth)(\/|$)/.test(req.path) ||
      /^\/operations\/(backup|recovery|integrations)/.test(req.path)
    )
      return next();
    if (!state.canWrite)
      return next(
        Object.assign(
          new Error(
            'This subscription has expired. Records remain readable and exportable; renew from Billing & plan to make changes.',
          ),
          { status: 402 },
        ),
      );
    if (
      requiredPlanFeature(req.path, req.method, req.body) &&
      !state.businessFeatures
    )
      return next(
        Object.assign(
          new Error(
            'This operation requires the Business plan. Your existing records remain available.',
          ),
          { status: 402 },
        ),
      );
    next();
  };
  const router = express.Router();
  router.get(
    '/',
    route((req, res) => {
      const orgId = req.user.assignedOrgId,
        isAdmin = ['org_admin', 'super_admin'].includes(req.user.role);
      res.json({
        state: subscriptionState(db, orgId, now(), enforceBilling()),
        checkout: {
          configured: !!saasPaymentConfig(),
          environment: saasPaymentConfig()?.environment || null,
          taxConfigured: billingTaxConfigured(),
          renewal: 'manual',
        },
        preference:
          db.billing_preferences.find((p) => p.orgId === orgId) || null,
        orders: isAdmin
          ? db.billing_orders
              .filter((o) => o.orgId === orgId)
              .map(({ requestHash, ...o }) => o)
          : [],
        periods: isAdmin
          ? db.billing_periods.filter((p) => p.orgId === orgId)
          : [],
        events: isAdmin
          ? db.billing_events.filter((e) => e.orgId === orgId).slice(0, 80)
          : [],
      });
    }),
  );
  router.get(
    '/quote',
    route((req, res) => {
      try {
        res.json(
          subscriptionQuote(
            req.query.planId,
            req.query.cycle,
            process.env.INVOZIO_BILLING_TAX_RATE,
          ),
        );
      } catch (e: any) {
        fail(400, e.message);
      }
    }),
  );
  router.post(
    '/preference',
    route((req, res) => {
      admin(req);
      const quote = quoteFor(req.body.planId, req.body.cycle),
        orgId = req.user.assignedOrgId;
      const row = {
          id: orgId,
          orgId,
          planId: quote.id,
          cycle: quote.cycle,
          updatedAt: now(),
          updatedBy: req.user.name,
        },
        old = db.billing_preferences.find((p) => p.orgId === orgId);
      if (old) Object.assign(old, row);
      else db.billing_preferences.push(row);
      audit(
        req.user,
        `Saved ${quote.name} ${quote.cycle} preference; no charge or entitlement change`,
      );
      persist();
      res.json(row);
    }),
  );
  router.post(
    '/checkout',
    route(async (req, res) => {
      admin(req);
      const config = saasPaymentConfig();
      if (!config)
        fail(
          503,
          'SaaS checkout needs the operator Razorpay account and signed webhook configuration. No payment was created.',
        );
      if (db.organisations.find((o) => o.id === req.user.assignedOrgId)?.demo)
        fail(409, 'Payments are disabled in the sample workspace.');
      const quote = quoteFor(req.body.planId, req.body.cycle);
      if (!quote.taxConfigured)
        fail(
          503,
          'The operator must explicitly configure the subscription tax rate before accepting payments.',
        );
      if (enforceBilling() && config.environment !== 'live')
        fail(
          503,
          'Test checkout cannot activate an enforced live subscription.',
        );
      const requestKey = text(req.body.requestKey, 100);
      if (!requestKey) fail(400, 'A checkout request key is required.');
      const orgId = req.user.assignedOrgId,
        requestHash = `${quote.id}:${quote.cycle}`;
      let order = db.billing_orders.find(
        (o) => o.orgId === orgId && o.requestKey === requestKey,
      );
      if (order && order.requestHash !== requestHash)
        fail(409, 'This request key was used for another plan.');
      if (!order) {
        const pending = db.billing_orders.find(
          (o) =>
            o.orgId === orgId &&
            ['creating', 'unknown', 'created'].includes(o.status),
        );
        if (pending)
          fail(
            409,
            'Reconcile the existing checkout before creating a new one.',
          );
        order = {
          id: id(),
          orgId,
          planId: quote.id,
          cycle: quote.cycle,
          quote,
          amountPaise: Math.round(quote.total * 100),
          requestKey,
          requestHash,
          environment: config.environment,
          merchantKeyId: config.keyId,
          status: 'creating',
          createdAt: now(),
        };
        db.billing_orders.unshift(order);
        persist();
        try {
          const result = await provider(config, 'orders', 'POST', {
            amount: order.amountPaise,
            currency: 'INR',
            receipt: order.id,
            notes: { billing_order_id: order.id },
          });
          if (
            !result.id ||
            result.amount !== order.amountPaise ||
            result.currency !== 'INR'
          )
            throw new Error('Unexpected provider order response.');
          Object.assign(order, {
            status: ['captured', 'refunded'].includes(order.status)
              ? order.status
              : 'created',
            providerOrderId: result.id,
          });
          event(
            orgId,
            'checkout_created',
            `${config.environment} checkout created; payment pending`,
            order.id,
          );
          persist();
        } catch (e) {
          if (!order.providerOrderId) order.status = 'unknown';
          event(
            orgId,
            'checkout_unknown',
            'Provider result uncertain; reconcile by receipt before retrying',
            order.id,
          );
          persist();
          throw e;
        }
      }
      if (
        order.environment !== config.environment ||
        order.merchantKeyId !== config.keyId
      )
        fail(409, 'This checkout belongs to a different merchant environment.');
      res.json({
        id: order.id,
        status: order.status,
        keyId: config.keyId,
        providerOrderId: order.providerOrderId,
        amount: order.amountPaise,
        currency: 'INR',
        quote: order.quote,
        environment: order.environment,
      });
    }),
  );
  router.post(
    '/orders/:id/reconcile',
    route(async (req, res) => {
      admin(req);
      const order = db.billing_orders.find(
        (o) => o.id === req.params.id && o.orgId === req.user.assignedOrgId,
      );
      if (!order) fail(404, 'Billing order not found.');
      const config = saasPaymentConfig();
      if (
        !config ||
        order.environment !== config.environment ||
        order.merchantKeyId !== config.keyId
      )
        fail(
          503,
          'Configure the original checkout merchant before reconciliation.',
        );
      if (!order.providerOrderId) {
        const result = await provider(
          config,
          `orders?receipt=${encodeURIComponent(order.id)}&count=10`,
        );
        const found = (result.items || []).filter(
          (o: Row) =>
            o.receipt === order.id &&
            o.currency === 'INR' &&
            o.amount === order.amountPaise,
        );
        if (found.length !== 1)
          fail(
            409,
            'No unique provider order was found for this receipt. Resolve it with the operator before creating another checkout.',
          );
        order.providerOrderId = found[0].id;
        if (!['captured', 'refunded'].includes(order.status))
          order.status = 'created';
        persist();
      }
      const result = await provider(
          config,
          `orders/${encodeURIComponent(order.providerOrderId)}/payments`,
        ),
        payments = (result.items || []).filter(
          (p: Row) =>
            p.status === 'captured' && Number(p.amount_refunded || 0) === 0,
        );
      const refund = (result.items || []).find(
        (p: Row) => Number(p.amount_refunded) >= order.amountPaise,
      );
      if (refund) refunded(order, refund);
      if (payments.length && order.status !== 'refunded')
        captured(order, payments[0]);
      res.json({
        status: order.status,
        orderId: order.id,
        state: subscriptionState(db, order.orgId, now(), enforceBilling()),
      });
    }),
  );
  router.post(
    '/orders/:id/verify',
    route(async (req, res) => {
      admin(req);
      const order = db.billing_orders.find(
        (o) => o.id === req.params.id && o.orgId === req.user.assignedOrgId,
      );
      if (!order) fail(404, 'Billing order not found.');
      const config = saasPaymentConfig();
      if (
        !config ||
        config.environment !== order.environment ||
        order.merchantKeyId !== config.keyId
      )
        fail(
          503,
          'Configure the original checkout merchant before verifying payment.',
        );
      const paymentId = text(req.body.paymentId, 100);
      if (
        !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
        !sameSignature(
          `${order.providerOrderId}|${paymentId}`,
          req.body.signature,
          config.keySecret,
        )
      )
        fail(400, 'Payment callback signature is invalid.');
      const payment = await provider(config, `payments/${paymentId}`);
      if (payment.id !== paymentId)
        fail(409, 'Provider returned a different payment.');
      if (refunded(order, payment))
        fail(
          409,
          'This payment was fully refunded. Its access period has been revoked.',
        );
      const period = captured(order, payment);
      res.json({
        period,
        state: subscriptionState(db, order.orgId, now(), enforceBilling()),
      });
    }),
  );
  return { router, webhook, gate };
}
