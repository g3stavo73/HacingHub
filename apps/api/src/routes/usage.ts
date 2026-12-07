import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { badRequest } from '../http/errors.js';
import { recentUsage, usageSummary, usageTimeseries } from '../services/usage.js';

function parseRange(query: { from?: string; to?: string }): { from: string; to: string } {
  const to = query.to ? new Date(query.to) : new Date();
  const from = query.from ? new Date(query.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw badRequest('from and to must be valid ISO dates');
  }
  if (from.getTime() > to.getTime()) throw badRequest('from must be before to');
  return { from: from.toISOString(), to: to.toISOString() };
}

export function registerUsageRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/usage/summary', async (request) => {
    const range = parseRange(request.query as { from?: string; to?: string });
    return usageSummary(ctx.db, request.user!.id, range.from, range.to);
  });

  app.get('/usage/timeseries', async (request) => {
    const query = request.query as { from?: string; to?: string; bucket?: string };
    const range = parseRange(query);
    const bucket = query.bucket === 'hour' ? 'hour' : 'day';
    return usageTimeseries(ctx.db, request.user!.id, range.from, range.to, bucket);
  });

  app.get('/usage/records', async (request) => {
    const limit = Math.min(500, Math.max(1, Number((request.query as { limit?: string }).limit ?? 100) || 100));
    return recentUsage(ctx.db, request.user!.id, limit);
  });
}
