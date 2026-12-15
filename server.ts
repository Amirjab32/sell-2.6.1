import 'dotenv/config';
import express, {
  type NextFunction,
  type Request as ExpressRequest,
  type Response as ExpressResponse,
} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { handleApiRequest } from './server/api';
import { LocalD1Database } from './server/d1-local';
import type { ServerEnvConfig } from './server/db-types';
import { seedDevBannersIfEmpty, seedDevDatabaseIfEmpty } from './server/dev-seed';
import {
  handleSeoRequest,
  isAdminRoutePath,
  isPrivateNoIndexPath,
  isSeoManagedPath,
} from './server/seo';

const PORT = 3000;
const appEnv = process.env.APP_ENV || (process.env.NODE_ENV === 'production' ? 'production' : 'development');
const sqlitePath = process.env.LOCAL_SQLITE_PATH || path.resolve(process.cwd(), '.data/local.db');
const migrationsDir = path.resolve(process.cwd(), 'migrations');

function toWebRequest(req: ExpressRequest): Request {
  const protocol = req.protocol || 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  const fullUrl = `${protocol}://${host}${req.originalUrl}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      headers.set(key, value.join(', '));
    } else if (typeof value === 'string') {
      headers.set(key, value);
    }
  }

  const hasBody =
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    Buffer.isBuffer(req.body) &&
    req.body.length > 0;

  return new Request(fullUrl, {
    method: req.method,
    headers,
    body: hasBody ? new Uint8Array(req.body) : undefined,
  });
}

async function sendWebResponse(res: ExpressResponse, webResponse: Response): Promise<void> {
  res.status(webResponse.status);
  webResponse.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  if (webResponse.body === null) {
    res.end();
    return;
  }
  const arrayBuf = await webResponse.arrayBuffer();
  res.send(Buffer.from(arrayBuf));
}

async function startServer() {
  const db = new LocalD1Database(sqlitePath);
  if (fs.existsSync(migrationsDir)) {
    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of migrationFiles) {
      db.applyMigration(path.join(migrationsDir, file));
    }
  }

  // Seed sample hardware data ONLY in local development when the database is empty
  if (appEnv !== 'production') {
    await seedDevDatabaseIfEmpty(db);
    await seedDevBannersIfEmpty(db);
  }

  const serverEnv: ServerEnvConfig = {
    ADMIN_SYNC_TOKEN: process.env.ADMIN_SYNC_TOKEN,
    SOURCE_CATALOG_URL: process.env.SOURCE_CATALOG_URL,
    SOURCE_CATALOG_TOKEN: process.env.SOURCE_CATALOG_TOKEN,
    APP_ENV: appEnv,
    MEDIA_BASE_URL: process.env.MEDIA_BASE_URL,
    PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL,
    ALLOW_SEARCH_INDEXING: process.env.ALLOW_SEARCH_INDEXING,
    ZARINPAL_MERCHANT_ID: process.env.ZARINPAL_MERCHANT_ID,
    ZARINPAL_SANDBOX: process.env.ZARINPAL_SANDBOX,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
  };

  const app = express();

  // Read raw body for /api/* so Web Request handler parses JSON uniformly
  app.use('/api', express.raw({ type: '*/*', limit: '5mb' }), async (req: ExpressRequest, res: ExpressResponse) => {
    try {
      const webRequest = toWebRequest(req);
      const webResponse = await handleApiRequest(webRequest, db, serverEnv);
      await sendWebResponse(res, webResponse);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal Server Error';
      res.status(500).json({ error: message });
    }
  });

  const makeSeoMiddleware =
    (getTemplateHtml: (req: ExpressRequest) => Promise<string>) =>
    async (req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || !isSeoManagedPath(req.path)) {
        next();
        return;
      }
      try {
        const webRequest = toWebRequest(req);
        const seoResponse = await handleSeoRequest({
          request: webRequest,
          db,
          env: serverEnv,
          getTemplateHtml: () => getTemplateHtml(req),
        });
        if (seoResponse) {
          await sendWebResponse(res, seoResponse);
          return;
        }
        next();
      } catch (err) {
        next(err);
      }
    };

  app.use((req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
    if (isAdminRoutePath(req.path) || isPrivateNoIndexPath(req.path)) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    next();
  });

  if (process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'))) {
    const distPath = path.resolve(process.cwd(), 'dist');
    const distIndexPath = path.join(distPath, 'index.html');
    app.use(express.static(distPath, { index: false }));
    app.use(makeSeoMiddleware(() => fs.promises.readFile(distIndexPath, 'utf-8')));
    app.get('*', (_req, res) => {
      res.sendFile(distIndexPath);
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(
      makeSeoMiddleware(async (req) => {
        const rawHtml = await fs.promises.readFile(
          path.resolve(process.cwd(), 'index.html'),
          'utf-8'
        );
        return vite.transformIndexHtml(req.originalUrl, rawHtml);
      })
    );
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT} (${appEnv})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
