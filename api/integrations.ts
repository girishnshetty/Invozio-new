import express from 'express';
import { ExpansionContext, apiRoute as route } from './warehouses';
import {
  enforceBilling,
  saasPaymentConfig,
  billingTaxConfigured,
} from './subscriptions';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';
type Row = Record<string, any>;
const configured = (value: any) =>
  !!value && !/^MY_|^YOUR_|^REPLACE/i.test(String(value));
export function merchantConfig(orgId: string): Row | null {
  try {
    const accounts = JSON.parse(process.env.RAZORPAY_ACCOUNTS_JSON || '{}');
    const c =
      accounts[orgId] ||
      (process.env.RAZORPAY_ORG_ID === orgId
        ? {
            keyId: process.env.RAZORPAY_KEY_ID,
            keySecret: process.env.RAZORPAY_KEY_SECRET,
            webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
          }
        : null);
    return c &&
      ['keyId', 'keySecret', 'webhookSecret'].every((k) => configured(c[k]))
      ? c
      : null;
  } catch {
    return null;
  }
}
export function integrationReadiness(orgId: string) {
  let origin = '';
  try {
    const u = new URL(process.env.APP_URL || '');
    if (['http:', 'https:'].includes(u.protocol) && !u.username && !u.password)
      origin = u.origin;
  } catch {}
  const merchant = merchantConfig(orgId),
    billing = saasPaymentConfig();
  const entries = [
    {
      id: 'invoice-payments',
      name: 'Customer invoice payments',
      provider: 'Razorpay',
      configured: !!merchant,
      implemented: true,
      environment: merchant?.keyId?.startsWith('rzp_live_') ? 'live' : 'test',
      required: [
        'RAZORPAY_ORG_ID',
        'RAZORPAY_KEY_ID',
        'RAZORPAY_KEY_SECRET',
        'RAZORPAY_WEBHOOK_SECRET',
      ],
      webhook: '/api/webhooks/razorpay',
      events: ['payment_link.paid'],
    },
    {
      id: 'subscription-payments',
      name: 'SaaS subscriptions',
      provider: 'Razorpay Orders',
      configured: !!billing,
      implemented: true,
      environment: billing?.environment || null,
      required: [
        'INVOZIO_BILLING_KEY_ID',
        'INVOZIO_BILLING_KEY_SECRET',
        'INVOZIO_BILLING_WEBHOOK_SECRET',
        'INVOZIO_BILLING_TAX_RATE',
      ],
      webhook: '/api/webhooks/subscriptions/razorpay',
      events: ['payment.captured', 'payment.refunded'],
    },
    {
      id: 'email',
      name: 'Invoice email & reminders',
      provider: 'Resend',
      configured:
        configured(process.env.RESEND_API_KEY) &&
        configured(process.env.EMAIL_FROM) &&
        !!origin,
      implemented: true,
      required: ['RESEND_API_KEY', 'EMAIL_FROM', 'APP_URL'],
    },
    {
      id: 'ai-extraction',
      name: 'Optional AI invoice extraction',
      provider: 'Gemini',
      configured: configured(process.env.GEMINI_API_KEY),
      implemented: true,
      required: ['GEMINI_API_KEY'],
    },
    {
      id: 'local-ocr',
      name: 'Private PDF / image extraction',
      provider: 'Local Tesseract & PDF text',
      configured: true,
      implemented: true,
      required: [],
    },
    {
      id: 'gst-submission',
      name: 'GST portal submission / IRN',
      provider: 'Authorized GST provider',
      configured: false,
      implemented: false,
      required: [],
      note: 'GST working reports and reconciliation are implemented. Authorized-provider submission is not connected.',
    },
    {
      id: 'messaging',
      name: 'WhatsApp / SMS campaigns',
      provider: 'Business messaging provider',
      configured: false,
      implemented: false,
      required: [],
      note: 'Needs a selected provider, approved templates and customer consent before a sending adapter can be enabled.',
    },
    {
      id: 'bank-feeds',
      name: 'Automatic bank feeds',
      provider: 'Authorized bank connector',
      configured: false,
      implemented: false,
      required: [],
      note: 'Manual statement imports and reconciliation remain available.',
    },
  ];
  const checks = [
    {
      id: 'persistent-data',
      ok: !!process.env.INVOZIO_DATA_DIR,
      label: 'Explicit persistent data directory',
    },
    {
      id: 'https',
      ok: origin.startsWith('https://'),
      label: 'Public HTTPS application URL',
    },
    {
      id: 'production',
      ok: process.env.NODE_ENV === 'production',
      label: 'Production server mode',
    },
    {
      id: 'demo',
      ok:
        process.env.NODE_ENV === 'production' ||
        process.env.INVOZIO_DEMO === 'false',
      label: 'Public demo disabled',
    },
    {
      id: 'billing',
      ok:
        !enforceBilling() ||
        (billing?.environment === 'live' && billingTaxConfigured()),
      label: enforceBilling()
        ? 'Live billing merchant and tax configured'
        : 'Billing enforcement disabled for local preview',
    },
  ];
  return {
    entries,
    origin: origin || null,
    checks,
    billingEnforced: enforceBilling(),
    warning:
      'Configuration checks do not prove provider authorization, delivery, capture, compliance or off-site disaster recovery.',
  };
}
export function integrationRouter({
  db,
  id,
  now,
  persist,
  fail,
  audit,
}: ExpansionContext) {
  const router = express.Router();
  router.use((req: any, _res, next) => {
    if (!['org_admin', 'super_admin'].includes(req.user.role))
      return next(
        Object.assign(new Error('Administrator access required.'), {
          status: 403,
        }),
      );
    next();
  });
  router.get(
    '/',
    route((req, res) =>
      res.json({
        ...integrationReadiness(req.user.assignedOrgId),
        tests: (db.integration_checks || [])
          .filter((r) => r.orgId === req.user.assignedOrgId)
          .slice(0, 30),
      }),
    ),
  );
  const running = new Set<string>();
  router.post(
    '/:provider/check',
    route(async (req, res) => {
      const orgId = req.user.assignedOrgId,
        providerId = req.params.provider,
        key = `${orgId}:${providerId}`,
        entry = integrationReadiness(orgId).entries.find(
          (e) => e.id === providerId,
        );
      if (!entry?.implemented || !entry.configured)
        fail(
          409,
          'Configure this implemented service on the server before testing it.',
        );
      if (running.has(key))
        fail(429, 'This connection check is already running.');
      const previous = (db.integration_checks || []).find(
        (r) => r.orgId === orgId && r.providerId === providerId,
      );
      if (previous && Date.parse(previous.at) > Date.now() - 30000)
        fail(429, 'Wait 30 seconds between connection checks.');
      running.add(key);
      let status = 'verified-local',
        detail =
          'Local extraction runtime is installed; no network request was made.';
      try {
        let url = '',
          headers: Row = {};
        if (providerId === 'email') {
          url = 'https://api.resend.com/domains';
          headers.Authorization = `Bearer ${process.env.RESEND_API_KEY}`;
        }
        if (
          ['invoice-payments', 'subscription-payments'].includes(providerId)
        ) {
          const c =
            providerId === 'invoice-payments'
              ? merchantConfig(orgId)
              : saasPaymentConfig();
          url = 'https://api.razorpay.com/v1/payments?count=1';
          headers.Authorization = `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString('base64')}`;
        }
        if (providerId === 'ai-extraction') {
          url =
            'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1';
          headers['x-goog-api-key'] = process.env.GEMINI_API_KEY;
        }
        if (providerId === 'local-ocr') {
          const require = createRequire(
              path.join(process.cwd(), 'package.json'),
            ),
            language = require('@tesseract.js-data/eng');
          if (
            !existsSync(path.join(language.langPath, 'eng.traineddata.gz')) ||
            !existsSync(
              require.resolve('tesseract.js/src/worker-script/node/index.js'),
            )
          )
            throw new Error('Local OCR files missing.');
          detail =
            'English OCR model and worker files are installed. No network request was made; use a sample upload to check extraction quality.';
        }
        if (url) {
          const result = await fetch(url, {
            headers,
            signal: AbortSignal.timeout(10000),
          });
          await result.body?.cancel();
          status = result.ok ? 'reachable' : 'failed';
          detail = result.ok
            ? 'Provider accepted a read-only authentication request. Payment capture, sender verification and delivery still need provider sandbox testing.'
            : `Provider returned HTTP ${result.status}; check credentials and permissions. No message or payment was created.`;
        }
      } catch {
        status = 'failed';
        detail =
          'Connection timed out or failed. No message or payment was created.';
      } finally {
        running.delete(key);
      }
      const row = {
        id: id(),
        orgId,
        providerId,
        status,
        detail,
        at: now(),
        actor: req.user.name,
      };
      db.integration_checks.unshift(row);
      audit(req.user, `Checked ${entry.name}: ${status}`);
      persist();
      res.json(row);
    }),
  );
  return router;
}
