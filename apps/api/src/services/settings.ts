import type { SettingsView } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { Database } from '../db/database.js';
import { parseJson } from '../db/database.js';
import { now } from '../lib/util.js';

export interface StoredSettings {
  theme: 'dark' | 'light' | 'system';
  defaultModelRecordId: string | null;
  webSearch: {
    kind: 'none' | 'tavily' | 'searxng';
    url: string;
    apiKeyEncrypted: string | null;
  };
  disabledTools: string[];
  retentionDays: number;
}

const DEFAULTS: StoredSettings = {
  theme: 'light',
  defaultModelRecordId: null,
  webSearch: { kind: 'none', url: '', apiKeyEncrypted: null },
  disabledTools: [],
  retentionDays: 90,
};

export function getStoredSettings(db: Database, userId: string): StoredSettings {
  const row = db.get<{ data: string }>('SELECT data FROM settings WHERE user_id = ?', userId);
  if (!row) return { ...DEFAULTS };
  const parsed = parseJson<Partial<StoredSettings>>(row.data, {});
  return {
    ...DEFAULTS,
    ...parsed,
    webSearch: { ...DEFAULTS.webSearch, ...(parsed.webSearch ?? {}) },
    disabledTools: Array.isArray(parsed.disabledTools) ? parsed.disabledTools : [],
  };
}

export function getSettingsView(ctx: AppContext, userId: string): SettingsView {
  const settings = getStoredSettings(ctx.db, userId);
  return {
    theme: settings.theme,
    defaultModelRecordId: settings.defaultModelRecordId,
    webSearch: {
      kind: settings.webSearch.kind,
      url: settings.webSearch.url,
      hasKey: Boolean(settings.webSearch.apiKeyEncrypted),
    },
    retentionDays: settings.retentionDays,
  };
}

export function saveSettings(
  ctx: AppContext,
  userId: string,
  patch: {
    theme?: 'dark' | 'light' | 'system';
    defaultModelRecordId?: string | null;
    webSearch?: { kind: 'none' | 'tavily' | 'searxng'; url?: string; apiKey?: string };
    retentionDays?: number;
  },
): SettingsView {
  const current = getStoredSettings(ctx.db, userId);
  const webSearch = { ...current.webSearch };
  if (patch.webSearch) {
    webSearch.kind = patch.webSearch.kind;
    if (patch.webSearch.url !== undefined) webSearch.url = patch.webSearch.url;
    if (patch.webSearch.apiKey) webSearch.apiKeyEncrypted = ctx.vault.encrypt(patch.webSearch.apiKey);
    if (patch.webSearch.kind === 'none') {
      webSearch.url = '';
      webSearch.apiKeyEncrypted = null;
    }
  }
  const next: StoredSettings = {
    theme: patch.theme ?? current.theme,
    defaultModelRecordId:
      patch.defaultModelRecordId === undefined ? current.defaultModelRecordId : patch.defaultModelRecordId,
    webSearch,
    disabledTools: current.disabledTools,
    retentionDays: patch.retentionDays ?? current.retentionDays,
  };
  ctx.db.run(
    `INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId,
    JSON.stringify(next),
    now(),
  );
  return getSettingsView(ctx, userId);
}

export function setToolEnabled(
  ctx: AppContext,
  userId: string,
  slug: string,
  enabled: boolean,
): SettingsView {
  const current = getStoredSettings(ctx.db, userId);
  const disabled = new Set(current.disabledTools);
  if (enabled) disabled.delete(slug);
  else disabled.add(slug);
  const next = { ...current, disabledTools: [...disabled] };
  ctx.db.run(
    `INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId,
    JSON.stringify(next),
    now(),
  );
  return getSettingsView(ctx, userId);
}

export function webSearchConfig(
  ctx: AppContext,
  userId: string,
): { kind: 'none' | 'tavily' | 'searxng'; url: string; apiKey: string | null } {
  const settings = getStoredSettings(ctx.db, userId);
  let apiKey: string | null = null;
  if (settings.webSearch.apiKeyEncrypted) {
    try {
      apiKey = ctx.vault.decrypt(settings.webSearch.apiKeyEncrypted);
    } catch {
      apiKey = null;
    }
  }
  return { kind: settings.webSearch.kind, url: settings.webSearch.url, apiKey };
}
