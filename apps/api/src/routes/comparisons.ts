import type { FastifyInstance, FastifyReply } from 'fastify';
import { comparisonInputSchema, ratingSchema } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { ComparisonRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { conflict, notFound } from '../http/errors.js';
import { parseBody } from '../lib/validate.js';
import {
  comparisonView,
  createComparison,
  evaluateComparison,
  runComparison,
  startComparisonInBackground,
} from '../services/comparison.js';

function initSse(reply: FastifyReply): void {
  reply.hijack();
  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  reply.raw.write(': connected\n\n');
}

function sendSse(reply: FastifyReply, event: string, data: unknown): void {
  if (reply.raw.writableEnded) return;
  reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function registerComparisonRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/comparisons', async (request) => {
    const limit = Math.min(100, Math.max(1, Number((request.query as { limit?: string }).limit ?? 50) || 50));
    const rows = ctx.db.all<ComparisonRow>(
      'SELECT * FROM comparisons WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
      request.user!.id,
      limit,
    );
    return rows.map((row) => comparisonView(ctx, request.user!.id, row.id));
  });

  app.post('/comparisons', async (request, reply) => {
    const input = parseBody(comparisonInputSchema, request.body);
    const view = createComparison(ctx, request.user!.id, input);
    audit(ctx.db, request.user!.id, 'comparison.create', 'comparison', view.id, {
      models: input.modelRecordIds.length,
    }, request.ip);
    startComparisonInBackground(ctx, request.user!.id, view.id);
    return reply.code(201).send(view);
  });

  app.get('/comparisons/:id', async (request) => {
    const { id } = request.params as { id: string };
    return comparisonView(ctx, request.user!.id, id);
  });

  app.post('/comparisons/:id/run', async (request, reply) => {
    const { id } = request.params as { id: string };
    const comparison = ctx.db.get<ComparisonRow>(
      'SELECT * FROM comparisons WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!comparison) throw notFound('Comparison not found');
    if (comparison.status === 'running') throw conflict('Comparison is already running');
    ctx.db.run(
      "UPDATE comparison_responses SET status = 'pending', content = '', error = NULL, usage = NULL, latency_ms = NULL, ttft_ms = NULL, cost_usd = NULL WHERE comparison_id = ?",
      id,
    );
    startComparisonInBackground(ctx, request.user!.id, id);
    return reply.code(202).send(comparisonView(ctx, request.user!.id, id));
  });

  app.delete('/comparisons/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = ctx.db.run('DELETE FROM comparisons WHERE id = ? AND user_id = ?', id, request.user!.id);
    if (result.changes === 0) throw notFound('Comparison not found');
    audit(ctx.db, request.user!.id, 'comparison.delete', 'comparison', id, null, request.ip);
    return reply.code(204).send();
  });

  app.post('/comparisons/:id/evaluate', async (request) => {
    const { id } = request.params as { id: string };
    try {
      const evaluations = await evaluateComparison(ctx, request.user!.id, id);
      audit(ctx.db, request.user!.id, 'comparison.evaluate', 'comparison', id, null, request.ip);
      return { evaluations, view: comparisonView(ctx, request.user!.id, id) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new (await import('../http/errors.js')).AppError(
        503,
        'evaluation_unavailable',
        `Evaluation worker unavailable: ${message}`,
      );
    }
  });

  app.post('/comparisons/:id/responses/:responseId/rating', async (request) => {
    const { id, responseId } = request.params as { id: string; responseId: string };
    const input = parseBody(ratingSchema, request.body);
    comparisonView(ctx, request.user!.id, id);
    const result = ctx.db.run(
      'UPDATE comparison_responses SET rating = ? WHERE id = ? AND comparison_id = ?',
      input.rating,
      responseId,
      id,
    );
    if (result.changes === 0) throw notFound('Response not found');
    return { ok: true };
  });

  app.get('/comparisons/:id/events', async (request, reply) => {
    const { id } = request.params as { id: string };
    comparisonView(ctx, request.user!.id, id);
    initSse(reply);
    sendSse(reply, 'snapshot', comparisonView(ctx, request.user!.id, id));
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      unsubscribe();
      if (!reply.raw.writableEnded) reply.raw.end();
    };
    const unsubscribe = ctx.bus.subscribe(`comparison:${id}`, (event) => {
      sendSse(reply, event.event, event.data);
      if (event.event === 'status') {
        const data = event.data as { status?: string };
        if (data.status === 'completed' || data.status === 'failed') {
          sendSse(reply, 'snapshot', comparisonView(ctx, request.user!.id, id));
          close();
        }
      }
    });
    reply.raw.on('close', () => {
      if (!closed) {
        closed = true;
        unsubscribe();
      }
    });
  });
}
