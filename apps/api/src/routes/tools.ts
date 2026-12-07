import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import type { ApprovalRow, ToolInvocationRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, notFound } from '../http/errors.js';
import { parseBody } from '../lib/validate.js';
import { setToolEnabled } from '../services/settings.js';
import {
  decideApproval,
  directToolAgent,
  executeTool,
  listToolViews,
  toApprovalView,
  toToolInvocationView,
} from '../tools/runtime.js';


export function registerToolRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/tools', async (request) => {
    return listToolViews(ctx, request.user!.id);
  });

  app.patch('/tools/:slug', async (request) => {
    const { slug } = request.params as { slug: string };
    const body = request.body as { enabled?: unknown };
    if (typeof body?.enabled !== 'boolean') throw badRequest('enabled must be a boolean');
    const views = listToolViews(ctx, request.user!.id);
    if (!views.some((tool) => tool.slug === slug)) throw notFound('Tool not found');
    setToolEnabled(ctx, request.user!.id, slug, body.enabled);
    audit(ctx.db, request.user!.id, body.enabled ? 'tool.enable' : 'tool.disable', 'tool', slug, null, request.ip);
    return listToolViews(ctx, request.user!.id).find((tool) => tool.slug === slug);
  });

  app.post('/tools/:slug/invoke', async (request) => {
    const { slug } = request.params as { slug: string };
    const body = request.body as { args?: unknown };
    if (!body || typeof body.args !== 'object' || body.args === null || Array.isArray(body.args)) {
      throw badRequest('args must be an object');
    }
    const result = await executeTool({
      ctx,
      userId: request.user!.id,
      runId: null,
      agentKey: 'tool_test',
      agent: directToolAgent(),
      tool: slug,
      args: body.args as Record<string, unknown>,
      toolCallsUsed: 0,
      maxToolCalls: 10,
    });
    return result;
  });

  app.get('/tool-invocations', async (request) => {
    const query = request.query as { limit?: string; runId?: string };
    const limit = Math.min(200, Math.max(1, Number(query.limit ?? 50) || 50));
    const rows = query.runId
      ? ctx.db.all<ToolInvocationRow>(
          'SELECT * FROM tool_invocations WHERE user_id = ? AND run_id = ? ORDER BY created_at DESC LIMIT ?',
          request.user!.id,
          query.runId,
          limit,
        )
      : ctx.db.all<ToolInvocationRow>(
          'SELECT * FROM tool_invocations WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
          request.user!.id,
          limit,
        );
    return rows.map(toToolInvocationView);
  });

  app.get('/approvals', async (request) => {
    const query = request.query as { status?: string; limit?: string };
    const limit = Math.min(200, Math.max(1, Number(query.limit ?? 50) || 50));
    const status = query.status ?? 'pending';
    const rows = ctx.db.all<ApprovalRow>(
      'SELECT * FROM approvals WHERE user_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?',
      request.user!.id,
      status,
      limit,
    );
    return rows.map(toApprovalView);
  });

  app.post('/approvals/:id/decide', async (request) => {
    const { id } = request.params as { id: string };
    const body = request.body as { decision?: unknown; reason?: unknown };
    if (body?.decision !== 'approved' && body?.decision !== 'denied') {
      throw badRequest('decision must be approved or denied');
    }
    const existing = ctx.db.get<ApprovalRow>(
      'SELECT * FROM approvals WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!existing) throw notFound('Approval not found');
    return await decideApproval(
      ctx,
      request.user!.id,
      id,
      body.decision,
      typeof body.reason === 'string' ? body.reason.slice(0, 1000) : null,
    );
  });
}
