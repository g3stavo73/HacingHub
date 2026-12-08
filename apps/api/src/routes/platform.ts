import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { forbidden } from '../http/errors.js';

export const VERSION = '0.5.0';

export function registerPlatformRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/platform/services', async () => {
    const [aiWorker, policy] = await Promise.all([ctx.aiWorker.health(), ctx.policy.health()]);
    let database = { ok: false, detail: 'unavailable' };
    try {
      ctx.db.get('SELECT 1 AS ok');
      database = { ok: true, detail: 'sqlite (WAL)' };
    } catch (error) {
      database = { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
    return {
      version: VERSION,
      services: {
        api: { ok: true, detail: `node ${process.version}` },
        database,
        aiWorker: { ...aiWorker, role: 'evaluation, analytics, sandboxed Python' },
        policyEngine: { ...policy, role: 'tool policy, quotas, graph validation' },
        eventBus: { ok: true, detail: `${ctx.bus.listenerCount('*')} wildcard listeners` },
      },
      time: new Date().toISOString(),
    };
  });

  app.get('/platform/stats', async (request) => {
    const userId = request.user!.id;
    const counts = ctx.db.get<{
      conversations: number;
      messages: number;
      comparisons: number;
      orchestrations: number;
      agent_systems: number;
      agent_runs: number;
      providers: number;
      models: number;
      tools_calls: number;
      pending_approvals: number;
      integrations: number;
      integration_runs: number;
      terminal_commands: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM conversations WHERE user_id = ?) AS conversations,
        (SELECT COUNT(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = ?) AS messages,
        (SELECT COUNT(*) FROM comparisons WHERE user_id = ?) AS comparisons,
        (SELECT COUNT(*) FROM orchestration_runs WHERE user_id = ?) AS orchestrations,
        (SELECT COUNT(*) FROM agent_systems WHERE user_id = ?) AS agent_systems,
        (SELECT COUNT(*) FROM agent_system_runs WHERE user_id = ?) AS agent_runs,
        (SELECT COUNT(*) FROM providers WHERE user_id = ?) AS providers,
        (SELECT COUNT(*) FROM models WHERE user_id = ?) AS models,
        (SELECT COUNT(*) FROM tool_invocations WHERE user_id = ?) AS tools_calls,
        (SELECT COUNT(*) FROM approvals WHERE user_id = ? AND status = 'pending') AS pending_approvals,
        (SELECT COUNT(*) FROM integrations WHERE user_id = ?) AS integrations,
        (SELECT COUNT(*) FROM integration_runs WHERE user_id = ?) AS integration_runs,
        (SELECT COUNT(*) FROM terminal_commands WHERE user_id = ?) AS terminal_commands`,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
    );
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const usage = ctx.db.get<{ tokens: number; cost: number; requests: number }>(
      `SELECT COALESCE(SUM(total_tokens),0) AS tokens, COALESCE(SUM(cost_usd),0) AS cost, COUNT(*) AS requests
       FROM usage_records WHERE user_id = ? AND created_at >= ?`,
      userId,
      today.toISOString(),
    );
    const recent = ctx.db.all<{ id: string; title: string; updated_at: string }>(
      'SELECT id, title, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5',
      userId,
    );
    return {
      counts: counts ?? {},
      today: usage ?? { tokens: 0, cost: 0, requests: 0 },
      recentConversations: recent,
    };
  });

  app.get('/audit', async (request) => {
    if (request.user!.role !== 'admin') throw forbidden('Admin role required');
    const limit = Math.min(500, Math.max(1, Number((request.query as { limit?: string }).limit ?? 100) || 100));
    return ctx.db.all(
      'SELECT * FROM audit_log ORDER BY id DESC LIMIT ?',
      limit,
    );
  });
}
