import type { Capability, ModelView, ProviderView, Usage } from '@hacinghub/shared';
import { computeCost } from '@hacinghub/shared';
import type { Database, Row } from '../db/database.js';
import { parseJson } from '../db/database.js';
import type { ModelRow, ProviderRow } from '../db/rows.js';
import { notFound } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { DEFAULT_BASE_URLS } from '../providers/index.js';
import { DEMO_CATALOG } from '../providers/mock.js';
import { maskCredential, type CredentialVault } from '../security/crypto.js';
import {
  getStoredSettings,
  markDefaultProvidersSeeded,
  setDefaultModelIfUnset,
} from './settings.js';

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

/* ------------------------------------------------------------------ */
/* Default providers (no key needed)                                   */
/* ------------------------------------------------------------------ */

/**
 * The two providers every account starts with, so chat works with zero
 * setup and no API key. Both are honest about what they are:
 *
 * - "HacingHub Demo" (mock): deterministic canned responses, NOT a real
 *   model. Its two models come from the mock adapter's DEMO_CATALOG.
 * - "Local Ollama" (ollama): suggested model rows only. They work only if
 *   Ollama is running on the same computer as the HacingHub API server
 *   with those models pulled (`ollama pull <model>`); a hosted API cannot
 *   reach Ollama on the user's own machine. No model weights are bundled.
 */
export const DEFAULT_DEMO_PROVIDER_NAME = 'HacingHub Demo';
export const DEFAULT_OLLAMA_PROVIDER_NAME = 'Local Ollama';

/**
 * Suggested Ollama models. `contextWindow` values are the models' real
 * published context sizes (llama3.2: 128k, qwen2.5-coder: 32k); prices are
 * zero because local inference has no per-token vendor charge. The default
 * list is intentionally small-model only (Qwen, DeepSeek, Llama, Gemma,
 * TinyLlama); large models are not seeded or downloaded automatically.
 */
export const OLLAMA_SUGGESTED_MODELS: Array<{
  modelId: string;
  displayName: string;
  contextWindow: number;
  purpose: 'general' | 'coding';
}> = [
  { modelId: 'llama3.2:3b', displayName: 'Llama 3.2 3B (Ollama)', contextWindow: 131072, purpose: 'general' },
  { modelId: 'qwen2.5-coder:1.5b', displayName: 'Qwen2.5 Coder 1.5B (Ollama)', contextWindow: 32768, purpose: 'coding' },
  // Smaller defaults for laptops and low-memory machines. They are still
  // suggestions only: the model must be pulled into the local Ollama.
  { modelId: 'llama3.2:1b', displayName: 'Llama 3.2 1B (Ollama)', contextWindow: 131072, purpose: 'general' },
  { modelId: 'qwen2.5:1.5b', displayName: 'Qwen2.5 1.5B (Ollama)', contextWindow: 32768, purpose: 'general' },
  { modelId: 'qwen2.5-coder:0.5b', displayName: 'Qwen2.5 Coder 0.5B (Ollama)', contextWindow: 32768, purpose: 'coding' },
  { modelId: 'deepseek-r1:1.5b', displayName: 'DeepSeek R1 1.5B (Ollama)', contextWindow: 65536, purpose: 'general' },
  { modelId: 'deepseek-coder:1.3b', displayName: 'DeepSeek Coder 1.3B (Ollama)', contextWindow: 16384, purpose: 'coding' },
  { modelId: 'gemma2:2b', displayName: 'Gemma 2 2B (Ollama)', contextWindow: 8192, purpose: 'general' },
  { modelId: 'tinyllama:1.1b', displayName: 'TinyLlama 1.1B (Ollama)', contextWindow: 2048, purpose: 'general' },
];

export interface DefaultProvidersSeed {
  demoProviderId: string;
  ollamaProviderId: string;
  demoGeneralModelId: string;
  demoCoderModelId: string;
  ollamaGeneralModelId: string;
  ollamaCoderModelId: string;
}

function ensureSeededProvider(
  db: Database,
  userId: string,
  name: string,
  kind: string,
  baseUrl: string,
): string {
  const existing = db.get<{ id: string }>(
    'SELECT id FROM providers WHERE user_id = ? AND kind = ? AND name = ?',
    userId,
    kind,
    name,
  );
  if (existing) return existing.id;
  const id = newId('prv');
  const createdAt = now();
  db.run(
    `INSERT INTO providers
        (id, user_id, name, kind, base_url, credential, organization, headers, config, enabled,
         auth_method, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, NULL, '{}', '{}', 1, 'none', ?, ?)`,
    id,
    userId,
    name,
    kind,
    baseUrl || null,
    createdAt,
    createdAt,
  );
  return id;
}

