import type { FastifyInstance } from 'fastify';
import {
  capabilitySchema,
  modelInputSchema,
  providerInputSchema,
  type Capability,
} from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { ModelRow, ProviderRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, notFound } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import { adapterFor, adapterContextFor, DEFAULT_BASE_URLS } from '../providers/index.js';
import {
  MODEL_SELECT,
  ensureDefaultProviders,
  toModelView,
  toProviderView,
} from '../services/models.js';

function providerOrThrow(ctx: AppContext, userId: string, id: string): ProviderRow {
  const row = ctx.db.get<ProviderRow>('SELECT * FROM providers WHERE id = ? AND user_id = ?', id, userId);
  if (!row) throw notFound('Provider not found');
  return row;
}

export function registerProviderRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/providers', async (request) => {
    // First-run setup for accounts created before default seeding existed:
    // a fresh list always contains the no-key Demo + Ollama providers.
    // Idempotent — a user who deleted a seeded provider does not get it back.
    ensureDefaultProviders(ctx.db, request.user!.id);
    const rows = ctx.db.all<ProviderRow>(
      'SELECT * FROM providers WHERE user_id = ? ORDER BY created_at DESC',
      request.user!.id,
    );
    return rows.map((row) => {
      const count =
        ctx.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM models WHERE provider_id = ?', row.id)
          ?.count ?? 0;
      return toProviderView(row, count, ctx.vault);
    });
  });

  app.post('/providers', async (request, reply) => {
    const input = parseBody(providerInputSchema, request.body);
    const baseUrl =
      input.baseUrl?.replace(/\/$/, '') ?? DEFAULT_BASE_URLS[input.kind] ?? '';
    if ((input.kind === 'external' || input.kind === 'compatible') && !baseUrl) {
      throw badRequest('This provider kind requires a baseUrl');
    }
    const authMethod =
      input.authMethod ??
      (input.kind === 'mock' || input.kind === 'ollama'
        ? 'none'
        : input.apiKey
          ? 'api_key'
          : 'none');
    if (authMethod === 'oauth') {
      throw badRequest('Use the provider account connection flow for OAuth');
    }
    if (authMethod === 'api_key' && !input.apiKey) {
      throw badRequest('This connection method requires an API key');
    }
    const id = newId('prv');
    const createdAt = now();
    ctx.db.run(
      `INSERT INTO providers
        (id, user_id, name, kind, base_url, credential, organization, headers, config, enabled,
         auth_method, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      request.user!.id,
      input.name,
      input.kind,
      baseUrl || null,
      input.apiKey ? ctx.vault.encrypt(input.apiKey) : null,
      input.organization ?? null,
      JSON.stringify(input.headers ?? {}),
      JSON.stringify(input.config ?? {}),
      input.enabled === false ? 0 : 1,
      authMethod,
      createdAt,
      createdAt,
    );
    audit(ctx.db, request.user!.id, 'provider.create', 'provider', id, { kind: input.kind }, request.ip);
    const row = providerOrThrow(ctx, request.user!.id, id);
    return reply.code(201).send(toProviderView(row, 0, ctx.vault));
  });

  app.get('/providers/:id', async (request) => {
    const { id } = request.params as { id: string };
    const row = providerOrThrow(ctx, request.user!.id, id);
    const models = ctx.db.all<ModelRow>(
      `${MODEL_SELECT} WHERE m.provider_id = ? AND m.user_id = ? ORDER BY m.display_name`,
      id,
      request.user!.id,
    );
    return {
      ...toProviderView(row, models.length, ctx.vault),
      models: models.map(toModelView),
    };
  });

  app.patch('/providers/:id', async (request) => {
    const { id } = request.params as { id: string };
    const current = providerOrThrow(ctx, request.user!.id, id);
    const input = parseBody(providerInputSchema.partial(), request.body);
    // Same rule as POST: external/compatible kinds are meaningless without
    // a base URL. Resolve the post-patch values first, so changing the kind
    // (or clearing the URL) on a provider without one is rejected too.
    const nextKind = input.kind ?? current.kind;
    const nextBaseUrl =
      input.baseUrl === undefined
        ? current.base_url
        : input.baseUrl.replace(/\/$/, '');
    if ((nextKind === 'external' || nextKind === 'compatible') && !nextBaseUrl) {
      throw badRequest('This provider kind requires a baseUrl');
    }
    const credential =
      input.apiKey === undefined
        ? current.credential
        : input.apiKey === ''
          ? null
          : ctx.vault.encrypt(input.apiKey);
    let nextAuthMethod =
      input.authMethod === 'oauth'
        ? current.auth_method
        : input.authMethod ?? current.auth_method;
    if (input.authMethod === undefined) {
      if (input.apiKey === '') nextAuthMethod = 'none';
      else if (input.apiKey) nextAuthMethod = 'api_key';
    }
    ctx.db.run(
      `UPDATE providers SET name = ?, kind = ?, base_url = ?, credential = ?, organization = ?,
         headers = ?, config = ?, enabled = ?, auth_method = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      input.name ?? current.name,
      input.kind ?? current.kind,
      input.baseUrl === undefined ? current.base_url : input.baseUrl.replace(/\/$/, ''),
      credential,
      input.organization === undefined ? current.organization : input.organization,
      input.headers === undefined ? current.headers : JSON.stringify(input.headers),
      input.config === undefined ? current.config : JSON.stringify(input.config),
      input.enabled === undefined ? current.enabled : input.enabled ? 1 : 0,
      nextAuthMethod,
      now(),
      id,
      request.user!.id,
    );
    audit(ctx.db, request.user!.id, 'provider.update', 'provider', id, null, request.ip);
    const row = providerOrThrow(ctx, request.user!.id, id);
    const count =
      ctx.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM models WHERE provider_id = ?', id)?.count ?? 0;
    return toProviderView(row, count, ctx.vault);
  });

  app.delete('/providers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    providerOrThrow(ctx, request.user!.id, id);
    ctx.db.run('DELETE FROM providers WHERE id = ? AND user_id = ?', id, request.user!.id);
    audit(ctx.db, request.user!.id, 'provider.delete', 'provider', id, null, request.ip);
    return reply.code(204).send();
  });

  app.post(
    '/providers/:id/test',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request) => {
    const { id } = request.params as { id: string };
    const row = providerOrThrow(ctx, request.user!.id, id);
    const adapter = adapterFor(row.kind);
    const started = Date.now();
    try {
      const result = await adapter.test(await adapterContextFor(ctx, row));
      return { ...result, checkedAt: now() };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        detail: error instanceof Error ? error.message : String(error),
        checkedAt: now(),
      };
    }
    },
  );

  app.post(
    '/providers/:id/discover-models',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
    const { id } = request.params as { id: string };
    const row = providerOrThrow(ctx, request.user!.id, id);
    const adapter = adapterFor(row.kind);
    if (!adapter.listModels) return { models: [] };
    const models = await adapter.listModels(await adapterContextFor(ctx, row));
    const existing = new Set(
      ctx.db
        .all<{ model_id: string }>('SELECT model_id FROM models WHERE provider_id = ? AND user_id = ?', id, request.user!.id)
        .map((m) => m.model_id),
    );
    return { models: models.map((m) => ({ ...m, alreadyRegistered: existing.has(m.modelId) })) };
    },
  );

  app.get('/models', async (request) => {
    // Keep the model list consistent when a client loads /models before
    // /providers: the seed runs here too, so new default models are present
    // on the first response instead of only after the next refresh.
    ensureDefaultProviders(ctx.db, request.user!.id);
    const query = request.query as { providerId?: string; capability?: string };
    const params: unknown[] = [request.user!.id];
    let sql = `${MODEL_SELECT} WHERE m.user_id = ?`;
    if (query.providerId) {
      sql += ' AND m.provider_id = ?';
      params.push(query.providerId);
    }
    sql += ' ORDER BY p.name, m.display_name';
    let rows = ctx.db.all<ModelRow>(sql, ...params);
    if (query.capability) {
      const capability = capabilitySchema.safeParse(query.capability);
      if (!capability.success) throw badRequest('Unknown capability');
      rows = rows.filter((row) =>
        (JSON.parse(row.capabilities) as Capability[]).includes(capability.data),
      );
    }
    return rows.map(toModelView);
  });

  app.post('/providers/:id/models', async (request, reply) => {
    const { id } = request.params as { id: string };
    providerOrThrow(ctx, request.user!.id, id);
    const input = parseBody(modelInputSchema.omit({ providerId: true }), request.body);
    const modelId = newId('mdl');
    try {
      ctx.db.run(
        `INSERT INTO models
          (id, user_id, provider_id, model_id, display_name, context_window, max_output_tokens,
           input_price_per_mtok, output_price_per_mtok, capabilities, enabled, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        modelId,
        request.user!.id,
        id,
        input.modelId,
        input.displayName,
        input.contextWindow,
        input.maxOutputTokens,
        input.inputPricePerMTok,
        input.outputPricePerMTok,
        JSON.stringify(input.capabilities),
        input.enabled ? 1 : 0,
        JSON.stringify(input.metadata ?? {}),
        now(),
      );
    } catch (error) {
      if (error instanceof Error && /UNIQUE/.test(error.message)) {
        throw badRequest('That model is already registered for this provider');
      }
      throw error;
    }
    audit(ctx.db, request.user!.id, 'model.create', 'model', modelId, { modelId: input.modelId }, request.ip);
    const row = ctx.db.get<ModelRow>(`${MODEL_SELECT} WHERE m.id = ?`, modelId);
    if (!row) throw new Error('Failed to load model');
    return reply.code(201).send(toModelView(row));
  });

  app.patch('/models/:id', async (request) => {
    const { id } = request.params as { id: string };
    const current = ctx.db.get<ModelRow>('SELECT * FROM models WHERE id = ? AND user_id = ?', id, request.user!.id);
    if (!current) throw notFound('Model not found');
    const input = parseBody(modelInputSchema.partial().omit({ providerId: true }), request.body);
    ctx.db.run(
      `UPDATE models SET model_id = ?, display_name = ?, context_window = ?, max_output_tokens = ?,
         input_price_per_mtok = ?, output_price_per_mtok = ?, capabilities = ?, enabled = ?, metadata = ?
       WHERE id = ? AND user_id = ?`,
      input.modelId ?? current.model_id,
      input.displayName ?? current.display_name,
      input.contextWindow ?? current.context_window,
      input.maxOutputTokens ?? current.max_output_tokens,
      input.inputPricePerMTok ?? current.input_price_per_mtok,
      input.outputPricePerMTok ?? current.output_price_per_mtok,
      input.capabilities ? JSON.stringify(input.capabilities) : current.capabilities,
      input.enabled === undefined ? current.enabled : input.enabled ? 1 : 0,
      input.metadata ? JSON.stringify(input.metadata) : current.metadata,
      id,
      request.user!.id,
    );
    audit(ctx.db, request.user!.id, 'model.update', 'model', id, null, request.ip);
    const row = ctx.db.get<ModelRow>(`${MODEL_SELECT} WHERE m.id = ?`, id);
    if (!row) throw notFound('Model not found');
    return toModelView(row);
  });

  app.delete('/models/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = ctx.db.run('DELETE FROM models WHERE id = ? AND user_id = ?', id, request.user!.id);
    if (result.changes === 0) throw notFound('Model not found');
    audit(ctx.db, request.user!.id, 'model.delete', 'model', id, null, request.ip);
    return reply.code(204).send();
  });
}
