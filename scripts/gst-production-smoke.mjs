import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID, scryptSync, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import net from 'node:net';

// The compiled app and extraction worker use a fresh isolated database, never .data.
const directory = mkdtempSync(
  path.join(process.cwd(), 'test-results-production-'),
);
const portServer = net.createServer();
await new Promise((resolve) => portServer.listen(0, '127.0.0.1', resolve));
const port = portServer.address().port;
await new Promise((resolve) => portServer.close(resolve));
const fixtureEmail = `gst-smoke-${randomUUID()}@example.test`;
const operatorId = randomUUID(),
  operatorOrg = randomUUID(),
  operatorPassword = randomUUID(),
  operatorEmail = `operator-${randomUUID()}@example.test`,
  salt = randomBytes(16).toString('hex');
const seeded = new DatabaseSync(path.join(directory, 'workspace.sqlite'));
seeded.exec(
  'CREATE TABLE records (collection TEXT NOT NULL, record_id TEXT NOT NULL, organisation_id TEXT, position INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(collection,record_id));CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);',
);
for (const [collection, row] of [
  [
    'organisations',
    { id: operatorOrg, name: 'Operator fixture', isActive: true },
  ],
  [
    'users',
    {
      id: operatorId,
      assignedOrgId: operatorOrg,
      name: 'Operator fixture',
      email: operatorEmail,
      isActive: true,
      role: 'org_admin',
      passwordHash:
        salt + ':' + scryptSync(operatorPassword, salt, 64).toString('hex'),
    },
  ],
])
  seeded
    .prepare('INSERT INTO records VALUES(?,?,?,?,?)')
    .run(
      collection,
      row.id,
      collection === 'users' ? operatorOrg : null,
      0,
      JSON.stringify(row),
    );
seeded.prepare('INSERT INTO metadata VALUES(?,?)').run('initialized', '1');
seeded.close();
const smokeEnvironment = {
  ...process.env,
  INVOZIO_ENFORCE_BILLING: 'false',
  INVOZIO_BILLING_KEY_ID: '',
  INVOZIO_BILLING_KEY_SECRET: '',
  INVOZIO_BILLING_WEBHOOK_SECRET: '',
  INVOZIO_BILLING_TAX_RATE: '',
  RESEND_API_KEY: '',
  EMAIL_FROM: '',
  GEMINI_API_KEY: '',
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: '',
  RAZORPAY_ACCOUNTS_JSON: '',
  APP_URL: 'https://app.example.test',
  INVOZIO_TRUST_PROXY: 'loopback',
  INVOZIO_OPERATOR_USER_IDS: operatorId,
  INVOZIO_OPERATOR_EMAILS: '',
  INVOZIO_RECOVERY_INTERVAL_HOURS: '0',
  INVOZIO_METRICS_TOKEN: randomUUID() + randomUUID(),
  HOST: '127.0.0.1',
};
const child = spawn(process.execPath, ['dist/server.cjs'], {
  cwd: process.cwd(),
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  env: {
    ...smokeEnvironment,
    PORT: String(port),
    NODE_ENV: 'production',
    INVOZIO_DATA_DIR: directory,
    INVOZIO_STORAGE: 'sqlite',
  },
});
const base = `http://127.0.0.1:${port}`;
let output = '';
child.stdout.on('data', (chunk) => {
  output = (output + chunk.toString()).slice(-500000);
});
child.stderr.on('data', () => {});
const proxyFetch = (url, init = {}) =>
  fetch(url, {
    ...init,
    headers: {
      'X-Forwarded-Host': 'app.example.test',
      'X-Forwarded-Proto': 'https',
      ...init.headers,
    },
  });
