# Production operations

The connected operations and identity extensions are documented in [ENTERPRISE_FEATURES.md](ENTERPRISE_FEATURES.md). Configure OIDC/SCIM only for the intended real workspace, preserve the encryption key, and validate with your provider in staging. Passkey tests use a signed synthetic authenticator; test actual user devices before rollout. Initialize the general ledger deliberately and review account mappings/opening balances with an accountant. Existing date locks apply to the new financial workflows.

For the premium workflows, read [PREMIUM_FEATURES.md](PREMIUM_FEATURES.md), especially the authenticator/webhook encryption key, API scopes, period locks and currency-accounting boundaries. Production authenticator and webhook secrets require a persistent `INVOZIO_ENCRYPTION_KEY` (64 hexadecimal characters). Preserve it securely across deploys/restores; local mode instead uses the private security.key included in complete recovery bundles when present. Restoring invalidates customer links/API keys and disables webhook endpoints in addition to clearing sessions.

The application has been hardened locally. This runbook covers the deployment boundary; it does not claim that a public host, TLS certificate, external alert receiver or provider account has been provisioned.

## Changes included

- Production startup refuses missing/non-HTTPS `APP_URL`, implicit/relative data directories, public/dependency storage paths, legacy JSON mode, unsafe trust-all proxy configuration, incomplete configured billing/email services and invalid numeric settings. A completely disconnected free pilot remains supported with billing enforcement off.
- Public assets are allowlisted. Compiled server/worker/CLI files and source maps cannot be downloaded. Hashed frontend assets receive immutable caching; the application shell and worker revalidate, and API responses are not cached.
- Helmet applies a production CSP, browser permissions restrictions and HTTPS transport headers. The CSP allows the current Razorpay checkout domains and invoice images; exercise all checkout/PDF flows with your actual provider in staging before enabling paid traffic. Local development keeps HTTP/HMR working.
- Bounded request budgets cover API traffic, authentication, password recovery, demos, uploads and signed webhooks. IPv6 clients are grouped by subnet. Counters are process-local and reset on restart; a reverse proxy/hosting edge is still needed for distributed traffic attacks and capacity control.
- New sign-ins record their creation time, retain at most 20 active sessions per account, and can be reviewed/revoked under **Security & sessions**. A password reset revokes all sessions. Password recovery returns the same public response for existing/unknown accounts, limits reset emails per account and does not expose provider errors. Browser offline copies remain separate from server session revocation.
- Server-wide diagnostics/backups require a platform super-admin or an administrator explicitly listed in `INVOZIO_OPERATOR_USER_IDS` in production. Ordinary tenant administrators cannot inspect or trigger global recovery operations. Local preview retains its administrator workflow.
- Scheduled work and automatic complete recovery report successes/failures in **System & backups**. Complete backups default to every 24 hours in production, with a five-minute minimum retry gap. They contain SQLite plus referenced GST originals and checksums. They are local recovery artifacts, not remote disaster recovery.
- Liveness, storage-backed readiness, protected JSON metrics, generated request IDs and structured operational logs support external monitoring. Application request logs contain a route family, method, status, duration and request ID; they omit raw URLs, query values, cookies, headers and bodies. Proxy logs must also redact sensitive URI/header fields; the supplied Caddy configuration includes that filtering.
- Shutdown stops admitting work, drains HTTP and scheduled tasks, interrupts extraction workers with a retryable status, closes SQLite and releases the process lease. Deadline failures exit nonzero. Never run multiple application processes against one data directory.

## Configuration

Use Node 24 and persistent private local storage. Avoid cloud-synced folders for the production SQLite database. Configure OS access controls; POSIX file modes are applied to new private data and database files, while Windows ACLs remain an operator responsibility.

| Setting | Purpose / default |
| --- | --- |
| `NODE_ENV=production` | Enables production checks and disables demo accounts |
| `APP_URL=https://billing.yourdomain.com` | Exact public origin, without credentials, query or a base path |
| `INVOZIO_DATA_DIR` | Required absolute dedicated data directory, outside served assets |
| `INVOZIO_TRUST_PROXY` | Explicit proxy IPs/CIDRs or named trusted networks; defaults to `false` |
| `INVOZIO_OPERATOR_USER_IDS` | Comma-separated administrator account IDs allowed to operate server diagnostics/backups |
| `INVOZIO_METRICS_TOKEN` | Optional separate bearer token, at least 32 characters; empty disables metrics |
| `INVOZIO_ACCESS_LOG` | Structured request logs; defaults to `true` |
| `INVOZIO_API_RATE_LIMIT` | General API requests per client subnet per minute; defaults to 1,200 |
| `INVOZIO_SIGNUP_ENABLED` | Set `false` for a closed pilot; defaults to `true` |
| `INVOZIO_RECOVERY_INTERVAL_HOURS` | Complete backup interval; defaults to 24 in production, 0 locally; 0 disables automation |
| `INVOZIO_SHUTDOWN_TIMEOUT_MS` | Drain deadline; defaults to 30,000 ms |

Choose trusted proxy networks to match the real deployment and prevent direct access to the application port. A trusted proxy must replace forwarding headers. See [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/). The supplied Compose network contains only the app and proxy; its application port is not published. Do not expose it directly while trusting private proxy addresses.

