import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentSpec } from '@hacinghub/shared';
import { DEFAULT_TEAM_INSTRUCTIONS, settingsPatchSchema } from '@hacinghub/shared';
import type { AppConfig } from '../src/config.js';
import { createContext, type AppContext } from '../src/context.js';
import { Database } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import {
  agentSystemPrompt,
  createBudget,
  type AgentCallInput,
} from '../src/engine/agentExecutor.js';
import { now } from '../src/lib/util.js';
import {
  effectiveTeamInstructions,
  getSettingsView,
  getStoredSettings,
  saveSettings,
} from '../src/services/settings.js';

const USER_ID = 'user-agent-behavior-1';

let dataDir: string;
let db: Database;
let ctx: AppContext;

function baseConfig(): AppConfig {
  return {
    env: 'test',
    isProduction: false,
    host: '127.0.0.1',
    port: 0,
    dataDir,
    dbPath: path.join(dataDir, 'test.db'),
    webDist: path.join(dataDir, 'web-dist'),
    jwtSecret: randomBytes(48).toString('base64url'),
    encryptionKey: randomBytes(32),
    aiWorkerUrl: 'http://127.0.0.1:9',
    policyEngineUrl: null,
    policyToken: '',
    corsOrigins: ['http://client.example'],
    github: null,
    githubApp: null,
    githubAppSlug: 'hacinghub',
    huggingFace: null,
    terminal: {
      enabled: true,
      shell: '/bin/sh',
      timeoutMs: 120_000,
      maxOutputBytes: 50_000,
      isolation: 'workspace-subprocess',
    },
    logLevel: 'silent',
    maxBodyBytes: 2_000_000,
    runWorkers: false,
    firebaseProjectId: 'hacinghub',
    firebaseJwksUrl: null,
  };
}

function makeAgent(tools: string[]): AgentSpec {
  return {
    key: 'agent-1',
    name: 'Worker',
    role: 'worker',
    instructions: 'Be brief.',
    modelRecordId: 'model-mock-1',
    tools,
    permissionMode: 'user_defined',
    deniedTools: [],
    preApprovedTools: [],
    maxToolCalls: 2,
  };
}

function promptInput(agent: AgentSpec): AgentCallInput {
  return {
    ctx,
    userId: USER_ID,
    runId: null,
    source: 'agent_system',
    agent,
    objective: 'Test objective',
    task: 'Do the thing',
    context: '',
    budget: createBudget({ maxSteps: 5, maxTokens: 1000, timeoutMs: 60_000, maxToolCalls: 8, retries: 0 }),
    signal: new AbortController().signal,
    allowDelegation: false,
  };
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-agent-behavior-'));
  const config = baseConfig();
  db = new Database(config.dbPath);
  migrate(db);
  ctx = createContext(config, db);
  db.run(
    'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    USER_ID,
    'agent-behavior@example.test',
    'Agent Behavior',
    'x',
    'user',
    now(),
  );
});

