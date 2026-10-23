/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import apiRouter from './api/index.ts';
import dotenv from 'dotenv';
import { workspaceRouter, runWorkspaceJobs } from './api/workspace.ts';

dotenv.config({ path: '.env.local' });
dotenv.config();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  // Mount API backend
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.use('/api', workspaceRouter);
  app.use(apiRouter);
  app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
  const jobTimer = setInterval(() => void runWorkspaceJobs().catch(console.error), 60_000);
  jobTimer.unref();
  void runWorkspaceJobs().catch(console.error);

  // Vite middleware for dynamic asset reloading and rendering in dev workspace
  if (process.env.NODE_ENV !== 'production' && process.env.INVOZIO_SERVE_DIST !== 'true') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Invozio running on http://127.0.0.1:${PORT}`);
  });
}

startServer();
