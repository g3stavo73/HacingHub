import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { AppConfig } from './config.js';
import type { Database } from './db/database.js';
import { createContext, type AppContext } from './context.js';
import { AppError } from './http/errors.js';
import { ProviderError } from './providers/types.js';
import { metrics } from './metrics.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerGitHubAuthRoutes } from './routes/githubAuth.js';
import { registerHuggingFaceAuthRoutes } from './routes/huggingFaceAuth.js';
import { registerGitHubAppRoutes } from './routes/githubApp.js';
import { registerProviderRoutes } from './routes/providers.js';
import { registerProviderOAuthRoutes } from './routes/providerOAuth.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerIdeRoutes } from './routes/ide.js';
import { registerTerminalRoutes } from './routes/terminal.js';
import { registerConversationRoutes } from './routes/conversations.js';
import { registerComparisonRoutes } from './routes/comparisons.js';
import { registerOrchestrationRoutes } from './routes/orchestrations.js';
import { registerAgentSystemRoutes } from './routes/agentSystems.js';
import { registerToolRoutes } from './routes/tools.js';
import { registerUsageRoutes } from './routes/usage.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerPlatformRoutes, VERSION } from './routes/platform.js';

export interface BuiltApp {
  app: FastifyInstance;
  ctx: AppContext;
}

const PUBLIC_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/firebase',
  '/api/auth/providers',
  '/api/auth/github/start',
  '/api/auth/github/callback',
  '/api/auth/github/exchange',
  '/api/auth/huggingface/start',
  '/api/auth/huggingface/callback',
  '/api/auth/huggingface/exchange',
  '/api/providers/oauth/huggingface/callback',
]);

export async function buildApp(config: AppConfig, db: Database): Promise<BuiltApp> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: ['req.headers.authorization', 'req.headers["x-api-key"]', '*.apiKey', '*.credential'],
    },
    bodyLimit: config.maxBodyBytes,
    genReqId: () => randomUUID(),
    trustProxy: true,
  });
  const ctx = createContext(config, db);

  await app.register(cors, {
    origin: config.corsOrigins.length ? config.corsOrigins : false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'x-api-key'],
    exposedHeaders: ['x-request-id'],
    maxAge: 600,
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.user?.id ?? request.ip,
    errorResponseBuilder: (_request, context) => ({
      error: {
        code: 'rate_limited',
        message: `Too many requests. Retry after ${context.after}.`,
      },
    }),
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
  });

  app.addHook('preHandler', async (request) => {
    if (request.method === 'OPTIONS') return;
    const pathname = (request.url.split('?')[0] ?? '').replace(/\/$/, '');
    if (!pathname.startsWith('/api/')) return;
    if (PUBLIC_PATHS.has(pathname)) return;
    const apiKey = request.headers['x-api-key'];
    request.user = await ctx.auth.resolve(
      request.headers.authorization,
      typeof apiKey === 'string' ? apiKey : undefined,
    );
  });

  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unknown';
    const labels = { method: request.method, route, status: String(reply.statusCode) };
    metrics.inc('hacinghub_http_requests_total', labels);
    metrics.observe('hacinghub_http_request_duration_ms', reply.elapsedTime, {
      method: request.method,
      route,
    });
  });

  app.setErrorHandler((error, request, reply) => {
    const err = error as Error & { statusCode?: number; validation?: unknown };
    if (error instanceof AppError) {
      if (error.statusCode >= 500) request.log.error({ err: error }, error.message);
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          requestId: request.id,
        },
      });
    }
    if (error instanceof ProviderError) {
      request.log.warn({ err: error, requestId: request.id }, 'Provider request failed');
      return reply.code(502).send({
        error: {
          code: error.code,
          message: error.message,
          retryable: error.retryable,
          requestId: request.id,
        },
      });
    }
    if (err.validation) {
      return reply.code(400).send({
        error: {
          code: 'bad_request',
          message: err.message,
          details: err.validation,
          requestId: request.id,
        },
      });
    }
    const statusCode = err.statusCode ?? 500;
    if (statusCode >= 500) {
      request.log.error({ err: error, requestId: request.id }, 'Unhandled request error');
      metrics.inc('hacinghub_http_errors_total', { type: 'internal' });
      return reply.code(statusCode).send({
        error: {
          code: 'internal_error',
          message: config.isProduction ? 'Internal server error' : err.message,
          requestId: request.id,
        },
      });
    }
    return reply.code(statusCode).send({
      error: {
        code: 'request_error',
        message: err.message,
        requestId: request.id,
      },
    });
  });

  app.get('/healthz', async () => ({ ok: true, version: VERSION }));
  app.get('/readyz', async (_request, reply) => {
    try {
      db.get('SELECT 1 AS ok');
      return { ok: true, database: 'ready' };
    } catch (error) {
      return reply.code(503).send({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
  app.get('/metrics', async (_request, reply) => {
    reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8');
    return metrics.render();
  });

  await app.register(
    async (api) => {
      registerAuthRoutes(api, ctx);
      registerGitHubAuthRoutes(api, ctx);
      registerHuggingFaceAuthRoutes(api, ctx);
      registerGitHubAppRoutes(api, ctx);
      registerProviderRoutes(api, ctx);
      registerProviderOAuthRoutes(api, ctx);
      registerIntegrationRoutes(api, ctx);
      registerIdeRoutes(api, ctx);
      registerTerminalRoutes(api, ctx);
      registerConversationRoutes(api, ctx);
      registerComparisonRoutes(api, ctx);
      registerOrchestrationRoutes(api, ctx);
      registerAgentSystemRoutes(api, ctx);
      registerToolRoutes(api, ctx);
      registerUsageRoutes(api, ctx);
      registerSettingsRoutes(api, ctx);
      registerPlatformRoutes(api, ctx);
    },
    { prefix: '/api' },
  );

  const indexFile = path.join(config.webDist, 'index.html');
  if (fs.existsSync(indexFile)) {
    await app.register(fastifyStatic, {
      root: config.webDist,
      prefix: '/',
      wildcard: true,
      index: ['index.html'],
      maxAge: config.isProduction ? '1h' : 0,
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({
        error: { code: 'not_found', message: `Route ${request.method} ${request.url} not found` },
      });
    });
  } else {
    app.setNotFoundHandler((request, reply) => {
      reply.code(404).send({
        error: { code: 'not_found', message: `Route ${request.method} ${request.url} not found` },
      });
    });
  }

  return { app, ctx };
}