function ensureSeededModel(
  db: Database,
  userId: string,
  providerId: string,
  model: {
    modelId: string;
    displayName: string;
    contextWindow?: number;
    capabilities?: Capability[];
    metadata?: Record<string, unknown>;
  },
): string {
  const existing = db.get<{ id: string }>(
    'SELECT id FROM models WHERE user_id = ? AND provider_id = ? AND model_id = ?',
    userId,
    providerId,
    model.modelId,
  );
  if (existing) return existing.id;
  const id = newId('mdl');
  db.run(
    `INSERT INTO models
        (id, user_id, provider_id, model_id, display_name, context_window, max_output_tokens,
         input_price_per_mtok, output_price_per_mtok, capabilities, enabled, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 1, ?, ?)`,
    id,
    userId,
    providerId,
    model.modelId,
    model.displayName,
    model.contextWindow ?? 0,
    JSON.stringify(model.capabilities ?? ['streaming']),
    JSON.stringify(model.metadata ?? {}),
    now(),
  );
  return id;
}

/**
 * Create the default no-key providers (Demo + Local Ollama) and their four
 * models for a user, and point the user's default model at the demo-general
 * model when they have no default yet. Idempotent: repeat calls find the
 * existing rows by (user, kind, name) / (user, provider, model_id) and
 * never duplicate them, and the `defaultProvidersSeeded` settings flag
 * means a user who deletes a seeded provider does not get it resurrected.
 * Every user-owned row is filtered by user_id.
 */
export function ensureDefaultProviders(db: Database, userId: string): DefaultProvidersSeed {
  return db.transaction(() => {
    const settings = getStoredSettings(db, userId);
    const demoProviderId = ensureSeededProvider(
      db,
      userId,
      DEFAULT_DEMO_PROVIDER_NAME,
      'mock',
      DEFAULT_BASE_URLS.mock ?? 'mock://local',
    );
    const ollamaProviderId = ensureSeededProvider(
      db,
      userId,
      DEFAULT_OLLAMA_PROVIDER_NAME,
      'ollama',
      DEFAULT_BASE_URLS.ollama ?? 'http://127.0.0.1:11434/v1',
    );
    const demoGeneralModelId = ensureSeededModel(db, userId, demoProviderId, {
      modelId: DEMO_CATALOG[0]!.modelId,
      displayName: DEMO_CATALOG[0]!.displayName,
      capabilities: DEMO_CATALOG[0]!.capabilities,
      metadata: DEMO_CATALOG[0]!.metadata,
    });
    const demoCoderModelId = ensureSeededModel(db, userId, demoProviderId, {
      modelId: DEMO_CATALOG[1]!.modelId,
      displayName: DEMO_CATALOG[1]!.displayName,
      capabilities: DEMO_CATALOG[1]!.capabilities,
      metadata: DEMO_CATALOG[1]!.metadata,
    });
    const [ollamaGeneral, ollamaCoder] = OLLAMA_SUGGESTED_MODELS;
    const ollamaGeneralModelId = ensureSeededModel(db, userId, ollamaProviderId, {
      modelId: ollamaGeneral!.modelId,
      displayName: ollamaGeneral!.displayName,
      contextWindow: ollamaGeneral!.contextWindow,
      metadata: {
        suggested: true,
        purpose: ollamaGeneral!.purpose,
        pullCommand: `ollama pull ${ollamaGeneral!.modelId}`,
      },
    });
    const ollamaCoderModelId = ensureSeededModel(db, userId, ollamaProviderId, {
      modelId: ollamaCoder!.modelId,
      displayName: ollamaCoder!.displayName,
      contextWindow: ollamaCoder!.contextWindow,
      metadata: {
        suggested: true,
        purpose: ollamaCoder!.purpose,
        pullCommand: `ollama pull ${ollamaCoder!.modelId}`,
      },
    });
    for (const model of OLLAMA_SUGGESTED_MODELS.slice(2)) {
      ensureSeededModel(db, userId, ollamaProviderId, {
        modelId: model.modelId,
        displayName: model.displayName,
        contextWindow: model.contextWindow,
        metadata: {
          suggested: true,
          purpose: model.purpose,
          pullCommand: `ollama pull ${model.modelId}`,
        },
      });
    }
    if (!settings.defaultProvidersSeeded) {
      setDefaultModelIfUnset(db, userId, demoGeneralModelId);
      markDefaultProvidersSeeded(db, userId);
    }
    return {
      demoProviderId,
      ollamaProviderId,
      demoGeneralModelId,
      demoCoderModelId,
      ollamaGeneralModelId,
      ollamaCoderModelId,
    };
  });
}