Provider credentials remain optional until those services are enabled. Enforced production billing requires a live platform merchant and an explicitly assessed tax rate. Keep customer invoice merchant settings separate. See LAUNCH_GUIDE.md for billing behavior and provider setup. Do not commit environment files or bake secrets into images.

## Operator bootstrap

Start a fresh deployment with `INVOZIO_OPERATOR_USER_IDS` empty. Create your own real workspace and sign in, then copy **Account reference** from Security & sessions into the server operator setting and restart. Existing installations can use the same reference from their established account. Startup refuses configured IDs that do not belong to active, real administrator accounts. Global diagnostics/backups remain locked until an operator is assigned. Never select an untrusted account or grant access by an email claim. Other workspace administrators cannot edit/delete a protected operator account.

## Preflight and startup

Set the deployment environment first, then validate without opening or migrating the database:

```powershell
npm run preflight -- --production
```

For a compiled installation:

```powershell
node dist/preflight.mjs --production
node dist/server.cjs
```

Preflight validates settings; startup additionally checks the real storage location, database integrity and read/write access. It does not validate DNS ownership, a public TLS chain, provider authorization or off-device backups. Set `NODE_ENV=production` in the service environment, not only in the preflight command.

## Docker and HTTPS proxy template

`compose.yaml`, `Dockerfile` and `deploy/Caddyfile` provide a single-instance deployment with a non-root application, private named data volume, read-only application filesystem, limited process/memory resources, storage-backed health checks, a longer container stop grace period and an HTTPS reverse proxy. Container and Caddy validation is included in CI; Docker was unavailable on the local Windows host, so this stack still needs a real staging run.

1. Copy `deploy/production.env.example` to `.env.production` in the project root. Supply your actual domain. After bootstrapping a real account, list its existing account ID as the operator. Set only the providers you have accounts for. Leave enforced billing off until live checkout acceptance tests pass.
2. Point the domain to your host and arrange inbound TCP 80/443 for Caddy. Review your certificate issuer/hosting terms before starting the public stack.
3. On a Docker-equipped host:

```sh
docker compose --env-file .env.production config --quiet
docker compose --env-file .env.production build
docker compose --env-file .env.production up -d
docker compose --env-file .env.production ps
```

This creates a fresh named data volume. Existing local records are not automatically copied. Migrate through a verified complete recovery bundle and the offline restore procedure in LAUNCH_GUIDE.md before allowing users to make changes. Do not overwrite a running data directory. For updates, create/verify an off-device backup first, build the replacement, gracefully stop the application and start one instance with the same volume.

## Monitoring and incident response

| Endpoint / view | Access | Meaning |
| --- | --- | --- |
| `GET /api/health` | Minimal public/internal probe | Node HTTP process is alive |
| `GET /api/ready` | Minimal public/internal probe | Application is not draining and recent SQLite/file write probes succeeded; 503 otherwise |
| `GET /api/metrics` | HTTPS + configured bearer token | HTTP counters, maintenance status, uptime and memory; disabled if no token |
| System & backups | Configured operator in production | Readiness, failed requests/writes, jobs, complete recovery and private backup history |

Readiness is cached for five seconds. On startup it also performs a SQLite quick integrity check. A healthy probe does not prove invoice correctness, provider delivery/capture, GST compliance or adequate capacity.

Connect an external monitor after hosting: check readiness, nonzero error growth, repeated scheduled-job/backup failures, backup age, disk space and process restarts. Use `X-Request-ID` from an error response to correlate application logs. Keep monitoring credentials separate from merchant keys. There is no external alert destination configured locally.

If readiness fails, inspect storage permissions/free space and the service process. If jobs or complete backups fail, review the operator view and sanitized event codes, verify the backup originals and retry after correcting the cause. Backup automation does not delete old folders; monitor disk use and apply an approved retention policy to verified off-device copies. Do not enable debug/body logging to diagnose private invoice links.

If a fatal process event or drain timeout occurs, the server exits nonzero so a supervisor can restart it. A restarted extraction becomes a reviewable failed job and can be retried. A process lease is released on clean exit; a stale lease is reclaimed only when its recorded PID is no longer alive. A live/unreadable lock requires investigation, not blind deletion.

## Release checks and remaining acceptance work

```powershell
npm ci
npm run lint
npm test
npm run build
npm run test:production
npm audit --audit-level=high
```

Tests use disposable data. The compiled smoke simulates a trusted HTTPS proxy and verifies private-asset denial, security headers, probes, operator metrics, sessions, preflight, GST extraction/reports, recovery and graceful shutdown. It does not bypass a browser certificate warning or create provider transactions. CI additionally defines Docker/Caddy validation and a container health/shutdown smoke.

Before public launch, exercise the real HTTPS stack, actual browser CSP behavior including checkout and invoice PDFs, provider sandbox/live acceptance, off-device restore, real business workflows, load/capacity limits and an independent security review. Finalize business identity/support and applicable tax/refund/privacy terms. Live GST filing, WhatsApp/SMS and automatic bank-feed adapters remain separate provider work. These changes strengthen the local implementation; they do not replace those acceptance steps.

Implementation references: [Helmet security headers](https://helmet.js.org/), [Express Rate Limit configuration](https://express-rate-limit.mintlify.app/reference/configuration), [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy), [Caddy log filtering](https://caddyserver.com/docs/caddyfile/directives/log#filter).
