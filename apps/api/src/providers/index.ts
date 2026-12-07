import { parseJson } from '../db/database.js';
import type { ProviderRow } from '../db/rows.js';
import type { CredentialVault } from '../security/crypto.js';
import { AnthropicAdapter } from './anthropic.js';
import { ExternalAdapter } from './external.js';
import { GeminiAdapter } from './gemini.js';
import { MockAdapter } from './mock.js';
import { OpenAiAdapter } from './openai.js';
import type { AdapterContext, ProviderAdapter } from './types.js';

export const DEFAULT_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  mock: 'mock://local',
  external: '',
};

const ADAPTERS: Record<string, () => ProviderAdapter> = {
  openai: () => new OpenAiAdapter(),
  anthropic: () => new AnthropicAdapter(),
  gemini: () => new GeminiAdapter(),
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
      apiKey = null;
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
