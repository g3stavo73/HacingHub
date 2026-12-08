import type { SettingsView, TerminalThinkingSettings } from '@hacinghub/shared';
import { DEFAULT_TEAM_INSTRUCTIONS } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { Database } from '../db/database.js';
import { parseJson } from '../db/database.js';
import { now } from '../lib/util.js';

export { DEFAULT_TEAM_INSTRUCTIONS };

export interface StoredSettings {
  theme: 'dark' | 'light' | 'system';
  defaultModelRecordId: string | null;
  /** True once the default (demo + Ollama) providers have been seeded. */
  defaultProvidersSeeded: boolean;
  webSearch: {
    kind: 'none' | 'tavily' | 'searxng';
    url: string;
    apiKeyEncrypted: string | null;
  };
  disabledTools: string[];
  retentionDays: number;
  /** Team-working rules; empty means the built-in defaults apply. */
  teamInstructions: string;
  /** Terminal thinking loop (think → terminal → reflect) and investigate-first. */
  terminalThinking: TerminalThinkingSettings;
}

const DEFAULTS: StoredSettings = {
  theme: 'light',
  defaultModelRecordId: null,
  defaultProvidersSeeded: false,
  webSearch: { kind: 'none', url: '', apiKeyEncrypted: null },
  disabledTools: [],
  retentionDays: 90,
  teamInstructions: '',
  terminalThinking: { enabled: true, requireInvestigation: true },
};

/**
 * The team rules that actually reach the agent system prompt: the user's own
 * text when they wrote one, otherwise the built-in defaults.
 */
export function effectiveTeamInstructions(settings: StoredSettings): string {
  const custom = settings.teamInstructions.trim();
  return custom ? custom : DEFAULT_TEAM_INSTRUCTIONS;
}

export function getStoredSettings(db: Database, userId: string): StoredSettings {
  const row = db.get<{ data: string }>('SELECT data FROM settings WHERE user_id = ?', userId);
  if (!row) return { ...DEFAULTS, terminalThinking: { ...DEFAULTS.terminalThinking } };
  const parsed = parseJson<Partial<StoredSettings>>(row.data, {});
  const storedThinking = parsed.terminalThinking;
  return {
    ...DEFAULTS,
    ...parsed,
    webSearch: { ...DEFAULTS.webSearch, ...(parsed.webSearch ?? {}) },
    disabledTools: Array.isArray(parsed.disabledTools) ? parsed.disabledTools : [],
    teamInstructions: typeof parsed.teamInstructions === 'string' ? parsed.teamInstructions : '',
    terminalThinking: {
      enabled:
        typeof storedThinking?.enabled === 'boolean'
          ? storedThinking.enabled
          : DEFAULTS.terminalThinking.enabled,
      requireInvestigation:
        typeof storedThinking?.requireInvestigation === 'boolean'
          ? storedThinking.requireInvestigation
          : DEFAULTS.terminalThinking.requireInvestigation,
    },
  };
}

function saveStoredSettings(db: Database, userId: string, next: StoredSettings): void {
  db.run(
    `INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId,
    JSON.stringify(next),
    now(),
  );
}

/**
 * Set the user's default model only when they have none yet. Used by the
 * default-provider seeding so chat works out of the box; an explicit user
 * choice is never overwritten.
 */
export function setDefaultModelIfUnset(db: Database, userId: string, modelRecordId: string): void {
  const current = getStoredSettings(db, userId);
  if (current.defaultModelRecordId) return;
  saveStoredSettings(db, userId, { ...current, defaultModelRecordId: modelRecordId });
}

/** Record that the default providers have been seeded, so a later call never re-creates them. */
export function markDefaultProvidersSeeded(db: Database, userId: string): void {
  const current = getStoredSettings(db, userId);
  if (current.defaultProvidersSeeded) return;
  saveStoredSettings(db, userId, { ...current, defaultProvidersSeeded: true });
}

export function getSettingsView(ctx: AppContext, userId: string): SettingsView {  const settings = getStoredSettings(ctx.db, userId);
  return {
    theme: settings.theme,
    defaultModelRecordId: settings.defaultModelRecordId,
    webSearch: {
      kind: settings.webSearch.kind,
      url: settings.webSearch.url,
      hasKey: Boolean(settings.webSearch.apiKeyEncrypted),
    },
    retentionDays: settings.retentionDays,
    teamInstructions: settings.teamInstructions,
    terminalThinking: { ...settings.terminalThinking },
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
    teamInstructions?: string;
    terminalThinking?: { enabled?: boolean; requireInvestigation?: boolean };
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
    defaultProvidersSeeded: current.defaultProvidersSeeded,
    webSearch,
    disabledTools: current.disabledTools,
    retentionDays: patch.retentionDays ?? current.retentionDays,
    teamInstructions: patch.teamInstructions ?? current.teamInstructions,
    terminalThinking: {
      enabled: patch.terminalThinking?.enabled ?? current.terminalThinking.enabled,
      requireInvestigation:
        patch.terminalThinking?.requireInvestigation ?? current.terminalThinking.requireInvestigation,
    },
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
