import { parseJson } from '../db/database.js';
import type { ProviderRow } from '../db/rows.js';
import type { CredentialVault } from '../security/crypto.js';
import { now } from '../lib/util.js';
import type { AppContext } from '../context.js';
import { AnthropicAdapter } from './anthropic.js';
import { ExternalAdapter } from './external.js';
import { GeminiAdapter } from './gemini.js';
import { MockAdapter } from './mock.js';
import { OpenAiAdapter } from './openai.js';
import { ProviderError, type AdapterContext, type ProviderAdapter } from './types.js';

export const DEFAULT_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  huggingface: 'https://router.huggingface.co/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  deepseek: 'https://api.deepseek.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  xai: 'https://api.x.ai/v1',
  together: 'https://api.together.xyz/v1',
  fireworks: 'https://api.fireworks.ai/inference/v1',
  perplexity: 'https://api.perplexity.ai',
  qwen: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  moonshot: 'https://api.moonshot.ai/v1',
  cerebras: 'https://api.cerebras.ai/v1',
  cohere: 'https://api.cohere.ai/compatibility/v1',
  ollama: 'http://127.0.0.1:11434/v1',
  compatible: '',
  mock: 'mock://local',
  external: '',
};

const ADAPTERS: Record<string, () => ProviderAdapter> = {
  openai: () => new OpenAiAdapter(),
  anthropic: () => new AnthropicAdapter(),
  gemini: () => new GeminiAdapter(),
  huggingface: () => new OpenAiAdapter(),
  groq: () => new OpenAiAdapter(),
  mistral: () => new OpenAiAdapter(),
  deepseek: () => new OpenAiAdapter(),
  openrouter: () => new OpenAiAdapter(),
  xai: () => new OpenAiAdapter(),
  together: () => new OpenAiAdapter(),
  fireworks: () => new OpenAiAdapter(),
  perplexity: () => new OpenAiAdapter(),
  qwen: () => new OpenAiAdapter(),
  moonshot: () => new OpenAiAdapter(),
  cerebras: () => new OpenAiAdapter(),
  cohere: () => new OpenAiAdapter(),
  ollama: () => new OpenAiAdapter(),
  compatible: () => new OpenAiAdapter(),
  mock: () => new MockAdapter(),
  external: () => new ExternalAdapter(),
};

export function adapterFor(kind: string): ProviderAdapter {
  const factory = ADAPTERS[kind];
  if (!factory) throw new Error(`Unsupported provider kind: ${kind}`);
  return factory();
}

export function adapterContext(row: ProviderRow, vault: CredentialVault): AdapterContext {
  let apiKey: string | null = null;
  if (row.credential) {
    try {
      apiKey = vault.decrypt(row.credential);
    } catch {
      // Never silently continue without a credential: an unauthenticated
      // request would surface as a confusing provider 401. Fail loudly so
      // the user is told the stored credential is unreadable instead.
      throw new ProviderError(
        'credential_unreadable',
        `The stored credential for provider "${row.name}" is unreadable. ` +
          'Remove the credential and add it again from Providers.',
        null,
        false,
      );
    }
  }
  const baseUrl = (row.base_url || DEFAULT_BASE_URLS[row.kind] || '').replace(/\/$/, '');
  return {
    baseUrl,
    apiKey,
    organization: row.organization,
    headers: parseJson<Record<string, string>>(row.headers, {}),
    config: parseJson<Record<string, unknown>>(row.config, {}),
    providerName: row.name,
    providerKind: row.kind,
  };
}

/**
 * Resolve an adapter context, refreshing an expiring Hugging Face OAuth token
 * before use. API-key providers keep the synchronous path.
 */
export async function adapterContextFor(ctx: AppContext, row: ProviderRow): Promise<AdapterContext> {
  let current = row;
  const expiresAt = row.credential_expires_at ? Date.parse(row.credential_expires_at) : null;
  const expiring = expiresAt !== null && expiresAt - Date.now() < 120_000;
  if (row.auth_method === 'oauth' && expiring && row.credential_refresh && row.kind === 'huggingface') {
    if (!ctx.huggingFace) {
      throw new ProviderError(
        'auth_failed',
        'Hugging Face sign-in expired and HACINGHUB_HF_CLIENT_ID is not configured',
        null,
        false,
      );
    }
    let refreshToken: string;
    try {
      refreshToken = ctx.vault.decrypt(row.credential_refresh);
    } catch {
      throw new ProviderError('auth_failed', 'Stored Hugging Face refresh token is unreadable', null, false);
    }
    let tokens;
    try {
      tokens = await ctx.huggingFace.refresh(refreshToken);
    } catch (error) {
      throw new ProviderError(
        'auth_failed',
        `Hugging Face token refresh failed: ${error instanceof Error ? error.message : String(error)}`,
        null,
        false,
      );
    }
    ctx.db.run(
      `UPDATE providers SET credential = ?, credential_refresh = ?, credential_expires_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      ctx.vault.encrypt(tokens.accessToken),
      tokens.refreshToken ? ctx.vault.encrypt(tokens.refreshToken) : row.credential_refresh,
      tokens.expiresAt,
      now(),
      row.id,
      row.user_id,
    );
    current = {
      ...row,
      credential: ctx.vault.encrypt(tokens.accessToken),
      credential_refresh: tokens.refreshToken
        ? ctx.vault.encrypt(tokens.refreshToken)
        : row.credential_refresh,
      credential_expires_at: tokens.expiresAt,
    };
  } else if (row.auth_method === 'oauth' && expiring && !row.credential_refresh) {
    throw new ProviderError(
      'auth_failed',
      'The Hugging Face account connection expired. Reconnect it from Providers.',
      null,
      false,
    );
  }
  return adapterContext(current, ctx.vault);
}
