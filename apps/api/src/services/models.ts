import type { Capability, ModelView, ProviderView, Usage } from '@hacinghub/shared';
import { computeCost } from '@hacinghub/shared';
import type { Database, Row } from '../db/database.js';
import { parseJson } from '../db/database.js';
import type { ModelRow, ProviderRow } from '../db/rows.js';
import { notFound } from '../http/errors.js';
import { maskCredential, type CredentialVault } from '../security/crypto.js';

export const MODEL_SELECT = `
  SELECT m.*, p.name AS provider_name, p.kind AS provider_kind
  FROM models m JOIN providers p ON p.id = m.provider_id
`;

export function toModelView(row: ModelRow): ModelView {
  return {
    id: row.id,
    providerId: row.provider_id,
    providerName: row.provider_name ?? '',
    providerKind: (row.provider_kind ?? 'openai') as ModelView['providerKind'],
    modelId: row.model_id,
    displayName: row.display_name,
    contextWindow: row.context_window,
    maxOutputTokens: row.max_output_tokens,
    inputPricePerMTok: row.input_price_per_mtok,
    outputPricePerMTok: row.output_price_per_mtok,
    capabilities: parseJson<Capability[]>(row.capabilities, []),
    enabled: Boolean(row.enabled),
    metadata: parseJson<Record<string, unknown>>(row.metadata, {}),
    createdAt: row.created_at,
  };
}

export function toProviderView(
  row: ProviderRow,
  modelCount: number,
  vault: CredentialVault,
): ProviderView {
  let hint: string | null = null;
  if (row.credential) {
    try {
      hint = maskCredential(vault.decrypt(row.credential));
    } catch {
      hint = 'unreadable';
    }
  }
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ProviderView['kind'],
    baseUrl: row.base_url,
    organization: row.organization,
    headers: parseJson<Record<string, string>>(row.headers, {}),
    config: parseJson<Record<string, unknown>>(row.config, {}),
    enabled: Boolean(row.enabled),
    authMethod: (row.auth_method as ProviderView['authMethod']) ?? 'api_key',
    accountLabel: row.account_label,
    credentialExpiresAt: row.credential_expires_at,
    hasCredential: Boolean(row.credential),
    credentialHint: hint,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    modelCount,
  };
}

export function getModelForUser(
  db: Database,
  userId: string,
  modelRecordId: string,
): { model: ModelRow; provider: ProviderRow } {
  const model = db.get<ModelRow>(
    `${MODEL_SELECT} WHERE m.id = ? AND m.user_id = ?`,
    modelRecordId,
    userId,
  );
  if (!model) throw notFound('Model not found');
  const provider = db.get<ProviderRow>(
    'SELECT * FROM providers WHERE id = ? AND user_id = ?',
    model.provider_id,
    userId,
  );
  if (!provider) throw notFound('Provider not found');
  if (!provider.enabled) throw notFound('Provider is disabled');
  if (!model.enabled) throw notFound('Model is disabled');
  return { model, provider };
}

export function listModelsForUser(db: Database, userId: string): ModelRow[] {
  return db.all<ModelRow>(
    `${MODEL_SELECT} WHERE m.user_id = ? AND m.enabled = 1 AND p.enabled = 1 ORDER BY p.name, m.display_name`,
    userId,
  );
}

export function costForModel(usage: Usage | null, model: ModelRow): number | null {
  if (!usage) return null;
  if (model.input_price_per_mtok === 0 && model.output_price_per_mtok === 0) return null;
  return computeCost(usage, model.input_price_per_mtok, model.output_price_per_mtok);
}

export function providerModelCount(db: Database, providerId: string): number {
  const row = db.get<{ count: number }>(
    'SELECT COUNT(*) AS count FROM models WHERE provider_id = ?',
    providerId,
  );
  return row?.count ?? 0;
}

export function countRows(db: Database, sql: string, ...params: unknown[]): number {
  const row = db.get<Row>(sql, ...params);
  return Number(row?.count ?? 0);
}
