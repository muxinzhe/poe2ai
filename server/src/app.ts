import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { IPobClient } from './engine/pobClient.js';
import { isHttpError } from './httpError.js';
import { createAuthRouter } from './routes/auth.js';
import { createBuildsRouter } from './routes/builds.js';
import { createMetaRouter } from './routes/meta.js';
import { BuildSession } from './routes/session.js';
import type { Poe2DbService } from './services/poe2db.js';
import type { PoeAuthService } from './services/poeAuth.js';
import type { BuildStorage } from './services/storage.js';
import type { TranslatorService } from './services/translator.js';
import type { IconCatalogService } from './services/iconCatalog.js';
import type { ChineseItemImporter } from './services/chineseItemImporter.js';
import { BuildEventBus } from './services/eventBus.js';

export interface AppDependencies {
  pobClient: IPobClient;
  storage: BuildStorage;
  poeAuth: PoeAuthService;
  poe2db: Poe2DbService;
  translator?: TranslatorService;
  iconCatalog?: IconCatalogService;
  chineseItemImporter?: ChineseItemImporter;
  treeAssetsDir?: string;
  fetchFn?: typeof fetch;
  buildPlannerDir?: string;
  webDistDir?: string;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.text({ type: ['text/xml', 'application/xml', 'text/plain'], limit: '10mb' }));

  const eventBus = new BuildEventBus();
  const session = new BuildSession(
    deps.pobClient,
    deps.storage,
    deps.poeAuth,
    deps.translator,
    deps.iconCatalog,
    deps.chineseItemImporter,
    eventBus,
  );

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

    const unsubscribe = eventBus.subscribe((event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    const keepalive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 25_000);
    keepalive.unref?.();

    req.on('close', () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });

  if (deps.treeAssetsDir) {
    app.use(
      '/api/tree-assets',
      express.static(deps.treeAssetsDir, {
        maxAge: '7d',
        fallthrough: true,
      }),
    );
  }

  app.use('/api', createMetaRouter(deps.pobClient, deps.poe2db, deps.translator, deps.chineseItemImporter));
  app.use('/api/auth/poe', createAuthRouter(deps.poeAuth, session));
  app.use(
    '/api/builds',
    createBuildsRouter(session, {
      fetchFn: deps.fetchFn,
      buildPlannerDir: deps.buildPlannerDir,
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (deps.webDistDir && fs.existsSync(path.join(deps.webDistDir, 'index.html'))) {
    app.use(express.static(deps.webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(deps.webDistDir!, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (isHttpError(err)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const syntaxErr = err as { status?: number; type?: string; message?: string };
    if (syntaxErr?.type === 'entity.parse.failed' || syntaxErr?.status === 400) {
      res.status(400).json({ error: syntaxErr.message || 'Invalid JSON body' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return app;
}
