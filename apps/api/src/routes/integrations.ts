import type { FastifyInstance } from 'fastify';
import { integrationInputSchema, type IntegrationInput } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { IntegrationRow, IntegrationRunRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, notFound } from '../http/errors.js';
import { parseBody } from '../lib/validate.js';
import {
  createIntegration,
  discoverCliTools,
  executeIntegration,
  integrationTemplates,
  testIntegration,
  toIntegrationRunView,
  toIntegrationView,
  updateIntegration,
} from '../services/integrations.js';

function integrationOrThrow(ctx: AppContext, userId: string, id: string): IntegrationRow {
  const row = ctx.db.get<IntegrationRow>(
    'SELECT * FROM integrations WHERE id = ? AND user_id = ?',
    id,
    userId,
  );
  if (!row) throw notFound('Integration not found');
  return row;
}

export function registerIntegrationRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/integrations', async (request) => {
    return ctx.db
      .all<IntegrationRow>(
        'SELECT * FROM integrations WHERE user_id = ? ORDER BY updated_at DESC',
        request.user!.id,
      )
      .map((row) => toIntegrationView(row, ctx));
  });

  app.get('/integrations/templates', async () => integrationTemplates());

  app.get('/integrations/cli/discover', async () => discoverCliTools());

  app.get('/integration-runs', async (request) => {
    const query = request.query as { limit?: string; integrationId?: string };
    const limit = Math.min(200, Math.max(1, Number(query.limit ?? 50) || 50));
    const rows = query.integrationId
      ? ctx.db.all<IntegrationRunRow>(
          'SELECT * FROM integration_runs WHERE user_id = ? AND integration_id = ? ORDER BY created_at DESC LIMIT ?',
          request.user!.id,
          query.integrationId,
          limit,
        )
      : ctx.db.all<IntegrationRunRow>(
          'SELECT * FROM integration_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
          request.user!.id,
          limit,
        );
    return rows.map(toIntegrationRunView);
  });

  app.post('/integrations', async (request, reply) => {
    const input = parseBody(integrationInputSchema, request.body);
    if (['http', 'mcp', 'gateway', 'agent'].includes(input.kind) && !input.baseUrl) {
      throw badRequest('This integration kind requires a base URL');
    }
    const row = createIntegration(ctx, request.user!.id, input as IntegrationInput);
    audit(ctx.db, request.user!.id, 'integration.create', 'integration', row.id, { kind: row.kind }, request.ip);
    return reply.code(201).send(toIntegrationView(row, ctx));
  });

  app.get('/integrations/:id', async (request) => {
    const { id } = request.params as { id: string };
    return toIntegrationView(integrationOrThrow(ctx, request.user!.id, id), ctx);
  });

  app.patch('/integrations/:id', async (request) => {
    const { id } = request.params as { id: string };
    const current = integrationOrThrow(ctx, request.user!.id, id);
    const input = parseBody(integrationInputSchema.partial(), request.body);
    const nextKind = input.kind ?? current.kind;
    const nextBaseUrl = input.baseUrl === undefined ? current.base_url : input.baseUrl;
    if (['http', 'mcp', 'gateway', 'agent'].includes(nextKind) && !nextBaseUrl) {
      throw badRequest('This integration kind requires a base URL');
    }
    const row = updateIntegration(ctx, current, input as Partial<IntegrationInput>);
    audit(ctx.db, request.user!.id, 'integration.update', 'integration', id, null, request.ip);
    return toIntegrationView(row, ctx);
  });

  app.delete('/integrations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    integrationOrThrow(ctx, request.user!.id, id);
    ctx.db.run('DELETE FROM integrations WHERE id = ? AND user_id = ?', id, request.user!.id);
    audit(ctx.db, request.user!.id, 'integration.delete', 'integration', id, null, request.ip);
    return reply.code(204).send();
  });

  app.post(
    '/integrations/:id/test',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const { id } = request.params as { id: string };
      const row = integrationOrThrow(ctx, request.user!.id, id);
      return testIntegration(ctx, request.user!.id, row);
    },
  );

  app.post(
    '/integrations/:id/execute',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = request.body as { operation?: unknown; args?: unknown };
      if (typeof body?.operation !== 'string' || !body.operation.trim()) {
        throw badRequest('operation is required');
      }
      if (body.args !== undefined && (typeof body.args !== 'object' || body.args === null || Array.isArray(body.args))) {
        throw badRequest('args must be an object');
      }
      const row = integrationOrThrow(ctx, request.user!.id, id);
      const result = await executeIntegration(
        ctx,
        request.user!.id,
        row,
        body.operation,
        (body.args as Record<string, unknown> | undefined) ?? {},
      );
      audit(ctx.db, request.user!.id, 'integration.execute', 'integration', id, {
        operation: body.operation,
        status: result.status,
      }, request.ip);
      return result;
    },
  );
}