afterAll(async () => {
  db?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('agent behavior settings defaults', () => {
  it('a fresh user gets empty team instructions and the thinking loop on', () => {
    const stored = getStoredSettings(db, USER_ID);
    expect(stored.teamInstructions).toBe('');
    expect(stored.terminalThinking).toEqual({ enabled: true, requireInvestigation: true });
    expect(effectiveTeamInstructions(stored)).toBe(DEFAULT_TEAM_INSTRUCTIONS);
    const view = getSettingsView(ctx, USER_ID);
    expect(view.teamInstructions).toBe('');
    expect(view.terminalThinking).toEqual({ enabled: true, requireInvestigation: true });
  });

  it('old settings rows without the new fields still load with defaults', () => {
    const legacyUser = 'user-agent-behavior-legacy';
    db.run(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      legacyUser,
      'legacy@example.test',
      'Legacy',
      'x',
      'user',
      now(),
    );
    // A row written by 0.5.0: only the old keys, no teamInstructions / terminalThinking.
    db.run(
      'INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?)',
      legacyUser,
      JSON.stringify({
        theme: 'dark',
        defaultModelRecordId: null,
        defaultProvidersSeeded: false,
        webSearch: { kind: 'none', url: '', apiKeyEncrypted: null },
        disabledTools: [],
        retentionDays: 90,
      }),
      now(),
    );
    const stored = getStoredSettings(db, legacyUser);
    expect(stored.theme).toBe('dark');
    expect(stored.teamInstructions).toBe('');
    expect(stored.terminalThinking).toEqual({ enabled: true, requireInvestigation: true });
    expect(effectiveTeamInstructions(stored)).toBe(DEFAULT_TEAM_INSTRUCTIONS);
  });

  it('the settings patch schema accepts old patches and the new fields', () => {
    expect(settingsPatchSchema.parse({})).toEqual({});
    expect(settingsPatchSchema.parse({ theme: 'dark' })).toEqual({ theme: 'dark' });
    expect(
      settingsPatchSchema.parse({
        teamInstructions: 'Custom rules',
        terminalThinking: { enabled: false },
      }),
    ).toEqual({
      teamInstructions: 'Custom rules',
      terminalThinking: { enabled: false },
    });
  });
});

describe('agent behavior settings round-trip', () => {
  it('persists custom team instructions and thinking-loop flags', () => {
    const view = saveSettings(ctx, USER_ID, {
      teamInstructions: 'Custom: never touch the tests.',
      terminalThinking: { enabled: false, requireInvestigation: false },
    });
    expect(view.teamInstructions).toBe('Custom: never touch the tests.');
    expect(view.terminalThinking).toEqual({ enabled: false, requireInvestigation: false });
    const stored = getStoredSettings(db, USER_ID);
    expect(stored.teamInstructions).toBe('Custom: never touch the tests.');
    expect(effectiveTeamInstructions(stored)).toBe('Custom: never touch the tests.');
  });

  it('a partial terminalThinking patch merges with the stored values', () => {
    const view = saveSettings(ctx, USER_ID, { terminalThinking: { enabled: true } });
    expect(view.terminalThinking).toEqual({ enabled: true, requireInvestigation: false });
    // Restore the defaults for the prompt tests below.
    saveSettings(ctx, USER_ID, {
      teamInstructions: '',
      terminalThinking: { enabled: true, requireInvestigation: true },
    });
  });
});

describe('agent system prompt carries the behavior settings', () => {
  it('contains the default team rules and the thinking loop with investigation required', () => {
    saveSettings(ctx, USER_ID, {
      teamInstructions: '',
      terminalThinking: { enabled: true, requireInvestigation: true },
    });
    const prompt = agentSystemPrompt(promptInput(makeAgent(['calculator', 'terminal_exec'])));
    expect(prompt).toContain('Teamwork rules');
    expect(prompt).toContain('Respect role boundaries');
    expect(prompt).toContain('do not take over a teammate');
    expect(prompt).toContain('Terminal thinking loop');
    expect(prompt).toContain('Think first');
    expect(prompt).toContain('Reflect: read the output');
    expect(prompt).toContain('do NOT write, modify, or propose code until you have gathered evidence');
    // The 0.5.0 tool-allowlist injection is untouched.
    expect(prompt).toContain('- terminal_exec: Run a shell command');
    expect(prompt).toContain('- calculator: Evaluate arithmetic expressions');
  });

  it('uses custom team instructions instead of the defaults', () => {
    saveSettings(ctx, USER_ID, { teamInstructions: 'Custom: the reviewer always has the last word.' });
    const prompt = agentSystemPrompt(promptInput(makeAgent(['terminal_exec'])));
    expect(prompt).toContain('Custom: the reviewer always has the last word.');
    expect(prompt).not.toContain('Respect role boundaries');
    saveSettings(ctx, USER_ID, { teamInstructions: '' });
  });

  it('omits the thinking loop when disabled, but keeps the team rules', () => {
    saveSettings(ctx, USER_ID, { terminalThinking: { enabled: false } });
    const prompt = agentSystemPrompt(promptInput(makeAgent(['terminal_exec'])));
    expect(prompt).toContain('Teamwork rules');
    expect(prompt).not.toContain('Terminal thinking loop');
    expect(prompt).not.toContain('Investigate before coding');
    saveSettings(ctx, USER_ID, { terminalThinking: { enabled: true, requireInvestigation: true } });
  });

  it('softens the investigation rule when requireInvestigation is off', () => {
    saveSettings(ctx, USER_ID, { terminalThinking: { enabled: true, requireInvestigation: false } });
    const prompt = agentSystemPrompt(promptInput(makeAgent(['terminal_exec'])));
    expect(prompt).toContain('Terminal thinking loop');
    expect(prompt).toContain('Prefer to investigate first');
    expect(prompt).not.toContain('do NOT write, modify, or propose code');
    saveSettings(ctx, USER_ID, { terminalThinking: { enabled: true, requireInvestigation: true } });
  });

  it('omits the thinking loop for agents without terminal_exec', () => {
    saveSettings(ctx, USER_ID, { terminalThinking: { enabled: true, requireInvestigation: true } });
    const prompt = agentSystemPrompt(promptInput(makeAgent(['calculator'])));
    expect(prompt).toContain('Teamwork rules');
    expect(prompt).not.toContain('Terminal thinking loop');
  });
});