let cookie = '';
async function request(route, method = 'GET', body, sessionCookie = cookie) {
  const result = await proxyFetch(base + '/api' + route, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10000),
  });
  return {
    status: result.status,
    data: await result.json(),
    cookie: result.headers.get('set-cookie')?.split(';')[0],
  };
}
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      const result = await proxyFetch(base + '/api/session', {
        signal: AbortSignal.timeout(1000),
      });
      if (result.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, 'Compiled server did not start.');
  const operatorLogin = await request('/auth/login', 'POST', {
    email: operatorEmail,
    password: operatorPassword,
  });
  assert.equal(operatorLogin.status, 200);
  const operatorCookie = operatorLogin.cookie;
  const signup = await request('/auth/signup', 'POST', {
    name: 'Production fixture',
    businessName: 'GST smoke fixture',
    email: fixtureEmail,
    password: randomUUID(),
    planSelection: { planId: 'starter', cycle: 'annual' },
  });
  assert.equal(signup.status, 201);
  cookie = signup.cookie;
  const billing = await request('/billing');
  assert.equal(billing.status, 200);
  assert.equal(billing.data.state.status, 'trial');
  assert.equal(billing.data.state.enforced, false);
  assert.equal(billing.data.preference.planId, 'starter');
  assert.equal(billing.data.preference.cycle, 'annual');
  assert.equal(billing.data.checkout.configured, false);
  assert.equal(
    (
      await request('/billing/checkout', 'POST', {
        planId: 'business',
        cycle: 'annual',
        requestKey: randomUUID(),
      })
    ).status,
    503,
  );
  const connections = await request('/operations/integrations');
  assert.equal(connections.status, 200);
  assert.equal(
    connections.data.entries.find((e) => e.id === 'subscription-payments')
      .configured,
    false,
  );
  assert.equal(
    (await request('/operations/integrations/local-ocr/check', 'POST')).data
      .status,
    'verified-local',
  );
  const second = spawn(process.execPath, ['dist/server.cjs'], {
    cwd: process.cwd(),
    windowsHide: true,
    stdio: 'ignore',
    env: {
      ...smokeEnvironment,
      PORT: String(port + 1),
      NODE_ENV: 'production',
      INVOZIO_DATA_DIR: directory,
    },
  });
  const secondExit = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      second.kill();
      reject(
        new Error('Second process was not blocked by the workspace lease.'),
      );
    }, 10000);
    second.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  assert.equal(secondExit, 1);
  const profile = await request('/gst/registrations/primary', 'PUT', {
    name: 'GST smoke fixture',
    gstin: '27AAPFU0939F1ZV',
    scheme: 'monthly',
    rule86B: 'not_assessed',
  });
  assert.equal(profile.status, 200);
  const csv =
    'invoiceNumber,date,partyName,supplierGSTIN,taxable,CGST,SGST,IGST,cess,total,gstRate,HSN,placeOfSupply\nP-1,2026-09-01,Synthetic supplier,29ABCDE1234F1ZW,1000,0,0,180,0,1180,18,9983,27';
  const uploaded = await request('/gst/uploads', 'POST', {
    registrationId: 'primary',
    purpose: 'purchase',
    name: 'production-fixture.csv',
    base64: Buffer.from(csv).toString('base64'),
  });
  assert.equal(uploaded.status, 202);
  let parsed;
  for (let i = 0; i < 100; i++) {
    parsed = (await request(`/gst/uploads/${uploaded.data.id}`)).data;
    if (!['Queued', 'Processing'].includes(parsed.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.equal(parsed.status, 'Review', parsed.error);
  assert.equal(parsed.candidates[0].number, 'P-1');
  // Use a known checksum-valid supplier GSTIN; extraction remains editable.
  parsed.candidates[0].gstin = '27AAPFU0939F1ZV';
  parsed.candidates[0].taxes = { cgst: 90, sgst: 90, igst: 0, cess: 0 };
  const saved = await request(
    `/gst/uploads/${uploaded.data.id}/commit`,
    'POST',
    { reviewed: true, candidates: parsed.candidates },
  );
  assert.equal(saved.status, 201);
  const invoiceId = saved.data.invoiceIds[0];
  assert.equal(
    (
      await request(`/invoices/${invoiceId}/workflow`, 'POST', {
        action: 'submit',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request(`/invoices/${invoiceId}/workflow`, 'POST', {
        action: 'approve',
      })
    ).status,
    200,
  );
  const overview = await request(
    '/gst/overview?registrationId=primary&fy=2026-27&kind=month&month=9',
  );
  assert.equal(overview.data.metrics.purchaseGST, 180);
  assert.equal(overview.data.metrics.eligibleITC, 0);
  assert.equal(overview.data.metrics.pendingITC, 180);
  const created = await request('/gst/returns', 'POST', {
    registrationId: 'primary',
    type: 'GSTR-3B',
    period: { fy: '2026-27', kind: 'month', month: 9 },
  });
  assert.equal(created.status, 201);
  mkdirSync('test-results', { recursive: true });
  for (const format of ['pdf', 'xlsx', 'csv']) {
    const result = await proxyFetch(
      `${base}/api/gst/returns/${created.data.id}/export?format=${format}`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(result.status, 200);
    const bytes = Buffer.from(await result.arrayBuffer());
    if (format === 'pdf')
      assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    writeFileSync(
      path.resolve(`test-results/gst-production-smoke.${format}`),
      bytes,
    );
  }
  assert.equal(
    (await request(`/gst/returns/${created.data.id}`)).data.status,
    'Draft',
  );
  assert.equal(
    (await request(`/gst/returns/${created.data.id}/export?format=json`))
      .status,
    409,
  );
  assert.equal(
    (await proxyFetch(base + '/.data/workspace.sqlite')).status,
    403,
  );
  assert.equal(
    (await proxyFetch(base + '/gst-documents/file.pdf')).status,
    403,
  );
  assert.equal((await proxyFetch(base)).status, 200);
  assert.equal((await fetch(base + '/api/session')).status, 426);
  assert.equal((await fetch(base + '/api/health')).status, 200);
  assert.equal((await fetch(base + '/api/ready')).status, 200);
  const securityHeaders = await proxyFetch(base);
  assert.match(
    securityHeaders.headers.get('content-security-policy'),
    /frame-ancestors 'none'/,
  );
  for (const privatePath of [
    '/server.cjs',
    '/server.cjs.map',
    '/gst-worker.cjs',
    '/recovery.mjs',
    '/preflight.mjs',
  ])
    assert.equal((await proxyFetch(base + privatePath)).status, 403);
  assert.equal((await proxyFetch(base + '/api/metrics')).status, 401);
  const metrics = await proxyFetch(base + '/api/metrics', {
    headers: {
      Authorization: 'Bearer ' + smokeEnvironment.INVOZIO_METRICS_TOKEN,
    },
  });
  assert.equal(metrics.status, 200);
  assert.ok((await metrics.json()).maintenance.jobs.lastSuccessAt);
  assert.equal((await request('/operations/status')).status, 403);
  const healthState = await request(
    '/operations/status',
    'GET',
    undefined,
    operatorCookie,
  );
  assert.equal(healthState.data.runtime.ready, true);
  assert.equal((await request('/auth/sessions')).data.sessions.length, 1);
  assert.ok(!output.includes(cookie));
  assert.ok(!output.includes(fixtureEmail));
  assert.ok(!output.includes('P-1'));
  const preflight = spawnSync(
    process.execPath,
    ['dist/preflight.mjs', '--production'],
    {
      cwd: process.cwd(),
      windowsHide: true,
      encoding: 'utf8',
      env: {
        ...smokeEnvironment,
        NODE_ENV: 'production',
        INVOZIO_DATA_DIR: directory,
      },
      timeout: 10000,
    },
  );
  assert.equal(preflight.status, 0, preflight.stderr);

  const bundle = await request(
    '/operations/recovery',
    'POST',
    undefined,
    operatorCookie,
  );
  assert.equal(bundle.status, 201);
  assert.equal(bundle.data.fileCount, 2);
  assert.equal(
    (
      await request(
        '/operations/recovery/' + bundle.data.id + '/verify',
        'POST',
        undefined,
        operatorCookie,
      )
    ).data.verified,
    true,
  );
  const bundlePath = path.join(directory, 'recovery', bundle.data.id),
    restoredPath = path.join(directory, 'restored-fixture');
  const cli = (args) =>
    spawnSync(process.execPath, ['dist/recovery.mjs', ...args], {
      cwd: process.cwd(),
      windowsHide: true,
      encoding: 'utf8',
      env: smokeEnvironment,
      timeout: 15000,
    });
  const verified = cli(['verify', '--backup', bundlePath]);
  assert.equal(verified.status, 0, verified.stderr);
  assert.equal(JSON.parse(verified.stdout).verified, true);
  const dry = cli(['restore', '--backup', bundlePath, '--data', restoredPath]);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(JSON.parse(dry.stdout).applied, false);
  assert.equal(existsSync(restoredPath), false);
  const liveRestore = cli([
    'restore',
    '--backup',
    bundlePath,
    '--data',
    directory,
    '--apply',
    '--confirm-target',
    directory,
  ]);
  assert.equal(liveRestore.status, 1);
  assert.match(liveRestore.stderr, /Stop the application/);
  const applied = cli([
    'restore',
    '--backup',
    bundlePath,
    '--data',
    restoredPath,
    '--apply',
    '--confirm-target',
    restoredPath,
  ]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(JSON.parse(applied.stdout).sessionsInvalidated, true);
  assert.ok(existsSync(path.join(restoredPath, 'workspace.sqlite')));
  console.log(
    'Production launch smoke passed: trial/preference, disconnected checkout, local runtime checks, single-process lease, complete backup/verify, compiled recovery CLI, dry run, live restore refusal and safe fixture restore.',
  );
  console.log(
    'Production GST smoke passed: compiled worker, reviewed import, posted purchase, pending ITC, PDF/XLSX/CSV, Draft preservation, JSON refusal and private-file protection.',
  );
  const stopped = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Graceful shutdown timed out.'));
    }, 10000);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  child.send({ type: 'invozio:shutdown' });
  assert.equal(await stopped, 0);
  assert.equal(existsSync(path.join(directory, 'workspace.lock')), false);
  assert.match(output, /shutdown_complete/);
  console.log(
    'Production hardening smoke passed: HTTPS/proxy boundary, private runtime assets, CSP, storage readiness, protected metrics, operator diagnostics, session listing, preflight and graceful shutdown.',
  );
} finally {
  if (child.exitCode === null) child.kill();
}
