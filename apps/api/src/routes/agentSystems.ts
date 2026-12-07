import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  agentSystemConfigSchema,
  agentSystemInputSchema,
  emptyAgentSystemConfig,
  type AgentSystemConfig,
  type AgentSystemView,
} from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import { parseJson } from '../db/database.js';
import type { AgentSystemRow, AgentSystemRunRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, conflict, notFound } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import { getModelForUser } from '../services/models.js';
import { validateAgentGraph } from '../engine/agentExecutor.js';
import {
  agentSystemRunView,
  cancelAgentSystemRun,
  startAgentSystemRun,
} from '../engine/customSystem.js';

function toSystemView(row: AgentSystemRow): AgentSystemView {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    config: parseJson<AgentSystemConfig>(row.config, emptyAgentSystemConfig()),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function validateConfig(ctx: AppContext, userId: string, config: AgentSystemConfig): Promise<void> {
  const errors = validateAgentGraph(config.agents, config.entryAgentKey, config.edges);
  if (errors.length) throw badRequest('Invalid agent system', errors);
  for (const agent of config.agents) getModelForUser(ctx.db, userId, agent.modelRecordId);
  if (config.review.enabled && config.review.reviewerKey) {
    if (!config.agents.some((a) => a.key === config.review.reviewerKey)) {
      throw badRequest('reviewerKey does not match any agent');
    }
  }
  const remote = await ctx.policy.validateGraph({
    entryAgentKey: config.entryAgentKey,
    agents: config.agents.map((agent) => ({
      key: agent.key,
      name: agent.name,
      modelRecordId: agent.modelRecordId,
      permissionMode: agent.permissionMode,
      tools: agent.tools,
      deniedTools: agent.deniedTools,
    })),
    edges: config.edges.map((edge) => ({ from: edge.from, to: edge.to, kind: edge.kind })),
  });
  if (remote && !remote.valid) {
    throw badRequest('Invalid agent system', remote.errors.map((issue) => issue.message));
  }
}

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

export function registerAgentSystemRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/agent-systems', async (request) => {
    const rows = ctx.db.all<AgentSystemRow>(
      'SELECT * FROM agent_systems WHERE user_id = ? ORDER BY updated_at DESC',
      request.user!.id,
    );
    return rows.map(toSystemView);
  });

  app.post('/agent-systems', async (request, reply) => {
    const input = parseBody(agentSystemInputSchema, request.body);
    await validateConfig(ctx, request.user!.id, input.config as AgentSystemConfig);
    const id = newId('ags');
    const createdAt = now();
    ctx.db.run(
      `INSERT INTO agent_systems (id, user_id, name, description, config, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      id,
      request.user!.id,
      input.name,
      input.description,
      JSON.stringify(input.config),
      createdAt,
      createdAt,
    );
    audit(ctx.db, request.user!.id, 'agent_system.create', 'agent_system', id, {
      agents: input.config.agents.length,
      topology: input.config.topology,
    }, request.ip);
    const row = ctx.db.get<AgentSystemRow>('SELECT * FROM agent_systems WHERE id = ?', id);
    if (!row) throw new Error('Failed to create agent system');
    return reply.code(201).send(toSystemView(row));
  });

  app.get('/agent-systems/:id', async (request) => {
    const { id } = request.params as { id: string };
    const row = ctx.db.get<AgentSystemRow>(
      'SELECT * FROM agent_systems WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!row) throw notFound('Agent system not found');
    const runs = ctx.db.all<AgentSystemRunRow>(
      'SELECT * FROM agent_system_runs WHERE system_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 20',
      id,
      request.user!.id,
    );
    return { ...toSystemView(row), runs: runs.map((r) => agentSystemRunView(ctx, request.user!.id, r.id)) };
  });

  app.patch('/agent-systems/:id', async (request) => {
    const { id } = request.params as { id: string };
    const row = ctx.db.get<AgentSystemRow>(
      'SELECT * FROM agent_systems WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!row) throw notFound('Agent system not found');
    const input = parseBody(agentSystemInputSchema.partial(), request.body);
    if (input.config) await validateConfig(ctx, request.user!.id, input.config as AgentSystemConfig);
    ctx.db.run(
      'UPDATE agent_systems SET name = ?, description = ?, config = ?, version = version + 1, updated_at = ? WHERE id = ?',
      input.name ?? row.name,
      input.description ?? row.description,
      input.config ? JSON.stringify(input.config) : row.config,
      now(),
      id,
    );
    audit(ctx.db, request.user!.id, 'agent_system.update', 'agent_system', id, null, request.ip);
    const updated = ctx.db.get<AgentSystemRow>('SELECT * FROM agent_systems WHERE id = ?', id);
    if (!updated) throw notFound('Agent system not found');
    return toSystemView(updated);
  });

  app.delete('/agent-systems/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = ctx.db.run('DELETE FROM agent_systems WHERE id = ? AND user_id = ?', id, request.user!.id);
    if (result.changes === 0) throw notFound('Agent system not found');
    audit(ctx.db, request.user!.id, 'agent_system.delete', 'agent_system', id, null, request.ip);
    return reply.code(204).send();
  });

  app.post('/agent-systems/:id/duplicate', async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = ctx.db.get<AgentSystemRow>(
      'SELECT * FROM agent_systems WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!row) throw notFound('Agent system not found');
    const newSystemId = newId('ags');
    const createdAt = now();
    ctx.db.run(
      `INSERT INTO agent_systems (id, user_id, name, description, config, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      newSystemId,
      request.user!.id,
      `${row.name} (copy)`,
      row.description,
      row.config,
      createdAt,
      createdAt,
    );
    const copy = ctx.db.get<AgentSystemRow>('SELECT * FROM agent_systems WHERE id = ?', newSystemId);
    if (!copy) throw new Error('Failed to duplicate');
    return reply.code(201).send(toSystemView(copy));
  });

  app.get('/agent-systems/:id/export', async (request) => {
    const { id } = request.params as { id: string };
    const row = ctx.db.get<AgentSystemRow>(
      'SELECT * FROM agent_systems WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!row) throw notFound('Agent system not found');
    return {
      format: 'hacinghub.agent-system/v1',
      exportedAt: now(),
      name: row.name,
      description: row.description,
      config: parseJson(row.config, {}),
    };
  });

  app.post('/agent-systems/import', async (request, reply) => {
    const body = request.body as Record<string, unknown>;
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Imported agent system';
    const description = typeof body.description === 'string' ? body.description : '';
    const config = parseBody(agentSystemConfigSchema, body.config) as AgentSystemConfig;
    await validateConfig(ctx, request.user!.id, config);
    const id = newId('ags');
    const createdAt = now();
    ctx.db.run(
      `INSERT INTO agent_systems (id, user_id, name, description, config, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      id,
      request.user!.id,
      name,
      description,
      JSON.stringify(config),
      createdAt,
      createdAt,
    );
    const row = ctx.db.get<AgentSystemRow>('SELECT * FROM agent_systems WHERE id = ?', id);
    if (!row) throw new Error('Failed to import');
    return reply.code(201).send(toSystemView(row));
  });

  app.post('/agent-systems/:id/runs', async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = ctx.db.get<AgentSystemRow>(
      'SELECT * FROM agent_systems WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!row) throw notFound('Agent system not found');
    const body = request.body as { objective?: unknown };
    const objective = typeof body.objective === 'string' ? body.objective.trim() : '';
    if (!objective) throw badRequest('objective is required');
    const runId = newId('asr');
    ctx.db.run(
      `INSERT INTO agent_system_runs
        (id, system_id, user_id, system_name, objective, status, config, usage, cost_usd, created_at)
       VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, 0, ?)`,
      runId,
      id,
      request.user!.id,
      row.name,
      objective,
      row.config,
      JSON.stringify({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
      now(),
    );
    audit(ctx.db, request.user!.id, 'agent_system.run', 'agent_system', id, { runId }, request.ip);
    startAgentSystemRun(ctx, request.user!.id, runId);
    return reply.code(201).send(agentSystemRunView(ctx, request.user!.id, runId));
  });

  app.get('/agent-systems/:id/runs', async (request) => {
    const { id } = request.params as { id: string };
    const rows = ctx.db.all<AgentSystemRunRow>(
      'SELECT * FROM agent_system_runs WHERE system_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 50',
      id,
      request.user!.id,
    );
    return rows.map((row) => agentSystemRunView(ctx, request.user!.id, row.id));
  });

  app.get('/agent-runs/:id', async (request) => {
    const { id } = request.params as { id: string };
    return agentSystemRunView(ctx, request.user!.id, id);
  });

  app.post('/agent-runs/:id/cancel', async (request) => {
    const { id } = request.params as { id: string };
    return { cancelled: cancelAgentSystemRun(ctx, request.user!.id, id) };
  });

  app.get('/agent-runs/:id/events', async (request, reply) => {
    const { id } = request.params as { id: string };
    const view = agentSystemRunView(ctx, request.user!.id, id);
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
    const unsubscribe = ctx.bus.subscribe(`agentrun:${id}`, (event) => {
      sendSse(reply, event.event, event.data);
      if (event.event === 'run_finished') {
        sendSse(reply, 'snapshot', agentSystemRunView(ctx, request.user!.id, id));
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
