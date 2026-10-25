import path from 'node:path';
import {identityConfig} from './enterpriseAuth';
import { isIP } from 'node:net';

type Env = Record<string, string | undefined>;
function integer(
  env: Env,
  key: string,
  fallback: number,
  min: number,
  max: number,
) {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`${key} must be an integer from ${min} to ${max}.`);
  return n;
}
export function productionConfig(env: Env = process.env) {
  const production = env.NODE_ENV === 'production';
  const identity=identityConfig(env);if(production&&identity.sso&&!env.INVOZIO_ENCRYPTION_KEY)throw new Error('Company sign-in requires a persistent INVOZIO_ENCRYPTION_KEY.');
  if(env.INVOZIO_ENCRYPTION_KEY&&!/^[a-f0-9]{64}$/i.test(env.INVOZIO_ENCRYPTION_KEY))throw new Error('INVOZIO_ENCRYPTION_KEY must contain 64 hexadecimal characters.');
  const port = integer(env, 'PORT', 3000, 1, 65535),
    host = env.HOST || '127.0.0.1';
  let origin: string | null = null;
  if (env.APP_URL) {
    let url: URL;
    try {
      url = new URL(env.APP_URL);
    } catch {
      throw new Error('APP_URL must be an absolute application origin.');
    }
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      throw new Error(
        'APP_URL must contain only the scheme, host and optional port.',
      );
    if (production && url.protocol !== 'https:')
      throw new Error('Production APP_URL must use HTTPS.');
    origin = url.origin;
  }
  if (production && !origin)
    throw new Error('Production requires an explicit HTTPS APP_URL.');
  if (production && env.INVOZIO_OPERATOR_EMAILS)
    throw new Error(
      'Use INVOZIO_OPERATOR_USER_IDS for immutable operator identities; email claims do not grant operator access.',
    );
  const operatorUserIds = (env.INVOZIO_OPERATOR_USER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (operatorUserIds.some((id) => !/^[-\w]{1,100}$/.test(id)))
    throw new Error(
      'INVOZIO_OPERATOR_USER_IDS must list existing account IDs.',
    );
  if (
    production &&
    (!env.INVOZIO_DATA_DIR || !path.isAbsolute(env.INVOZIO_DATA_DIR))
  )
    throw new Error(
      'Production requires an absolute persistent INVOZIO_DATA_DIR.',
    );
  const dataDir = path.resolve(env.INVOZIO_DATA_DIR || '.data'),
    dist = path.resolve('dist');
  if (
    [
      path.parse(dataDir).root,
      process.cwd(),
      path.dirname(process.cwd()),
    ].includes(dataDir)
  )
    throw new Error('Use a dedicated private data directory.');
  for (const unsafe of [
    dist,
    path.resolve('public'),
    path.resolve('node_modules'),
  ])
    if (dataDir === unsafe || dataDir.startsWith(unsafe + path.sep))
      throw new Error(
        'The private data directory must be outside served assets and dependencies.',
      );
  if (production && env.INVOZIO_STORAGE && env.INVOZIO_STORAGE !== 'sqlite')
    throw new Error('Production requires transactional SQLite storage.');
  const proxy = env.INVOZIO_TRUST_PROXY?.trim(),
    trustProxy =
      proxy && proxy !== 'false'
        ? proxy.split(',').map((s) => s.trim())
        : false;
  if (trustProxy)
    for (const item of trustProxy) {
      if (['loopback', 'linklocal', 'uniquelocal'].includes(item)) continue;
      const parts = item.split('/'),
        version = isIP(parts[0]),
        max = version === 4 ? 32 : 128;
      if (
        !version ||
        parts.length > 2 ||
        (parts.length === 2 &&
          (!/^\d+$/.test(parts[1]) ||
            Number(parts[1]) < 1 ||
            Number(parts[1]) > max))
      )
        throw new Error(
          'INVOZIO_TRUST_PROXY must list trusted proxy IPs/CIDRs; unrestricted trust and hop counts are refused.',
        );
    }
  for (const key of [
    'INVOZIO_ENFORCE_BILLING',
    'INVOZIO_SIGNUP_ENABLED',
    'INVOZIO_ACCESS_LOG',
  ])
    if (env[key] && !['true', 'false'].includes(env[key]!))
      throw new Error(`${key} must be true or false.`);
  const billingKeys = [
    'INVOZIO_BILLING_KEY_ID',
    'INVOZIO_BILLING_KEY_SECRET',
    'INVOZIO_BILLING_WEBHOOK_SECRET',
  ];
  if (
    production &&
    billingKeys.some((k) => !!env[k]) &&
    !billingKeys.every((k) => !!env[k])
  )
    throw new Error(
      'Complete all platform billing credentials or leave the integration disconnected.',
    );
  if (
    production &&
    env.INVOZIO_ENFORCE_BILLING === 'true' &&
    (!billingKeys.every((k) => !!env[k]) ||
      !env.INVOZIO_BILLING_KEY_ID?.startsWith('rzp_live_') ||
      env.INVOZIO_BILLING_TAX_RATE === undefined ||
      env.INVOZIO_BILLING_TAX_RATE === '')
  )
    throw new Error(
      'Enforced production billing requires a live merchant and an explicit tax rate.',
    );
  if (
    env.INVOZIO_BILLING_TAX_RATE !== undefined &&
    env.INVOZIO_BILLING_TAX_RATE !== '' &&
    (!env.INVOZIO_BILLING_TAX_RATE.trim() ||
      !Number.isFinite(Number(env.INVOZIO_BILLING_TAX_RATE)) ||
      Number(env.INVOZIO_BILLING_TAX_RATE) < 0 ||
      Number(env.INVOZIO_BILLING_TAX_RATE) > 100)
  )
    throw new Error('INVOZIO_BILLING_TAX_RATE must be from 0 to 100.');
  if (production && !!env.RESEND_API_KEY !== !!env.EMAIL_FROM)
    throw new Error(
      'Configure both RESEND_API_KEY and EMAIL_FROM or leave email disconnected.',
    );
  if (env.INVOZIO_METRICS_TOKEN && env.INVOZIO_METRICS_TOKEN.length < 32)
    throw new Error(
      'INVOZIO_METRICS_TOKEN must contain at least 32 characters.',
    );
  return {
    production,
    port,
    host,
    origin,
    dataDir,
    trustProxy,
    operatorUserIds,
    accessLog: env.INVOZIO_ACCESS_LOG !== 'false',
    signupEnabled: env.INVOZIO_SIGNUP_ENABLED !== 'false',
    apiLimit: integer(env, 'INVOZIO_API_RATE_LIMIT', 1200, 10, 100000),
    shutdownMs: integer(
      env,
      'INVOZIO_SHUTDOWN_TIMEOUT_MS',
      30000,
      1000,
      120000,
    ),
    recoveryHours: integer(
      env,
      'INVOZIO_RECOVERY_INTERVAL_HOURS',
      production ? 24 : 0,
      0,
      168,
    ),
  };
}
export type ProductionConfig = ReturnType<typeof productionConfig>;
export function isOperator(user: any, env: Env = process.env) {
  return (
    !!user &&
    (['super_admin'].includes(user.role) ||
      (['org_admin'].includes(user.role) &&
        (env.NODE_ENV !== 'production' ||
          (env.INVOZIO_OPERATOR_USER_IDS || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .includes(String(user.id || '')))))
  );
}
export function assertOperatorAccounts(
  db: Record<string, any[]>,
  ids: string[],
) {
  for (const id of ids) {
    const user = db.users?.find((u) => u.id === id),
      org = db.organisations?.find((o) => o.id === user?.assignedOrgId);
    if (
      !user?.isActive ||
      user.demo ||
      !['org_admin', 'super_admin'].includes(user.role) ||
      !org?.isActive ||
      org.demo
    )
      throw new Error(
        'A configured operator account is missing, inactive, non-administrative or a demo. Bootstrap a real account before assigning operator access.',
      );
  }
}
