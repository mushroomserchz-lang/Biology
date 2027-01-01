import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { AppContext } from './context';
import { createProductionDatabase, migrate, type Database } from './db';
import { parsePositiveInt } from './lib/http';
import { registerAuthRoutes } from './routes/auth';
import { registerCloudRoutes } from './routes/cloud';
import { registerLeaderboardRoutes } from './routes/leaderboards';
import { registerMarketRoutes } from './routes/market';
import { registerRetrievalRoutes } from './routes/retrieval';

export interface CreateAppOptions {
  database?: Database;
  env?: Record<string, string | undefined>;
  logger?: boolean;
  migrationsPath?: string;
  fetchImpl?: typeof fetch;
}

function resolveWebDistDir(env: Record<string, string | undefined>): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  if (env.WEB_DIST_DIR) {
    return fs.existsSync(path.join(env.WEB_DIST_DIR, 'index.html')) ? env.WEB_DIST_DIR : null;
  }
  const candidates = [
    path.resolve(here, '../../web/dist'),
    path.resolve(here, '../web/dist'),
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return null;
}

export async function createApp(options: CreateAppOptions = {}): Promise<FastifyInstance> {
  const env: Record<string, string | undefined> = { ...process.env, ...options.env };
  const appOrigin = (env.APP_ORIGIN || 'http://localhost:8080').replace(/\/+$/, '');
  const secureCookies = appOrigin.startsWith('https://');
  const oauthConfigured = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);

  const ownsDatabase = !options.database;
  const db: Database = options.database ?? createProductionDatabase(env);
  await migrate(db, options.migrationsPath ?? env.MIGRATIONS_DIR);

  const app = Fastify({
    bodyLimit: 16 * 1024 * 1024,
    logger: options.logger ?? false,
  });

  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    if (text.trim().length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = new Error('请求体 JSON 格式无效（invalid_json）。') as Error & {
        statusCode: number;
        code: string;
      };
      err.statusCode = 400;
      err.code = 'FST_ERR_CTP_INVALID_JSON';
      done(err);
    }
  });

  if (ownsDatabase) {
    app.addHook('onClose', async () => {
      await db.close();
    });
  }

  app.addHook('onRoute', (routeOptions) => {
    const url = routeOptions.url || '';
    if (
      url.startsWith('/api/auth/') ||
      url.startsWith('/api/cloud/') ||
      url === '/api/retrieval-codes/resolve'
    ) {
      routeOptions.config = {
        ...routeOptions.config,
        rateLimit: { max: 60, timeWindow: '1 minute' },
      };
    }
  });

  await app.register(cors, {
    origin: [appOrigin],
    credentials: true,
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
  });

  app.addHook('onRequest', async (req, reply) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
    const pathname = (req.url.split('?')[0] ?? '').toLowerCase();
    if (pathname !== '/api' && !pathname.startsWith('/api/')) return;

    const origin = req.headers.origin;
    if (origin === undefined || origin === '') return;

    const normalizedOrigin = origin.replace(/\/+$/, '');
    if (normalizedOrigin === appOrigin) return;

    const host = req.headers.host;
    if (origin.startsWith('http://') || origin.startsWith('https://')) {
      if (host) {
        try {
          const originNormalizedUrl = new URL(origin).origin.toLowerCase();
          const sameAsHttpHost = new URL(`http://${host.toLowerCase()}`).origin.toLowerCase() === originNormalizedUrl;
          const sameAsHttpsHost =
            new URL(`https://${host.toLowerCase()}`).origin.toLowerCase() === originNormalizedUrl;
          if (sameAsHttpHost || sameAsHttpsHost) return;
        } catch {
          // Invalid origin URL falls through to rejection.
        }
      }
    }

    return reply.code(403).send({
      error: 'forbidden_origin',
      message: '跨站请求来源不被允许（Origin 校验失败）。',
    });
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    return payload;
  });

  app.setErrorHandler((error: unknown, req, reply) => {
    const err = error as { code?: string; statusCode?: number; message?: string } | null;
    const code = err?.code;
    if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.code(413).send({ error: '请求体超过大小限制（payload_too_large）。' });
    }
    if (code === 'FST_ERR_CTP_EMPTY_JSON_BODY' || code === 'FST_ERR_CTP_INVALID_JSON') {
      return reply.code(400).send({ error: '请求体 JSON 格式无效（invalid_json）。' });
    }

    const rawStatus = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
    if (status >= 500) {
      req.log.error(error);
      return reply.code(500).send({ error: '服务器内部错误（internal_server_error）。' });
    }
    return reply.code(status).send({ error: err?.message || 'request_error' });
  });

  const ctx: AppContext = {
    db,
    env,
    appOrigin,
    secureCookies,
    oauthConfigured,
    fetchImpl: options.fetchImpl ?? globalThis.fetch,
    autoSnapshotsLimit: parsePositiveInt(env.CLOUD_AUTO_SNAPSHOTS, 5),
    manualSlotsLimit: parsePositiveInt(env.CLOUD_MANUAL_SLOTS, 3),
    maxCloudSnapshotBytes: parsePositiveInt(env.MAX_CLOUD_SNAPSHOT_BYTES, 8 * 1024 * 1024),
    maxPinnedPerZone: parsePositiveInt(env.CLOUD_MAX_PINNED, 20),
  };

  app.get('/api/health', async () => ({
    status: 'ok',
    version: '1.0.0',
    oauthConfigured: ctx.oauthConfigured,
    cloudEnabled: true,
    time: new Date().toISOString(),
  }));

  registerAuthRoutes(app, ctx);
  registerCloudRoutes(app, ctx);
  registerRetrievalRoutes(app, ctx);
  registerMarketRoutes(app, ctx);
  registerLeaderboardRoutes(app, ctx);

  const webDistDir = resolveWebDistDir(env);
  if (webDistDir) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      index: ['index.html'],
      dotfiles: 'deny',
    });
  }

  app.setNotFoundHandler((req, reply) => {
    const pathname = req.url.split('?')[0] ?? '';
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return reply.code(404).send({ error: 'not_found' });
    }
    if (
      webDistDir &&
      req.method === 'GET' &&
      !pathname.startsWith('/.') &&
      !pathname.includes('/.') &&
      !pathname.includes('.env') &&
      !pathname.endsWith('.map')
    ) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'not_found' });
  });

  return app;
}
