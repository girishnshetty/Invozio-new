import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { randomUUID, createHash, createHmac } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  copyFileSync,
  readdirSync,
} from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  initializeBilling,
  startTrial,
  subscriptionQuote,
  subscriptionState,
  termEnd,
  requiredPlanFeature,
} from '../shared/subscriptions';
import { subscriptionService } from '../api/subscriptions';
import { integrationRouter, integrationReadiness } from '../api/integrations';
import { publicCommerceRouter } from '../api/catalogue';
import { WorkspaceStorage } from '../api/storage';
import {
  acquireWorkspaceLease,
  createRecoveryBundle,
  verifyRecoveryBundle,
  restoreRecoveryBundle,
  recoveryBundles,
} from '../api/recovery';

// Every record, payment and original below is synthetic. Provider requests are mocked;
// this suite cannot contact external services or access the operator's .data directory.
const directory = mkdtempSync(path.join(process.cwd(), 'test-results-launch-'));
const originalFetch = globalThis.fetch;
let db: Record<string, any[]> = {},
  clock: string,
  base: string,
  server: any,
  writes: number,
  providerPosts: number,
  failCreate: boolean;
let holdCreate = false,
  releaseProvider: (() => void) | null = null;
let orders: Record<string, any>, payments: Record<string, any>;
const environmentKeys = [
  'INVOZIO_ENFORCE_BILLING',
  'INVOZIO_BILLING_KEY_ID',
  'INVOZIO_BILLING_KEY_SECRET',
  'INVOZIO_BILLING_WEBHOOK_SECRET',
  'INVOZIO_BILLING_TAX_RATE',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'APP_URL',
  'GEMINI_API_KEY',
  'RAZORPAY_ORG_ID',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'RAZORPAY_ACCOUNTS_JSON',
];
const savedEnvironment = Object.fromEntries(
  environmentKeys.map((k) => [k, process.env[k]]),
);
const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
const context = {
  get db() {
    return db;
  },
  id: randomUUID,
  now: () => clock,
  persist: () => {
    writes++;
  },
  fail,
  manager: () => true,
  audit: () => {},
  nextNumber: () => '',
  event: () => {},
};
function app() {
  const service = subscriptionService(context),
    a = express();
  a.post(
    '/api/webhooks/subscriptions/razorpay',
    express.raw({ type: 'application/json' }),
    service.webhook,
  );
  a.use(express.json());
  a.use('/api', publicCommerceRouter(context));
  a.use('/api', (req: any, res, next) => {
    if (!req.headers['x-org'])
      return res.status(401).json({ error: 'Fixture sign-in required' });
    req.user = {
      assignedOrgId: req.headers['x-org'],
      role: req.headers['x-role'] || 'org_admin',
      name: 'Fixture administrator',
    };
    next();
  });
  a.use('/api/billing', service.router);
  a.use('/api', service.gate);
  a.use('/api/operations/integrations', integrationRouter(context));
  a.use('/api', (req, res) => res.json({ ok: true }));
  a.use((e: any, _req: any, res: any, _next: any) =>
    res.status(e.status || 500).json({ error: e.message }),
  );
  return a;
}
before(async () => {
  server = app().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(input);
    if (url.startsWith(base)) return originalFetch(input, init);
    if (!url.startsWith('https://api.razorpay.com/v1/'))
      throw new Error('Unexpected external request in isolated test');
    const u = new URL(url),
      suffix = u.pathname.slice(4);
    let result: any = {};
    if (suffix === 'orders' && init.method === 'POST') {
      providerPosts++;
      const body = JSON.parse(init.body);
      const o = { ...body, id: `order_fixture${providerPosts}` };
      orders[o.id] = o;
      if (holdCreate)
        await new Promise<void>((resolve) => {
          releaseProvider = resolve;
        });
      if (failCreate) {
        failCreate = false;
        throw new Error(
          'Simulated response lost after provider accepted order',
        );
      }
      result = o;
    } else if (suffix === 'orders')
      result = {
        items: Object.values(orders).filter(
          (o: any) => o.receipt === u.searchParams.get('receipt'),
        ),
      };
    else if (/^orders\/[^/]+\/payments$/.test(suffix)) {
      const orderId = suffix.split('/')[1];
      result = {
        items: Object.values(payments).filter(
          (p: any) => p.order_id === orderId,
        ),
      };
    } else if (suffix === 'payments') result = { items: [] };
    else if (suffix.startsWith('payments/'))
      result = payments[suffix.split('/')[1]] || {};
    else throw new Error('Unexpected provider operation');
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;
});
beforeEach(() => {
  for (const k of environmentKeys) delete process.env[k];
  clock = '2026-01-31T10:30:00.000Z';
  writes = 0;
  providerPosts = 0;
  failCreate = false;
  holdCreate = false;
  releaseProvider = null;
  orders = {};
  payments = {};
  for (const key of Object.keys(db)) delete db[key];
  Object.assign(db, {
    organisations: [
      { id: 'old', isActive: true },
      { id: 'demo', demo: true, isActive: true },
    ],
    integration_checks: [],
    store_settings: [],
    store_orders: [],
    products: [],
  });
  initializeBilling(db, clock);
  db.organisations.push(
    { id: 'a', isActive: true },
    { id: 'b', isActive: true },
  );
  startTrial(db, 'a', clock);
  startTrial(db, 'b', clock);
});
after(async () => {
  globalThis.fetch = originalFetch;
  for (const k of environmentKeys) {
    if (savedEnvironment[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnvironment[k];
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
async function req(
  url: string,
  method = 'GET',
  body?: any,
  org = 'a',
  role = 'org_admin',
  headers: Record<string, string> = {},
) {
  const r = await fetch(base + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(org ? { 'x-org': org, 'x-role': role } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, data: await r.json() };
}
const configure = (env = 'test') => {
  process.env.INVOZIO_BILLING_KEY_ID = `rzp_${env}_fixture`;
  process.env.INVOZIO_BILLING_KEY_SECRET = 'fixture-secret';
  process.env.INVOZIO_BILLING_WEBHOOK_SECRET = 'fixture-webhook';
  process.env.INVOZIO_BILLING_TAX_RATE = '18';
};
async function checkout(
  planId = 'business',
  cycle = 'monthly',
  key = randomUUID(),
  org = 'a',
) {
  return req(
    '/billing/checkout',
    'POST',
    { planId, cycle, requestKey: key, amount: 1 },
    org,
  );
}
function captured(order: any, paymentId = 'pay_fixture') {
  const p = {
    id: paymentId,
    order_id: order.providerOrderId,
    amount: order.amount,
    currency: 'INR',
    status: 'captured',
    amount_refunded: 0,
  };
  payments[p.id] = p;
  return p;
}
function callback(order: any, p: any) {
  return {
    paymentId: p.id,
    signature: createHmac('sha256', process.env.INVOZIO_BILLING_KEY_SECRET!)
      .update(`${order.providerOrderId}|${p.id}`)
      .digest('hex'),
  };
}
async function webhook(event: string, payment: any, extra: any = {}) {
  const body = { event, payload: { payment: { entity: payment } }, ...extra };
  return req('/webhooks/subscriptions/razorpay', 'POST', body, '', '', {
    'x-razorpay-signature': createHmac(
      'sha256',
      process.env.INVOZIO_BILLING_WEBHOOK_SECRET!,
    )
      .update(JSON.stringify(body))
      .digest('hex'),
  });
}

test('subscription prices use one catalogue and explicit decimal tax; unknown plans are rejected', () => {
  const q = subscriptionQuote('business', 'annual', '18');
  assert.equal(q.base, 4788);
  assert.equal(q.tax, 861.84);
  assert.equal(q.total, 5649.84);
  assert.equal(
    subscriptionQuote('starter', 'monthly', '0').taxConfigured,
    true,
  );
  assert.equal(subscriptionQuote('starter', 'monthly').taxConfigured, false);
  assert.throws(() => subscriptionQuote('invalid', 'annual'));
  assert.throws(() => subscriptionQuote('starter', 'weekly'));
  for (const rate of ['-1', '101', 'NaN', 'Infinity', 'abc'])
    assert.throws(() => subscriptionQuote('starter', 'monthly', rate));
});
test('monthly and annual terms clamp month-end and leap dates without changing UTC time', () => {
  assert.equal(termEnd(clock, 'monthly'), '2026-02-28T10:30:00.000Z');
  assert.equal(
    termEnd('2024-02-29T17:15:00.000Z', 'annual'),
    '2025-02-28T17:15:00.000Z',
  );
});
test('billing migration preserves original records and is idempotent', () => {
  const row = { id: 'preserve', plan: 'advanced', unknown: { same: true } },
    source: any = { organisations: [row] };
  const original = JSON.stringify(row);
  assert.equal(initializeBilling(source, clock), true);
  assert.equal(initializeBilling(source, clock), false);
  assert.equal(JSON.stringify(row), original);
  assert.equal(
    subscriptionState(source, 'preserve', clock, true).status,
    'legacy',
  );
});
test('new trial expires precisely after 14 days; local preview and legacy access remain usable', () => {
  assert.equal(subscriptionState(db, 'a', clock, true).daysRemaining, 14);
  assert.equal(
    subscriptionState(db, 'a', '2026-02-14T10:30:00.000Z', true).canWrite,
    false,
  );
  assert.equal(
    subscriptionState(db, 'a', '2026-02-14T10:30:00.000Z', false).canWrite,
    true,
  );
  assert.equal(
    subscriptionState(db, 'old', '2099-01-01T00:00:00Z', true).businessFeatures,
    true,
  );
});
test('billing requires authentication and administrator mutations; tenant histories are isolated', async () => {
  assert.equal((await req('/billing', 'GET', undefined, '')).status, 401);
  assert.equal(
    (
      await req(
        '/billing/preference',
        'POST',
        { planId: 'starter', cycle: 'annual' },
        'a',
        'viewer',
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await req('/billing/preference', 'POST', {
        planId: 'invalid',
        cycle: 'annual',
      })
    ).status,
    400,
  );
  const result = await req('/billing/preference', 'POST', {
    planId: 'starter',
    cycle: 'annual',
  });
  assert.equal(result.status, 200);
  assert.equal(db.billing_orders.length, 0);
  assert.equal(subscriptionState(db, 'a', clock, true).status, 'trial');
  assert.equal(
    (await req('/billing', 'GET', undefined, 'b')).data.preference,
    null,
  );
});
test('unconfigured, unassessed-tax, demo and enforced-test checkouts fail without a payment', async () => {
  assert.equal((await checkout()).status, 503);
  configure();
  delete process.env.INVOZIO_BILLING_TAX_RATE;
  assert.equal((await checkout()).status, 503);
  process.env.INVOZIO_BILLING_TAX_RATE = '0';
  assert.equal(
    (await checkout('starter', 'annual', randomUUID(), 'demo')).status,
    409,
  );
  process.env.INVOZIO_ENFORCE_BILLING = 'true';
  assert.equal((await checkout()).status, 503);
  assert.equal(providerPosts, 0);
});
test('server owns checkout amount, tax and idempotency and refuses overlapping pending orders', async () => {
  configure();
  const key = randomUUID(),
    o = await checkout('starter', 'annual', key);
  assert.equal(o.status, 200);
  assert.equal(o.data.amount, 281784);
  assert.equal(providerPosts, 1);
  assert.equal(
    (await checkout('starter', 'annual', key)).data.providerOrderId,
    o.data.providerOrderId,
  );
  assert.equal(providerPosts, 1);
  assert.equal((await checkout('business', 'monthly', key)).status, 409);
  assert.equal((await checkout()).status, 409);
  assert.equal(
    (await req('/billing/orders/' + o.data.id + '/verify', 'POST', {}, 'b'))
      .status,
    404,
  );
  assert.equal(
    (await req('/billing/checkout', 'POST', { planId: 'bad', cycle: 'annual' }))
      .status,
    400,
  );
});
test('reconciliation during an outstanding checkout request cannot downgrade captured access', async () => {
  configure('live');
  holdCreate = true;
  const pending = checkout();
  try {
    for (let i = 0; i < 100 && !releaseProvider; i++)
      await new Promise((r) => setTimeout(r, 5));
    assert.ok(releaseProvider);
    const row = db.billing_orders[0],
      remote = Object.values(orders)[0];
    captured({ providerOrderId: remote.id, amount: remote.amount });
    assert.equal(
      (await req('/billing/orders/' + row.id + '/reconcile', 'POST')).data
        .status,
      'captured',
    );
    releaseProvider!();
    const response = await pending;
    assert.equal(response.data.status, 'captured');
    assert.equal(row.status, 'captured');
    assert.equal(db.billing_periods.length, 1);
  } finally {
    releaseProvider?.();
    await pending;
  }
});
test('callback signatures and exact captured payment details are mandatory', async () => {
  configure();
  const o = (await checkout()).data,
    p = captured(o);
  assert.equal(
    (
      await req(`/billing/orders/${o.id}/verify`, 'POST', {
        paymentId: p.id,
        signature: 'bad',
      })
    ).status,
    400,
  );
  for (const patch of [
    { status: 'authorized' },
    { amount: 1 },
    { currency: 'USD' },
    { order_id: 'order_another' },
    { amount_refunded: 1 },
  ]) {
    payments[p.id] = { ...p, ...patch };
    assert.equal(
      (await req(`/billing/orders/${o.id}/verify`, 'POST', callback(o, p)))
        .status,
      409,
    );
    assert.equal(db.billing_periods.length, 0);
  }
  payments[p.id] = p;
  assert.equal(
    (await req(`/billing/orders/${o.id}/verify`, 'POST', callback(o, p)))
      .status,
    200,
  );
  assert.equal(db.billing_periods.length, 1);
  assert.equal(db.billing_periods[0].end, '2026-02-28T10:30:00.000Z');
});
test('duplicate verification/webhooks grant one term and future renewal starts after the existing term', async () => {
  configure('live');
  const o = (await checkout()).data,
    p = captured(o);
  await req(`/billing/orders/${o.id}/verify`, 'POST', callback(o, p));
  await req(`/billing/orders/${o.id}/verify`, 'POST', callback(o, p));
  await webhook('payment.captured', p);
  await webhook('payment.captured', p);
  assert.equal(db.billing_periods.length, 1);
  const next = (await checkout('starter', 'annual')).data,
    p2 = captured(next, 'pay_second');
  await req(`/billing/orders/${next.id}/verify`, 'POST', callback(next, p2));
  assert.equal(db.billing_periods.length, 2);
  assert.equal(db.billing_periods[1].start, db.billing_periods[0].end);
  assert.equal(db.billing_periods[1].end, '2027-02-28T10:30:00.000Z');
  process.env.INVOZIO_ENFORCE_BILLING = 'true';
  assert.equal((await req('/billing')).data.state.planId, 'business');
});
test('forged webhooks fail; test captures never grant enforced live entitlement', async () => {
  configure();
  assert.equal(
    (
      await req(
        '/webhooks/subscriptions/razorpay',
        'POST',
        { event: 'payment.captured' },
        '',
      )
    ).status,
    401,
  );
  const o = (await checkout()).data,
    p = captured(o);
  assert.equal((await webhook('payment.captured', p)).status, 200);
  assert.equal(subscriptionState(db, 'a', clock, false).status, 'test_active');
  clock = '2026-02-15T10:30:00.000Z';
  assert.equal(subscriptionState(db, 'a', clock, true).status, 'expired');
});
test('merchant rotation cannot verify an order from another account in the same environment', async () => {
  configure();
  const o = (await checkout()).data,
    p = captured(o);
  process.env.INVOZIO_BILLING_KEY_ID = 'rzp_test_anothermerchant';
  assert.equal(
    (await req(`/billing/orders/${o.id}/verify`, 'POST', callback(o, p)))
      .status,
    503,
  );
  assert.equal((await webhook('payment.captured', p)).data.ignored, true);
  assert.equal(db.billing_periods.length, 0);
});
test('a full signed refund revokes its term and late capture cannot reactivate it', async () => {
  configure('live');
  const o = (await checkout()).data,
    p = captured(o);
  await webhook('payment.captured', p);
  assert.equal(
    (await webhook('payment.refunded', { ...p, amount_refunded: p.amount }))
      .status,
    200,
  );
  assert.equal(db.billing_periods[0].status, 'refunded');
  assert.equal(
    (await webhook('payment.captured', p, { created_at: 98765 })).status,
    409,
  );
  assert.equal(db.billing_orders[0].status, 'refunded');
});
test('a refund arriving before capture prevents later activation and reconciliation catches a missed refund', async () => {
  configure('live');
  const o = (await checkout()).data,
    p = captured(o);
  assert.equal(
    (await webhook('payment.refunded', { ...p, amount_refunded: p.amount }))
      .status,
    200,
  );
  assert.equal((await webhook('payment.captured', p)).status, 409);
  assert.equal(db.billing_periods.length, 0);
  const next = (await checkout()).data,
    p2 = captured(next, 'pay_new');
  await webhook('payment.captured', p2);
  payments[p2.id] = { ...p2, amount_refunded: p2.amount };
  assert.equal(
    (await req('/billing/orders/' + next.id + '/reconcile', 'POST')).data
      .status,
    'refunded',
  );
  assert.equal(db.billing_periods[0].status, 'refunded');
});
test('lost checkout responses reconcile by receipt without creating duplicate orders', async () => {
  configure();
  failCreate = true;
  const key = randomUUID();
  assert.equal((await checkout('starter', 'monthly', key)).status, 502);
  assert.equal(db.billing_orders[0].status, 'unknown');
  assert.equal((await checkout()).status, 409);
  const row = db.billing_orders[0];
  const rec = await req(`/billing/orders/${row.id}/reconcile`, 'POST');
  assert.equal(rec.status, 200);
  assert.equal(row.status, 'created');
  assert.equal(providerPosts, 1);
  const p = captured({
    providerOrderId: row.providerOrderId,
    amount: row.amountPaise,
  });
  assert.equal(
    (await req(`/billing/orders/${row.id}/reconcile`, 'POST')).data.status,
    'captured',
  );
  assert.equal(db.billing_periods[0].paymentId, p.id);
});
test('enforcement preserves reads, billing/recovery and legacy writes while blocking expired mutations', async () => {
  process.env.INVOZIO_ENFORCE_BILLING = 'true';
  clock = '2026-03-01T00:00:00.000Z';
  assert.equal((await req('/data/customers/new', 'PUT', {})).status, 402);
  assert.equal((await req('/workspace')).status, 200);
  assert.equal((await req('/billing')).status, 200);
  assert.equal((await req('/operations/recovery', 'POST')).status, 200);
  assert.equal(
    (await req('/data/customers/new', 'PUT', {}, 'old')).status,
    200,
  );
});
test('Starter permits basic records and blocks Business mutations across every published advanced API', async () => {
  process.env.INVOZIO_ENFORCE_BILLING = 'true';
  db.billing_periods.push({
    orgId: 'a',
    planId: 'starter',
    status: 'active',
    environment: 'live',
    start: clock,
    end: termEnd(clock, 'monthly'),
  });
  assert.equal((await req('/data/customers/new', 'PUT', {})).status, 200);
  for (const url of [
    '/commerce/credit-notes',
    '/operations/stock-transfers',
    '/operations/store-settings',
    '/operations/loyalty/redeem',
    '/gst/returns',
    '/recurring',
    '/reconciliation/import',
    '/data/users/new',
  ]) {
    assert.equal((await req(url, 'POST', {})).status, 402, url);
    assert.equal(requiredPlanFeature(url, 'GET', {}), null);
  }
  assert.equal(
    (await req('/data/products/new', 'PUT', { trackStock: true })).status,
    402,
  );
  assert.equal(
    (
      await req('/data/organisations/a', 'PUT', {
        reminders: { enabled: true },
      })
    ).status,
    402,
  );
});
test('expired published catalogues remain readable and refuse new public orders', async () => {
  process.env.INVOZIO_ENFORCE_BILLING = 'true';
  clock = '2026-03-01T00:00:00.000Z';
  db.store_settings.push({
    id: 'store',
    orgId: 'a',
    slug: 'fixture',
    published: true,
    title: 'Fixture',
    productIds: [],
  });
  assert.equal(
    (await req('/catalogue/fixture', 'GET', undefined, '')).status,
    200,
  );
  assert.equal(
    (
      await req(
        '/catalogue/fixture/orders',
        'POST',
        { requestKey: randomUUID() },
        '',
      )
    ).status,
    409,
  );
  assert.equal(db.store_orders.length, 0);
});
test('integration status hides all credentials and sanitized URLs never contain user information', async () => {
  configure();
  process.env.APP_URL =
    'https://secret:password@example.test/private?token=secret';
  process.env.RESEND_API_KEY = 'private-provider-key';
  const output = JSON.stringify(integrationReadiness('a'));
  assert.ok(!output.includes('fixture-secret'));
  assert.ok(!output.includes('private-provider-key'));
  assert.ok(!output.includes('password'));
  assert.equal(integrationReadiness('a').origin, null);
  assert.equal(
    (await req('/operations/integrations', 'GET', undefined, 'a', 'manager'))
      .status,
    403,
  );
  assert.equal(
    (await req('/operations/integrations/messaging/check', 'POST')).status,
    409,
  );
});
test('read-only provider checks save scoped results, enforce cooldown and send no payment', async () => {
  configure();
  clock = new Date().toISOString();
  const local = await req('/operations/integrations/local-ocr/check', 'POST');
  assert.equal(local.data.status, 'verified-local');
  assert.equal(
    (await req('/operations/integrations/local-ocr/check', 'POST')).status,
    429,
  );
  assert.equal(
    (await req('/operations/integrations/subscription-payments/check', 'POST'))
      .data.status,
    'reachable',
  );
  assert.equal(providerPosts, 0);
  assert.equal(
    (await req('/operations/integrations', 'GET', undefined, 'b')).data.tests
      .length,
    0,
  );
});

function recoveryFixture() {
  const dir = mkdtempSync(path.join(directory, 'source-'));
  const storage = new WorkspaceStorage(dir);
  const name = `${randomUUID()}.pdf`,
    bytes = Buffer.from('%PDF-1.4 synthetic original');
  mkdirSync(path.join(dir, 'gst-documents'));
  writeFileSync(path.join(dir, 'gst-documents', name), bytes);
  storage.save({
    organisations: [{ id: 'a', name: 'Synthetic' }],
    invoices: [{ id: 'invoice', orgId: 'a', grandTotal: 1180 }],
    gst_uploads: [
      {
        id: 'upload',
        orgId: 'a',
        storageName: name,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    ],
    sessions: [{ id: 'session', orgId: 'a', tokenHash: 'fixture' }],
    portal_tokens: [{ id: 'portal', orgId: 'a' }],
    reset_tokens: [{ id: 'reset', orgId: 'a' }],
  });
  return { dir, storage, name, bytes };
}
test('recovery bundle covers a consistent database and every referenced original with hashes', async () => {
  const f = recoveryFixture();
  try {
    const result = await createRecoveryBundle(f.storage),
      bundle = path.join(f.dir, 'recovery', result.id);
    assert.equal(result.fileCount, 2);
    assert.equal(recoveryBundles(f.dir)[0].id, result.id);
    const check = await verifyRecoveryBundle(bundle, 'a');
    assert.equal(check.verified, true);
    assert.equal(check.checkedFiles, 2);
    assert.deepEqual(
      readFileSync(path.join(bundle, 'gst-documents', f.name)),
      f.bytes,
    );
  } finally {
    f.storage.close();
  }
});
test('tampered originals and unsafe manifest paths fail verification', async () => {
  const f = recoveryFixture();
  try {
    const result = await createRecoveryBundle(f.storage),
      bundle = path.join(f.dir, 'recovery', result.id);
    writeFileSync(path.join(bundle, 'gst-documents', f.name), 'altered');
    await assert.rejects(() => verifyRecoveryBundle(bundle), /integrity/);
    const manifest = JSON.parse(
      readFileSync(path.join(bundle, 'manifest.json'), 'utf8'),
    );
    manifest.files[0].name = '../outside.sqlite';
    writeFileSync(path.join(bundle, 'manifest.json'), JSON.stringify(manifest));
    await assert.rejects(() => verifyRecoveryBundle(bundle), /Unsafe/);
  } finally {
    f.storage.close();
  }
});
test('a missing or corrupted source original prevents a completed bundle', async () => {
  const f = recoveryFixture();
  try {
    writeFileSync(path.join(f.dir, 'gst-documents', f.name), 'changed source');
    await assert.rejects(() => createRecoveryBundle(f.storage), /hash differs/);
    assert.equal(recoveryBundles(f.dir).length, 0);
  } finally {
    f.storage.close();
  }
});
test('restore dry run does not create a target; applying preserves previous files and invalidates access tokens', async () => {
  const f = recoveryFixture();
  try {
    const result = await createRecoveryBundle(f.storage),
      bundle = path.join(f.dir, 'recovery', result.id),
      target = path.join(directory, `target-${randomUUID()}`);
    const dry = await restoreRecoveryBundle(bundle, target);
    assert.equal(dry.applied, false);
    assert.equal(existsSync(target), false);
    mkdirSync(target);
    writeFileSync(path.join(target, 'keep.txt'), 'previous records');
    const applied = await restoreRecoveryBundle(bundle, target, true);
    assert.equal(applied.applied, true);
    assert.equal(
      readFileSync(path.join(applied.previous!, 'keep.txt'), 'utf8'),
      'previous records',
    );
    const restored = new DatabaseSync(path.join(target, 'workspace.sqlite'));
    try {
      assert.equal(
        (
          restored
            .prepare(
              "SELECT COUNT(*) AS n FROM records WHERE collection IN ('sessions','portal_tokens','reset_tokens')",
            )
            .get() as any
        ).n,
        0,
      );
      assert.equal(
        (
          restored
            .prepare(
              "SELECT COUNT(*) AS n FROM records WHERE collection='invoices'",
            )
            .get() as any
        ).n,
        1,
      );
    } finally {
      restored.close();
    }
    assert.deepEqual(
      readFileSync(path.join(target, 'gst-documents', f.name)),
      f.bytes,
    );
  } finally {
    f.storage.close();
  }
});
test('live process lease blocks both second startup and restore; releasing permits acquisition', async () => {
  const f = recoveryFixture();
  try {
    const result = await createRecoveryBundle(f.storage),
      bundle = path.join(f.dir, 'recovery', result.id),
      release = acquireWorkspaceLease(f.dir);
    try {
      assert.throws(() => acquireWorkspaceLease(f.dir), /Another process/);
      await assert.rejects(
        () => restoreRecoveryBundle(bundle, f.dir, true),
        /Stop the application/,
      );
    } finally {
      release();
    }
    const releaseAgain = acquireWorkspaceLease(f.dir);
    releaseAgain();
    assert.equal(existsSync(path.join(f.dir, 'workspace.lock')), false);
  } finally {
    f.storage.close();
  }
});
