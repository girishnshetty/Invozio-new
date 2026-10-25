import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import path from 'node:path';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { ipKeyGenerator } from 'express-rate-limit';
import {
  productionConfig,
  isOperator,
  assertOperatorAccounts,
} from '../api/productionConfig';
import {
  installProductionHttp,
  serveProductionAssets,
  runtimeError,
  BoundedRateStore,
} from '../api/productionHttp';
import { WorkspaceStorage } from '../api/storage';
import { createMaintenance } from '../api/maintenance';
import { recoveryBundles } from '../api/recovery';
import {
  beginDrain,
  isDraining,
  trackWork,
  drainWork,
  onDrain,
  backgroundCount,
} from '../api/lifecycle';

// No operator database, accounts, messages or payments are used by this suite.
const directory = mkdtempSync(
  path.join(process.cwd(), 'test-results-hardening-'),
);
const productionEnv = {
  NODE_ENV: 'production',
  APP_URL: 'https://app.example.test',
  INVOZIO_DATA_DIR: path.join(directory, 'private'),
  INVOZIO_TRUST_PROXY: 'loopback',
  INVOZIO_RECOVERY_INTERVAL_HOURS: '0',
};
async function httpFixture(overrides: any = {}, prod = false) {
  const config = productionConfig(
    prod
      ? { ...productionEnv, ...overrides }
      : { NODE_ENV: 'test', INVOZIO_ACCESS_LOG: 'true', ...overrides },
  );
  const logs: any[] = [],
    state = { ready: true, draining: false };
  const app = express();
  const counters = installProductionHttp(app, config, {
    ready: () => state.ready,
    draining: () => state.draining,
    diagnostics: () => ({ fixture: true }),
    sink: (event, fields) => logs.push({ event, ...fields }),
  });
  app.use(express.json({ limit: 128 }));
  app.post('/api/unavailable', () => {
    throw Object.assign(new Error('Configure the service first.'), {
      status: 503,
    });
  });
  app.post('/api/throw', () => {
    throw new Error('private-error-password-and-token');
  });
  app.use('/api', (req, res) => res.json({ ok: true }));
  const dist = path.join(directory, randomUUID());
  mkdirSync(path.join(dist, 'assets'), { recursive: true });
  writeFileSync(
    path.join(dist, 'index.html'),
    '<!doctype html><html>public application</html>',
  );
  writeFileSync(path.join(dist, 'server.cjs'), 'private server code');
  writeFileSync(path.join(dist, 'server.cjs.map'), 'private source map');
  writeFileSync(path.join(dist, 'favicon.svg'), '<svg/>');
  writeFileSync(
    path.join(dist, 'assets', 'app-hash.js'),
    'console.log("public module")',
  );
  serveProductionAssets(app, dist);
  app.use(runtimeError);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const headers = prod
    ? {
        Host: 'app.example.test',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'app.example.test',
      }
    : {};
  const request = (url: string, init: any = {}) =>
    fetch(base + url, {
      ...init,
      headers: { ...headers, ...init.headers },
      signal: AbortSignal.timeout(5000),
    });
  return {
    request,
    base,
    state,
    logs,
    counters,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
test('production preflight rejects missing HTTPS, implicit/unsafe storage and malformed origins', () => {
  for (const env of [
    { NODE_ENV: 'production' },
    { ...productionEnv, APP_URL: 'http://app.example.test' },
    { ...productionEnv, INVOZIO_DATA_DIR: '.data' },
    { ...productionEnv, INVOZIO_DATA_DIR: path.resolve('dist/private') },
    { ...productionEnv, APP_URL: 'https://user:secret@app.example.test/' },
    { ...productionEnv, APP_URL: 'https://app.example.test/?secret=1' },
    { ...productionEnv, APP_URL: 'https://app.example.test/subpath' },
  ])
    assert.throws(() => productionConfig(env));
  assert.equal(productionConfig(productionEnv).production, true);
});
test('proxy configuration refuses trust-all/hop counts and accepts explicit IP subnets', () => {
  for (const value of [
    'true',
    '1',
    '0.0.0.0/0',
    '::/0',
    '192.0.2.1/99',
    'not-a-proxy',
  ])
    assert.throws(() =>
      productionConfig({ ...productionEnv, INVOZIO_TRUST_PROXY: value }),
    );
  assert.deepEqual(
    productionConfig({
      ...productionEnv,
      INVOZIO_TRUST_PROXY: 'loopback,192.0.2.0/24',
    }).trustProxy,
    ['loopback', '192.0.2.0/24'],
  );
});
test('production validates optional service completeness, billing and bounded time/rate settings', () => {
  for (const extra of [
    { INVOZIO_STORAGE: 'json' },
    { INVOZIO_BILLING_KEY_SECRET: 'only-one-key' },
    { INVOZIO_ENFORCE_BILLING: 'true' },
    { INVOZIO_BILLING_TAX_RATE: 'NaN' },
    { RESEND_API_KEY: 'partial' },
    { INVOZIO_METRICS_TOKEN: 'short' },
    { PORT: '0' },
    { INVOZIO_API_RATE_LIMIT: '0' },
    { INVOZIO_SHUTDOWN_TIMEOUT_MS: '1' },
    { INVOZIO_RECOVERY_INTERVAL_HOURS: '-1' },
  ])
    assert.throws(() => productionConfig({ ...productionEnv, ...extra }));
  assert.equal(productionConfig({ NODE_ENV: 'test' }).recoveryHours, 0);
  assert.equal(
    productionConfig({
      ...productionEnv,
      INVOZIO_RECOVERY_INTERVAL_HOURS: undefined,
    }).recoveryHours,
    24,
  );
});
test('bounded limiter expires keys, saturates counts and fails closed at capacity', () => {
  let time = 0;
  const store = new BoundedRateStore(100, 2, 2, () => time);
  assert.equal(store.increment('a').totalHits, 1);
  store.increment('a');
  assert.equal(store.increment('a').totalHits, 3);
  assert.equal(store.increment('a').totalHits, 3);
  store.increment('b');
  assert.equal(store.increment('c').totalHits, 3);
  assert.equal(store.size, 2);
  time = 101;
  assert.equal(store.increment('c').totalHits, 1);
  assert.equal(store.size, 1);
  store.resetKey('c');
  assert.equal(store.size, 0);
  assert.equal(
    ipKeyGenerator('2001:db8:abcd:1234::1'),
    ipKeyGenerator('2001:db8:abcd:12ff::2'),
  );
});
test('public assets are allowlisted; runtime code, maps, private paths and arbitrary SPA fallbacks are denied', async () => {
  const f = await httpFixture();
  try {
    for (const url of [
      '/server.cjs',
      '/server.cjs.map',
      '/gst-worker.cjs',
      '/recovery.mjs',
      '/preflight.mjs',
      '/assets/app-hash.js.map',
      '/.data/workspace.sqlite',
      '/%252e%2564ata/workspace.sqlite',
      '/package.json',
      '/recovery/manifest.json',
    ])
      assert.equal((await f.request(url)).status, 403, url);
    assert.equal((await f.request('/')).status, 200);
    assert.equal((await f.request('/pricing')).status, 200);
    assert.equal((await f.request('/shop/fixture')).status, 200);
    const asset = await f.request('/assets/app-hash.js');
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('Cache-Control') || '', /immutable/);
    assert.equal((await f.request('/unknown-page')).status, 404);
    const missing = await f.request('/assets/missing.js');
    assert.equal(missing.status, 404);
    assert.ok(!(await missing.text()).includes(directory));
  } finally {
    await f.close();
  }
});
test('production security headers protect scripts, frames, browser permissions and cache boundaries', async () => {
  const f = await httpFixture({}, true);
  try {
    const r = await f.request('/');
    assert.equal(r.status, 200);
    const csp = r.headers.get('Content-Security-Policy') || '';
    assert.match(csp, /script-src 'self' https:\/\/checkout.razorpay.com/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp));
    assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.match(r.headers.get('Strict-Transport-Security') || '', /max-age=/);
    assert.match(r.headers.get('Permissions-Policy') || '', /camera=\(\)/);
    assert.match(
      (await f.request('/api/session')).headers.get('Cache-Control') || '',
      /no-store/,
    );
  } finally {
    await f.close();
  }
});
test('production requires HTTPS and canonical host while liveness/readiness stay usable by internal probes', async () => {
  const f = await httpFixture({}, true);
  try {
    assert.equal((await fetch(f.base + '/api/session')).status, 426);
    assert.equal(
      (
        await f.request('/api/session', {
          headers: { 'X-Forwarded-Host': 'attacker.example.test' },
        })
      ).status,
      421,
    );
    assert.equal((await fetch(f.base + '/api/health')).status, 200);
    assert.equal((await fetch(f.base + '/api/ready')).status, 200);
  } finally {
    await f.close();
  }
  const untrusted = await httpFixture({ INVOZIO_TRUST_PROXY: 'false' }, true);
  try {
    assert.equal((await untrusted.request('/api/session')).status, 426);
  } finally {
    await untrusted.close();
  }
});
test('readiness reports failures/draining without leaking storage details', async () => {
  const f = await httpFixture();
  try {
    f.state.ready = false;
    let r = await f.request('/api/ready');
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { status: 'not_ready' });
    f.state.ready = true;
    f.state.draining = true;
    assert.equal((await f.request('/api/ready')).status, 503);
    assert.equal((await f.request('/api/health')).status, 200);
    assert.equal((await f.request('/api/session')).status, 503);
  } finally {
    await f.close();
  }
});
test('request throttling includes retry headers and forwarded IPs cannot bypass an untrusted proxy', async () => {
  const f = await httpFixture({ INVOZIO_API_RATE_LIMIT: '10' });
  try {
    for (let i = 0; i < 10; i++)
      assert.equal(
        (
          await f.request('/api/session', {
            headers: { 'X-Forwarded-For': `192.0.2.${i}` },
          })
        ).status,
        200,
      );
    const denied = await f.request('/api/session');
    assert.equal(denied.status, 429);
    assert.ok(Number(denied.headers.get('Retry-After')) > 0);
    assert.ok(denied.headers.get('RateLimit'));
    assert.equal(f.counters.rateLimited, 1);
    assert.equal((await f.request('/api/health')).status, 200);
  } finally {
    await f.close();
  }
});
test('password recovery has a separate small budget and signup can be closed without closing login', async () => {
  const f = await httpFixture({ INVOZIO_SIGNUP_ENABLED: 'false' });
  try {
    assert.equal(
      (await f.request('/api/auth/signup', { method: 'POST' })).status,
      403,
    );
    assert.equal(
      (await f.request('/api/auth/login', { method: 'POST' })).status,
      200,
    );
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await f.request('/api/auth/reset-request', { method: 'POST' })).status,
        200,
      );
    assert.equal(
      (await f.request('/api/auth/reset-request', { method: 'POST' })).status,
      429,
    );
  } finally {
    await f.close();
  }
});
test('request IDs are server-generated and logs omit tokens, queries, credentials and customer bodies', async () => {
  const f = await httpFixture();
  try {
    const secret = 'synthetic-private-customer-password';
    const r = await f.request(`/api/portal/${secret}?reset=${secret}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + secret,
        'X-Request-ID': secret,
      },
      body: JSON.stringify({ customer: secret }),
    });
    assert.match(r.headers.get('X-Request-ID') || '', /^[a-f0-9-]{36}$/);
    await r.text();
    assert.equal(f.logs.length, 1);
    assert.equal(f.logs[0].family, 'portal');
    assert.ok(!JSON.stringify(f.logs).includes(secret));
  } finally {
    await f.close();
  }
});
test('metrics require an independently configured bearer token and expose no provider credentials', async () => {
  const original = process.env.INVOZIO_METRICS_TOKEN;
  const f = await httpFixture();
  try {
    delete process.env.INVOZIO_METRICS_TOKEN;
    assert.equal((await f.request('/api/metrics')).status, 404);
    process.env.INVOZIO_METRICS_TOKEN = 'metrics-fixture-token-'.repeat(3);
    assert.equal((await f.request('/api/metrics')).status, 401);
    const r = await f.request('/api/metrics', {
      headers: { Authorization: `Bearer ${process.env.INVOZIO_METRICS_TOKEN}` },
    });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.fixture, true);
    assert.ok(
      !JSON.stringify(data).includes(process.env.INVOZIO_METRICS_TOKEN),
    );
  } finally {
    if (original === undefined) delete process.env.INVOZIO_METRICS_TOKEN;
    else process.env.INVOZIO_METRICS_TOKEN = original;
    await f.close();
  }
});
test('malformed, oversized and unexpected errors return safe JSON with correlation IDs', async () => {
  const f = await httpFixture();
  try {
    const invalid = await f.request('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"password":"private-malformed',
    });
    assert.equal(invalid.status, 400);
    assert.equal(
      (await invalid.json()).error,
      'Request body must be valid JSON.',
    );
    const large = await f.request('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: 'x'.repeat(200) }),
    });
    assert.equal(large.status, 413);
    const unavailable = await f.request('/api/unavailable', { method: 'POST' });
    assert.equal(unavailable.status, 503);
    assert.equal(
      (await unavailable.json()).error,
      'Configure the service first.',
    );
    const unexpected = await f.request('/api/throw', { method: 'POST' });
    assert.equal(unexpected.status, 500);
    const body = await unexpected.json();
    assert.ok(body.requestId);
    assert.ok(
      !JSON.stringify(body).includes('private-error-password-and-token'),
    );
  } finally {
    await f.close();
  }
});
test('operator access uses immutable IDs, not editable email claims', () => {
  const admin = {
    id: 'existing-operator',
    role: 'org_admin',
    email: 'owner@example.test',
  };
  assert.equal(isOperator(admin, { NODE_ENV: 'test' }), true);
  assert.equal(isOperator(admin, { NODE_ENV: 'production' }), false);
  assert.equal(
    isOperator(admin, {
      NODE_ENV: 'production',
      INVOZIO_OPERATOR_EMAILS: admin.email,
    }),
    false,
  );
  assert.equal(
    isOperator(admin, {
      NODE_ENV: 'production',
      INVOZIO_OPERATOR_USER_IDS: admin.id,
    }),
    true,
  );
  assert.equal(
    isOperator(
      { ...admin, role: 'staff' },
      { NODE_ENV: 'production', INVOZIO_OPERATOR_USER_IDS: admin.id },
    ),
    false,
  );
  assert.equal(
    isOperator({ role: 'org_admin' }, { NODE_ENV: 'production' }),
    false,
  );
});
test('operator assignment requires an existing active real administrator', () => {
  const user = {
      id: 'owner',
      role: 'org_admin',
      assignedOrgId: 'org',
      isActive: true,
    },
    org = { id: 'org', isActive: true };
  assert.doesNotThrow(() =>
    assertOperatorAccounts({ users: [user], organisations: [org] }, ['owner']),
  );
  for (const patch of [{ role: 'staff' }, { isActive: false }, { demo: true }])
    assert.throws(() =>
      assertOperatorAccounts(
        { users: [{ ...user, ...patch }], organisations: [org] },
        ['owner'],
      ),
    );
  assert.throws(() =>
    assertOperatorAccounts({ users: [user], organisations: [org] }, [
      'missing',
    ]),
  );
});
test('storage readiness probes make no persistent records and fail after storage is closed', () => {
  const dir = path.join(directory, randomUUID()),
    storage = new WorkspaceStorage(dir);
  storage.save({ organisations: [{ id: 'fixture' }] });
  assert.equal(storage.probe(), true);
  assert.ok(!readdirSync(dir).some((f) => f.startsWith('.probe-')));
  assert.equal(storage.load().organisations.length, 1);
  storage.close();
  assert.throws(() => storage.probe(), /closed/);
});
test('automatic complete backups avoid overlapping ticks and skip a recently created bundle', async () => {
  const dir = path.join(directory, randomUUID()),
    storage = new WorkspaceStorage(dir);
  storage.save({ organisations: [{ id: 'fixture' }] });
  let resolve!: () => void,
    calls = 0;
  const worker = createMaintenance(
    storage,
    () => {
      calls++;
      return new Promise<void>((r) => {
        resolve = r;
      });
    },
    1,
  );
  try {
    const first = worker.tick();
    await worker.tick();
    assert.equal(calls, 1);
    resolve();
    await first;
    assert.equal(recoveryBundles(dir).length, 1);
    assert.ok(
      createMaintenance(storage, async () => {}, 0).status().recovery
        .lastSuccessAt,
    );
    assert.equal(worker.status().recovery.consecutiveFailures, 0);
    const second = worker.tick();
    resolve();
    await second;
    assert.equal(recoveryBundles(dir).length, 1);
  } finally {
    worker.stop();
    storage.close();
  }
});
test('failed background work is visible and never reported as successful delivery or backup', async () => {
  const dir = path.join(directory, randomUUID()),
    storage = new WorkspaceStorage(dir);
  storage.save({
    organisations: [{ id: 'fixture' }],
    gst_uploads: [
      { id: 'bad', storageName: randomUUID() + '.pdf', sha256: '0'.repeat(64) },
    ],
  });
  const worker = createMaintenance(
    storage,
    async () => {
      throw new Error('synthetic-secret');
    },
    1,
  );
  try {
    await worker.tick();
    assert.equal(worker.status().jobs.consecutiveFailures, 1);
    assert.equal(worker.status().recovery.consecutiveFailures, 1);
    assert.equal(worker.status().recovery.lastSuccessAt, null);
  } finally {
    worker.stop();
    storage.close();
  }
});
test('real workspace sessions are private, revocable and operator endpoints remain isolated', async () => {
  process.env.NODE_ENV = 'test';
  process.env.INVOZIO_DATA_DIR = path.join(directory, 'auth-workspace');
  process.env.INVOZIO_STORAGE = 'sqlite';
  delete process.env.INVOZIO_ENFORCE_BILLING;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  const { workspaceRouter, workspaceStorage } =
    await import('../api/workspace');
  const app = express();
  app.use('/api', workspaceRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  const request = async (
    url: string,
    method = 'GET',
    body?: any,
    cookie = '',
  ) => {
    const r = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      ...(body && !['GET', 'HEAD'].includes(method)
        ? { body: JSON.stringify(body) }
        : {}),
    });
    return {
      status: r.status,
      data: await r.json(),
      cookie: r.headers.get('set-cookie')?.split(';')[0] || '',
    };
  };
  try {
    const a = await request('/auth/signup', 'POST', {
      name: 'Fixture A',
      businessName: 'Fixture A',
      email: 'hardening-a@example.test',
      password: 'test-password-123',
    });
    const b = await request('/auth/signup', 'POST', {
      name: 'Fixture B',
      businessName: 'Fixture B',
      email: 'hardening-b@example.test',
      password: 'test-password-123',
    });
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    const a2 = await request('/auth/login', 'POST', {
      email: 'hardening-a@example.test',
      password: 'test-password-123',
    });
    const sessions = await request(
      '/auth/sessions',
      'GET',
      undefined,
      a2.cookie,
    );
    assert.equal(sessions.data.sessions.length, 2);
    assert.equal(
      sessions.data.sessions.filter((s: any) => s.current).length,
      1,
    );
    assert.ok(!JSON.stringify(sessions.data).includes('tokenHash'));
    const other = sessions.data.sessions.find((s: any) => !s.current),
      current = sessions.data.sessions.find((s: any) => s.current);
    assert.equal(
      (
        await request(
          '/auth/sessions/' + other.id,
          'DELETE',
          undefined,
          b.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await request(
          '/auth/sessions/' + current.id,
          'DELETE',
          undefined,
          a2.cookie,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await request(
          '/auth/sessions/' + other.id,
          'DELETE',
          undefined,
          a2.cookie,
        )
      ).status,
      200,
    );
    assert.equal(
      (await request('/workspace', 'GET', undefined, a.cookie)).status,
      401,
    );
    const a3 = await request('/auth/login', 'POST', {
      email: 'hardening-a@example.test',
      password: 'test-password-123',
    });
    assert.equal(
      (await request('/auth/sessions/revoke-others', 'POST', {}, a3.cookie))
        .data.revoked,
      1,
    );
    assert.equal(
      (await request('/workspace', 'GET', undefined, a2.cookie)).status,
      401,
    );
    assert.equal(
      (await request('/workspace', 'GET', undefined, a3.cookie)).status,
      200,
    );
    const teamId = randomUUID();
    assert.equal(
      (
        await request(
          '/data/users/' + teamId,
          'PUT',
          {
            name: 'Workspace administrator',
            email: 'same-team@example.test',
            role: 'org_admin',
            isActive: true,
            password: 'test-password-123',
          },
          a3.cookie,
        )
      ).status,
      200,
    );
    const team = await request('/auth/login', 'POST', {
      email: 'same-team@example.test',
      password: 'test-password-123',
    });
    process.env.NODE_ENV = 'production';
    delete process.env.INVOZIO_OPERATOR_USER_IDS;
    for (const url of [
      '/operations/status',
      '/operations/recovery',
      '/operations/backup',
    ])
      assert.equal(
        (
          await request(
            url,
            url.endsWith('backup') ? 'POST' : 'GET',
            {},
            a3.cookie,
          )
        ).status,
        403,
      );
    process.env.INVOZIO_OPERATOR_USER_IDS = a.data.user.id;
    assert.equal(
      (
        await request(
          '/data/users/' + a.data.user.id,
          'PUT',
          { password: 'hijack-password' },
          team.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          '/data/users/' + a.data.user.id,
          'DELETE',
          undefined,
          team.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (await request('/operations/status', 'GET', undefined, team.cookie))
        .status,
      403,
    );
    assert.equal(
      (await request('/operations/status', 'GET', undefined, a3.cookie)).status,
      200,
    );
    assert.equal(
      (await request('/operations/status', 'GET', undefined, b.cookie)).status,
      403,
    );
    process.env.NODE_ENV = 'test';
    const originalFetch = globalThis.fetch;
    process.env.RESEND_API_KEY = 'test-only';
    process.env.EMAIL_FROM = 'fixture@example.test';
    process.env.APP_URL = base;
    let sends = 0;
    globalThis.fetch = (async (input: any, init: any) => {
      if (String(input) === 'https://api.resend.com/emails') {
        sends++;
        throw new Error('provider-private-error');
      }
      return originalFetch(input, init);
    }) as any;
    try {
      for (let i = 0; i < 5; i++)
        assert.equal(
          (
            await request('/auth/reset-request', 'POST', {
              email: 'hardening-a@example.test',
            })
          ).status,
          200,
        );
      assert.equal(sends, 3);
      assert.deepEqual(
        (
          await request('/auth/reset-request', 'POST', {
            email: 'unknown@example.test',
          })
        ).data,
        (
          await request('/auth/reset-request', 'POST', {
            email: 'hardening-a@example.test',
          })
        ).data,
      );
      assert.equal(
        (
          await request('/auth/reset', 'POST', {
            token: 'invalid',
            password: 'x'.repeat(201),
          })
        ).status,
        400,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  } finally {
    process.env.NODE_ENV = 'test';
    await new Promise<void>((resolve) => server.close(() => resolve()));
    workspaceStorage.close();
  }
});
test('shutdown drains tracked work before running worker cleanup hooks', async () => {
  let finish!: () => void,
    cleaned = false;
  const pending = new Promise<void>((r) => {
    finish = r;
  });
  trackWork(pending);
  const remove = onDrain(() => {
    cleaned = true;
  });
  beginDrain();
  assert.equal(isDraining(), true);
  const drained = drainWork();
  assert.equal(cleaned, false);
  assert.equal(backgroundCount(), 1);
  finish();
  await drained;
  assert.equal(cleaned, true);
  assert.equal(backgroundCount(), 0);
  remove();
});
