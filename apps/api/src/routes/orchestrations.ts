import type { FastifyInstance, FastifyReply } from 'fastify';
import { orchestrationInputSchema } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { OrchestrationRunRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import { getModelForUser } from '../services/models.js';
import {
  cancelOrchestration,
  orchestrationRunView,
  startOrchestration,
} from '../engine/orchestrator.js';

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

export function registerOrchestrationRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/orchestrations', async (request) => {
    const limit = Math.min(100, Math.max(1, Number((request.query as { limit?: string }).limit ?? 50) || 50));
    const rows = ctx.db.all<OrchestrationRunRow>(
      'SELECT * FROM orchestration_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
      request.user!.id,
      limit,
    );
    return rows.map((row) => orchestrationRunView(ctx, request.user!.id, row.id));
  });

  app.post('/orchestrations', async (request, reply) => {
    const input = parseBody(orchestrationInputSchema, request.body);
    const keys = new Set<string>();
    for (const agent of input.agents) {
      if (keys.has(agent.key)) throw badRequest(`Duplicate agent key: ${agent.key}`);
      keys.add(agent.key);
      getModelForUser(ctx.db, request.user!.id, agent.modelRecordId);
    }
    if (input.reviewAgentKey && !keys.has(input.reviewAgentKey)) {
      throw badRequest('reviewAgentKey does not match any agent');
    }
    const id = newId('orc');
    const createdAt = now();
    ctx.db.run(
      `INSERT INTO orchestration_runs
        (id, user_id, objective, strategy, review_agent_key, status, agents, limits, usage, cost_usd, created_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?, 0, ?)`,
      id,
      request.user!.id,
      input.objective,
      input.strategy,
      input.reviewAgentKey ?? null,
      JSON.stringify(input.agents),
      JSON.stringify(input.limits),
      JSON.stringify({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
      createdAt,
    );
    audit(ctx.db, request.user!.id, 'orchestration.create', 'orchestration', id, {
      strategy: input.strategy,
      agents: input.agents.length,
    }, request.ip);
    startOrchestration(ctx, request.user!.id, id);
    return reply.code(201).send(orchestrationRunView(ctx, request.user!.id, id));
  });

  app.get('/orchestrations/:id', async (request) => {
    const { id } = request.params as { id: string };
    return orchestrationRunView(ctx, request.user!.id, id);
  });

  app.post('/orchestrations/:id/start', async (request, reply) => {
    const { id } = request.params as { id: string };
    const run = ctx.db.get<OrchestrationRunRow>(
      'SELECT * FROM orchestration_runs WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!run) throw notFound('Orchestration run not found');
    if (!['queued', 'failed', 'cancelled'].includes(run.status)) {
      throw conflict(`Run cannot be started from status ${run.status}`);
    }
    ctx.db.transaction(() => {
      ctx.db.run('DELETE FROM orchestration_tasks WHERE run_id = ?', id);
      ctx.db.run('DELETE FROM orchestration_messages WHERE run_id = ?', id);
      ctx.db.run('DELETE FROM orchestration_events WHERE run_id = ?', id);
      ctx.db.run(
        `UPDATE orchestration_runs SET status = 'queued', result = NULL, error = NULL, usage = ?,
           cost_usd = 0, started_at = NULL, finished_at = NULL WHERE id = ?`,
        JSON.stringify({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
        id,
      );
    });
    startOrchestration(ctx, request.user!.id, id);
    return reply.code(202).send(orchestrationRunView(ctx, request.user!.id, id));
  });

  app.post('/orchestrations/:id/cancel', async (request) => {
    const { id } = request.params as { id: string };
    const cancelled = cancelOrchestration(ctx, request.user!.id, id);
    return { cancelled };
  });

  app.delete('/orchestrations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    cancelOrchestration(ctx, request.user!.id, id);
    const result = ctx.db.run(
      'DELETE FROM orchestration_runs WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (result.changes === 0) throw notFound('Orchestration run not found');
    return reply.code(204).send();
  });

  app.get('/orchestrations/:id/events', async (request, reply) => {
    const { id } = request.params as { id: string };
    const view = orchestrationRunView(ctx, request.user!.id, id);
    initSse(reply);
    sendSse(reply, 'snapshot', view);
    if (['succeeded', 'failed', 'cancelled'].includes(view.status)) {
      reply.raw.end();
      return;
    }
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      unsubscribe();
      if (!reply.raw.writableEnded) reply.raw.end();
    };
    const unsubscribe = ctx.bus.subscribe(`orchestration:${id}`, (event) => {
      sendSse(reply, event.event, event.data);
      if (event.event === 'run_finished') {
        sendSse(reply, 'snapshot', orchestrationRunView(ctx, request.user!.id, id));
        close();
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
