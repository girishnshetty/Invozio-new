import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import { rateLimit, ipKeyGenerator, Store } from 'express-rate-limit';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import path from 'node:path';
import { ProductionConfig } from './productionConfig';

export const logEvent = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(
    JSON.stringify({ time: new Date().toISOString(), event, ...fields }),
  );
function family(url: string) {
  const p = url.split('?')[0];
  if (/^\/api\/portal\//.test(p)) return 'portal';
  if (p.startsWith('/assets/')) return 'assets';
  const first = p.split('/')[2];
  return p.startsWith('/api/') &&
    [
      'health',
      'ready',
      'metrics',
      'auth',
      'session',
      'workspace',
      'billing',
      'webhooks',
      'gst',
      'operations',
      'commerce',
      'invoices',
      'data',
      'catalogue',
      'jobs',
      'recurring',
      'parse-purchase-invoice',
    ].includes(first)
    ? first
    : 'page';
}
// Bounded keys and saturated counters prevent attacker-controlled IPs growing memory forever.
export class BoundedRateStore implements Store {
  localKeys = true;
  private rows = new Map<string, { totalHits: number; resetTime: Date }>();
  constructor(
    private windowMs: number,
    private ceiling: number,
    private capacity = 10000,
    private clock = Date.now,
  ) {}
  increment(key: string) {
    const now = this.clock();
    let row = this.rows.get(key);
    if (row && row.resetTime.getTime() <= now) {
      this.rows.delete(key);
      row = undefined;
    }
    if (!row) {
      if (this.rows.size >= this.capacity) {
        for (const [k, r] of this.rows)
          if (r.resetTime.getTime() <= now) this.rows.delete(k);
        if (this.rows.size >= this.capacity)
          return {
            totalHits: this.ceiling + 1,
            resetTime: new Date(now + this.windowMs),
          };
      }
      row = { totalHits: 0, resetTime: new Date(now + this.windowMs) };
      this.rows.set(key, row);
    }
    row.totalHits = Math.min(this.ceiling + 1, row.totalHits + 1);
    return { ...row };
  }
  decrement(key: string) {
    const row = this.rows.get(key);
    if (row) row.totalHits = Math.max(0, row.totalHits - 1);
  }
  resetKey(key: string) {
    this.rows.delete(key);
  }
  get size() {
    return this.rows.size;
  }
}
export function runtimeError(
  error: any,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (res.headersSent) return next(error);
  const proposed = Number(error.status || error.statusCode) || 500;
  const status = proposed >= 400 && proposed <= 599 ? proposed : 500;
  const safe = status !== 500;
  const message =
    error.code && /^E[A-Z]+$/.test(error.code)
      ? status === 404
        ? 'Page or resource not found.'
        : 'Request could not be completed.'
      : error.type === 'entity.parse.failed'
        ? 'Request body must be valid JSON.'
        : error.type === 'entity.too.large'
          ? 'Request body exceeds the upload limit.'
          : safe
            ? error.message
            : 'The server could not complete this request. Please try again.';
  if (!safe)
    logEvent('request_error', {
      requestId: res.locals.requestId,
      code: 'INTERNAL_ERROR',
      family: family(req.originalUrl),
    });
  res.status(status).json({ error: message, requestId: res.locals.requestId });
}
export function installProductionHttp(
  app: express.Express,
  config: ProductionConfig,
  deps: {
    ready: () => boolean;
    draining: () => boolean;
    diagnostics: () => any;
    sink?: (event: string, fields: any) => void;
  },
) {
  const counters = { requests: 0, active: 0, serverErrors: 0, rateLimited: 0 },
    sink = deps.sink || logEvent;
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('query parser', 'simple');
  app.use((req, res, next) => {
    res.locals.requestId = randomUUID();
    res.setHeader('X-Request-ID', res.locals.requestId);
    const start = performance.now();
    counters.requests++;
    counters.active++;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      counters.active--;
      if (res.statusCode >= 500) counters.serverErrors++;
      if (
        config.accessLog &&
        family(req.originalUrl) !== 'health' &&
        family(req.originalUrl) !== 'ready'
      )
        sink('http_request', {
          requestId: res.locals.requestId,
          method: req.method,
          family: family(req.originalUrl),
          status: res.statusCode,
          durationMs: Math.round(performance.now() - start),
        });
    };
    res.once('finish', finish);
    res.once('close', finish);
    next();
  });
  app.use(
    helmet({
      contentSecurityPolicy: config.production
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
              styleSrc: [
                "'self'",
                "'unsafe-inline'",
                'https://fonts.googleapis.com',
              ],
              fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
              imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
              connectSrc: ["'self'", 'https://*.razorpay.com'],
              frameSrc: ["'self'", 'blob:', 'https://*.razorpay.com'],
              frameAncestors: ["'none'"],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
              formAction: ["'self'", 'https://api.razorpay.com'],
              upgradeInsecureRequests: [],
            },
          }
        : false,
      strictTransportSecurity: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use((req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    if (config.production && req.secure)
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (req.path.startsWith('/api/'))
      res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/health', (_req, res) =>
    res.json({ status: 'ok', service: 'Invozio' }),
  );
  app.get('/api/ready', (_req, res) => {
    let ready = false;
    try {
      ready = !deps.draining() && deps.ready();
    } catch {}
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? 'ready' : 'not_ready' });
  });
  app.use((req, res, next) => {
    let resource = req.originalUrl.split('?')[0];
    try {
      for (let i = 0; i < 3; i++) resource = decodeURIComponent(resource);
    } catch {
      return res.status(400).json({
        error: 'Malformed request path.',
        requestId: res.locals.requestId,
      });
    }
    resource = resource.replace(/\\/g, '/').toLowerCase();
    if (
      /(?:^|\/)(?:\.data|gst-documents|backups|\.git|test-results[^/]*)(?:\/|$)|(?:^|\/)\.env(?:\.|\/|$)|workspace\.(?:json|sqlite)|\.(?:cjs|mjs|map)(?:$|\/)|(?:^|\/)(?:package(?:-lock)?\.json|dockerfile)$|^\/recovery(?:\/|$)/i.test(
        resource,
      )
    )
      return res.status(403).json({
        error: 'Private server resource.',
        requestId: res.locals.requestId,
      });
    if (deps.draining())
      return res.status(503).set('Retry-After', '5').json({
        error: 'The server is restarting. Retry shortly.',
        requestId: res.locals.requestId,
      });
    if (
      config.production &&
      (!req.secure ||
        req.hostname?.toLowerCase() !==
          new URL(config.origin!).hostname.toLowerCase())
    )
      return res.status(req.secure ? 421 : 426).json({
        error: 'Use the configured HTTPS application address.',
        requestId: res.locals.requestId,
      });
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.get('Sec-Fetch-Site') === 'cross-site'
    )
      return res.status(403).json({
        error: 'Cross-site changes are not allowed.',
        requestId: res.locals.requestId,
      });
    next();
  });
  const limiter = (name: string, limit: number, windowMs: number) =>
    rateLimit({
      windowMs,
      limit,
      identifier: name,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      store: new BoundedRateStore(windowMs, limit),
      validate: { xForwardedForHeader: false, forwardedHeader: false },
      handler: (_req, res) => {
        counters.rateLimited++;
        res.status(429).json({
          error: 'Too many requests. Wait before trying again.',
          requestId: res.locals.requestId,
        });
      },
    });
  // Webhook delivery has its own budget so busy browsers cannot block provider callbacks.
  app.use('/api/webhooks', limiter('signed-webhooks', 600, 60000));
  const general = limiter('api', config.apiLimit, 60000);
  app.use('/api', (req, res, next) =>
    req.path.startsWith('/webhooks/') ? next() : general(req, res, next),
  );
  app.use('/api/auth/login', limiter('sign-in', 60, 900000));
  app.use('/api/auth/mfa', limiter('account-security', 20, 900000));
  app.use('/api/auth/passkeys',limiter('passkeys',30,900000));
  app.use('/api/auth/sso',limiter('company-sign-in',30,900000));
  app.use('/api/auth/signup', limiter('sign-up', 10, 3600000));
  app.use('/api/auth/demo', limiter('demo', 10, 3600000));
  app.use('/api/auth/reset-request', limiter('password-recovery', 5, 900000));
  app.use('/api/auth/reset', limiter('password-reset', 15, 900000));
  app.post(
    ['/api/gst/uploads', '/api/parse-purchase-invoice'],
    limiter('document-upload', 20, 60000),
  );
  app.use('/api/auth/signup', (_req, res, next) =>
    config.signupEnabled
      ? next()
      : res.status(403).json({
          error:
            'New registrations are currently closed. Contact the operator.',
          requestId: res.locals.requestId,
        }),
  );
  app.get('/api/metrics', (req, res) => {
    const secret = process.env.INVOZIO_METRICS_TOKEN;
    if (!secret)
      return res.status(404).json({ error: 'Metrics are not configured.' });
    const token = req.get('Authorization')?.match(/^Bearer (.+)$/)?.[1] || '';
    if (
      !timingSafeEqual(
        createHash('sha256').update(token).digest(),
        createHash('sha256').update(secret).digest(),
      )
    )
      return res.status(401).json({ error: 'Metrics authorization required.' });
    res.json({
      service: 'Invozio',
      uptimeSeconds: Math.floor(process.uptime()),
      http: { ...counters },
      ...deps.diagnostics(),
    });
  });
  return counters;
}
export function serveProductionAssets(
  app: express.Express,
  directory = path.resolve('dist'),
) {
  app.use(
    '/assets',
    express.static(path.join(directory, 'assets'), {
      immutable: true,
      maxAge: '1y',
      index: false,
      dotfiles: 'deny',
      fallthrough: false,
    }),
  );
  const files = [
    'favicon.svg',
    'invozio-logo.svg',
    'app-icon.svg',
    'manifest.webmanifest',
    'offline-worker.js',
  ];
  for (const file of files)
    app.get('/' + file, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(directory, file));
    });
  app.get(['/', '/pricing', '/website', '/shop/:slug'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(directory, 'index.html'));
  });
  app.use((_req, res) =>
    res.status(404).json({
      error: 'Page or resource not found.',
      requestId: res.locals.requestId,
    }),
  );
}
