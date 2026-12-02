import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config.js';
import { EngineRunner } from './engine/engineRunner.js';
import { type AuthenticatedRequest, requireAuth } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createAuthRouter } from './routes/auth.js';
import { createFilesRouter } from './routes/files.js';
import { createFoldersRouter } from './routes/folders.js';
import { createLabRouter } from './routes/lab.js';
import { createVersionsRouter } from './routes/versions.js';
import { createStore, type StoreBundle } from './storage/index.js';
import { StorageDomainError } from './storage/types.js';
import { createRequestId, logStructured } from './utils/logger.js';

export interface AppInstance {
  app: Express;
  store: StoreBundle;
  engine: EngineRunner;
}

export function createApp(
  config: AppConfig,
  deps?: { store?: StoreBundle; engine?: EngineRunner }
): AppInstance {
  const store = deps?.store ?? createStore(config);
  const engine =
    deps?.engine ??
    new EngineRunner({
      enginePath: config.enginePath,
      maxConcurrency: config.maxEngineConcurrency,
      maxQueue: config.maxEngineQueue,
      timeoutMs: config.engineTimeoutMs,
      maxOutputBytes: config.maxFileBytes * 4,
    });

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co'],
          workerSrc: ["'self'", 'blob:'],
          fontSrc: ["'self'", 'data:'],
        },
      },
    })
  );

  app.use(
    cors({
      origin: (origin, cb) => {
        const isLocalDevOrigin =
          config.nodeEnv !== 'production' &&
          Boolean(origin) &&
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin!);
        if (
          !origin ||
          isLocalDevOrigin ||
          config.allowedOrigins.includes('*') ||
          config.allowedOrigins.includes(origin)
        ) {
          cb(null, true);
          return;
        }
        cb(new StorageDomainError('CORS_FORBIDDEN', `Origin not allowed: ${origin}`, 403));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    const authReq = req as AuthenticatedRequest;
    authReq.requestId = createRequestId();
    res.setHeader('X-Request-Id', authReq.requestId);
    const start = performance.now();

    res.on('finish', () => {
      logStructured({
        level: res.statusCode >= 500 ? 'error' : 'info',
        requestId: authReq.requestId,
        event: 'http_request',
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      });
    });
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'smartvault-api',
      storageMode: config.storageMode,
      timestamp: new Date().toISOString(),
    });
  });

  const isTest = config.nodeEnv === 'test';
  const authLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30, disabled: isTest });
  const writeLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 120, disabled: isTest });

  app.use('/api/auth', authLimiter, createAuthRouter(store.auth, store.repo, config));

  const authGuard = requireAuth(store.auth);
  app.use('/api/files/:id/versions', authGuard, writeLimiter, createVersionsRouter(store.repo, engine, config));
  app.use('/api/files', authGuard, writeLimiter, createFilesRouter(store.repo, engine, config));
  app.use('/api/folders', authGuard, writeLimiter, createFoldersRouter(store.repo, engine, config));
  app.use('/api', createAnalyticsRouter(store.repo, config, authGuard));
  app.use('/api/lab', authGuard, writeLimiter, createLabRouter(store.repo, engine, config));

  // Explicit 404 JSON for unmatched /api routes so SPA fallback never intercepts API calls
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: `API route not found: ${req.method} ${req.originalUrl}`,
        requestId: req.requestId,
      },
    });
  });

  // Serve compiled React + Vite frontend & SPA fallback when clientDistDir is present
  const indexHtmlPath = path.join(config.clientDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    const assetsDir = path.join(config.clientDistDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      app.use(
        '/assets',
        express.static(assetsDir, {
          maxAge: '1y',
          immutable: true,
        })
      );
    }

    app.use(
      express.static(config.clientDistDir, {
        index: false,
        maxAge: '1h',
      })
    );

    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtmlPath, (err) => {
        if (err) next(err);
      });
    });
  }

  app.use(errorHandler);

  return { app, store, engine };
}
