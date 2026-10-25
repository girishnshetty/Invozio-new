/** @license SPDX-License-Identifier: Apache-2.0 */
import express from 'express';
import path from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import apiRouter from './api/index.ts';
import dotenv from 'dotenv';
import { acquireWorkspaceLease } from './api/recovery';
import { productionConfig } from './api/productionConfig';
import {
  installProductionHttp,
  runtimeError,
  serveProductionAssets,
  logEvent,
} from './api/productionHttp';
import {
  beginDrain,
  isDraining,
  backgroundCount,
  drainWork,
} from './api/lifecycle';
import { createMaintenance } from './api/maintenance';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });
async function startServer() {
  const config = productionConfig();
  process.umask(0o077);
  // Validate deployment before loading/migrating any user database.
  if (
    (config.production || process.env.INVOZIO_SERVE_DIST === 'true') &&
    !existsSync(path.resolve('dist/index.html'))
  )
    throw new Error(
      'Run npm run build before starting the compiled application.',
    );
  const release = acquireWorkspaceLease(config.dataDir);
  process.once('exit', release);
  const physical = realpathSync(config.dataDir);
  for (const dir of ['dist', 'public', 'node_modules'])
    if (existsSync(dir)) {
      const root = realpathSync(dir);
      if (physical === root || physical.startsWith(root + path.sep))
        throw new Error(
          'Private storage resolves inside public assets or dependencies.',
        );
    }
  const {
    workspaceRouter,
    runWorkspaceJobs,
    workspaceStorage,
    validateWorkspaceOperators,
  } = await import('./api/workspace.ts');
  if (config.production) validateWorkspaceOperators(config.operatorUserIds);
  workspaceStorage.probe(true, true);
  const app = express(),
    maintenance = createMaintenance(
      workspaceStorage,
      runWorkspaceJobs,
      config.recoveryHours,
    );
  let cachedReady = true,
    lastProbe = Date.now();
  const ready = () => {
    if (Date.now() - lastProbe > 5000) {
      lastProbe = Date.now();
      try {
        cachedReady = workspaceStorage.probe();
      } catch {
        cachedReady = false;
      }
    }
    return cachedReady;
  };
  const diagnostics = () => ({
    ready: !isDraining() && ready(),
    backgroundTasks: backgroundCount(),
    maintenance: maintenance.status(),
    memory: {
      rss: process.memoryUsage().rss,
      heapUsed: process.memoryUsage().heapUsed,
    },
  });
  const counters = installProductionHttp(app, config, {
    ready,
    draining: isDraining,
    diagnostics,
  });
  app.locals.runtime = () => ({ ...diagnostics(), http: { ...counters } });
  app.use('/api', workspaceRouter);
  app.use(apiRouter);
  app.use('/api', (_req, res) =>
    res
      .status(404)
      .json({ error: 'API route not found.', requestId: res.locals.requestId }),
  );
  let vite: any;
  if (!config.production && process.env.INVOZIO_SERVE_DIST !== 'true') {
    const { createServer } = await import('vite');
    vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else serveProductionAssets(app);
  app.use(runtimeError);
  const server = app.listen(config.port, config.host);
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.maxHeadersCount = 100;
  await new Promise<void>((resolve, reject) => {
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  logEvent('server_started', {
    port: config.port,
    mode: config.production ? 'production' : 'local',
    singleProcess: true,
  });
  maintenance.start();
  let stopping = false;
  async function shutdown(reason: string, failed = false) {
    if (stopping) return;
    stopping = true;
    beginDrain();
    maintenance.stop();
    logEvent('shutdown_started', { reason });
    const deadline = setTimeout(() => {
      logEvent('shutdown_timeout', { code: 'DRAIN_TIMEOUT' });
      server.closeAllConnections();
      process.exit(1);
    }, config.shutdownMs);
    deadline.unref();
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await drainWork();
      await vite?.close();
      workspaceStorage.close();
      clearTimeout(deadline);
      release();
      logEvent('shutdown_complete', { reason });
      process.exit(failed ? 1 : 0);
    } catch {
      logEvent('shutdown_failed', { code: 'DRAIN_FAILURE' });
      process.exit(1);
    }
  }
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.once(signal, () => void shutdown(signal));
  // IPC is available only to the parent process, used by supervisors and Windows smoke tests.
  process.on('message', (message) => {
    if ((message as any)?.type === 'invozio:shutdown')
      void shutdown('supervisor');
  });
  process.once('uncaughtException', () => {
    logEvent('process_failure', { code: 'UNCAUGHT_EXCEPTION' });
    void shutdown('fatal', true);
  });
  process.once('unhandledRejection', () => {
    logEvent('process_failure', { code: 'UNHANDLED_REJECTION' });
    void shutdown('fatal', true);
  });
}
startServer().catch((error) => {
  logEvent('startup_failed', {
    code: 'STARTUP_FAILURE',
    message: error.message,
  });
  process.exit(1);
});
