import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentSpec } from '@hacinghub/shared';
import type { AppConfig } from '../src/config.js';
import { createContext, type AppContext } from '../src/context.js';
import { Database } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import {
  agentSystemPrompt,
  createBudget,
  runAgent,
  type AgentCallInput,
} from '../src/engine/agentExecutor.js';
import { newId, now, sha256 } from '../src/lib/util.js';
import {
  createSession,
  executeTerminalCommand,
  listSessions,
  runCommand,
} from '../src/services/terminal.js';
import {
  decideApproval,
  directToolAgent,
  executeTool,
  stableStringify,
} from '../src/tools/runtime.js';
import type { ProviderAdapter } from '../src/providers/types.js';

// The mock provider never emits tool calls, so runAgent's budget accounting
// is exercised through a stub adapter: first model reply asks for a
// calculator call, the second finishes the run.
vi.mock('../src/providers/index.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/providers/index.js')>();
  let chatCalls = 0;
  const fakeAdapter = {
    kind: 'mock',
    async chat() {
      chatCalls += 1;
      if (chatCalls === 1) {
        return {
          content: '```json\n{"toolCalls":[{"tool":"calculator","args":{"expression":"2+2"}}]}\n```',
          usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
          usageEstimated: true,
          finishReason: 'stop',
        };
      }
      return {
        content: 'Done: 4',
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        usageEstimated: true,
        finishReason: 'stop',
      };
    },
    async *chatStream() {
      yield { type: 'text', text: 'Done: 4' };
    },
    async test() {
      return { ok: true };
    },
  } as unknown as ProviderAdapter;
  return {
    ...original,
    adapterFor: (kind: string) => (kind === 'mock' ? fakeAdapter : original.adapterFor(kind)),
  };
});

const USER_ID = 'user-terminal-tools-1';
const PROVIDER_ID = 'provider-mock-1';
const MODEL_ID = 'model-mock-1';

let dataDir: string;
let db: Database;
let ctx: AppContext;
let disabledCtx: AppContext;
let smallCapCtx: AppContext;

function baseConfig(overrides: Partial<AppConfig['terminal']> = {}): AppConfig {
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
      ...overrides,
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
    modelRecordId: MODEL_ID,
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

function insertApproval(input: {
  status: 'pending' | 'approved' | 'denied';
  tool: string;
  args: Record<string, unknown>;
  decidedAt?: string | null;
}): string {
  const id = newId('apr');
  db.run(
    `INSERT INTO approvals
      (id, user_id, run_id, agent_key, tool, args_hash, args_preview, args, status, created_at, decided_at)
     VALUES (?, ?, NULL, 'tool_test', ?, ?, ?, ?, ?, ?, ?)`,
    id,
    USER_ID,
    input.tool,
    sha256(stableStringify(input.args)),
    JSON.stringify(input.args).slice(0, 1000),
    JSON.stringify(input.args),
    input.status,
    now(),
    input.decidedAt ?? null,
  );
  return id;
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-terminal-tools-'));
  const config = baseConfig();
  db = new Database(config.dbPath);
  migrate(db);
  ctx = createContext(config, db);
  disabledCtx = createContext(baseConfig({ enabled: false }), db);
  smallCapCtx = createContext(baseConfig({ maxOutputBytes: 100 }), db);
  db.run(
    'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    USER_ID,
    'terminal-tools@example.test',
    'Terminal Tools',
    'x',
    'user',
    now(),
  );
  db.run(
    `INSERT INTO providers (id, user_id, name, kind, base_url, credential, organization, headers, config, enabled, created_at, updated_at)
     VALUES (?, ?, ?, 'mock', NULL, NULL, NULL, '{}', '{}', 1, ?, ?)`,
    PROVIDER_ID,
    USER_ID,
    'Test mock',
    now(),
    now(),
  );
  db.run(
    `INSERT INTO models (id, user_id, provider_id, model_id, display_name, context_window, max_output_tokens,
       input_price_per_mtok, output_price_per_mtok, capabilities, enabled, metadata, created_at)
     VALUES (?, ?, ?, 'mock-deep', 'Mock Deep', 0, 0, 0, 0, '[]', 1, '{}', ?)`,
    MODEL_ID,
    USER_ID,
    PROVIDER_ID,
    now(),
  );
});

afterAll(async () => {
  db?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('agent system prompt lists the agent tools', () => {
  it('includes the allowed tools with slug, description and input schema', () => {
    const prompt = agentSystemPrompt(promptInput(makeAgent(['calculator', 'terminal_exec'])));
    expect(prompt).toContain('- terminal_exec: Run a shell command');
    expect(prompt).toContain('command (string, required: Shell command to run)');
    expect(prompt).toContain('- calculator: Evaluate arithmetic expressions');
    expect(prompt).toContain('expression (string, required: e.g. (12*3 + sqrt(81)) / 5)');
    // The example tool block uses an allowed tool.
    expect(prompt).toContain('"tool":"calculator"');
  });

  it('does not advertise tools outside the allowlist', () => {
    const prompt = agentSystemPrompt(promptInput(makeAgent(['calculator'])));
    expect(prompt).not.toContain('terminal_exec');
    expect(prompt).not.toContain('file_write');
    expect(prompt).not.toContain('github_write');
  });

  it('omits unknown slugs and says there are no tools when the allowlist is empty', () => {
    const prompt = agentSystemPrompt(promptInput(makeAgent(['not_a_tool'])));
    expect(prompt).not.toContain('not_a_tool');
    expect(prompt).toContain('no tools available');
    const empty = agentSystemPrompt(promptInput(makeAgent([])));
    expect(empty).toContain('no tools available');
    expect(empty).not.toContain('toolCalls');
  });
});

describe('tool budget accounting', () => {
  it('the first tool call consumes exactly 1 of the budget', async () => {
    const budget = createBudget({
      maxSteps: 10,
      maxTokens: 100_000,
      timeoutMs: 60_000,
      maxToolCalls: 2,
      retries: 0,
    });
    const result = await runAgent({
      ...promptInput(makeAgent(['calculator'])),
      budget,
      signal: new AbortController().signal,
    });
    expect(result.output).toBe('Done: 4');
    expect(result.toolCalls).toEqual(['calculator']);
    expect(budget.toolCalls).toBe(1);
    const invocation = db.get<{ decision: string }>(
      'SELECT decision FROM tool_invocations WHERE user_id = ? AND tool = ? ORDER BY created_at DESC LIMIT 1',
      USER_ID,
      'calculator',
    );
    expect(invocation).toBeTruthy();
    const decision = JSON.parse(invocation!.decision) as {
      local: { remainingCalls: number };
    };
    // 2 allowed, 0 used before this call: the call itself is the 1st of 2.
    expect(decision.local.remainingCalls).toBe(2);
  });
});

describe('terminal_exec handler timeout', () => {
  it('honors timeoutMs above the old 20s wrapper cap', async () => {
    const args = { command: 'sleep 21', timeoutMs: 30_000 };
    insertApproval({ status: 'approved', tool: 'terminal_exec', args, decidedAt: now() });
    const started = Date.now();
    const outcome = await executeTool({
      ctx,
      userId: USER_ID,
      runId: null,
      agentKey: 'tool_test',
      agent: directToolAgent(),
      tool: 'terminal_exec',
      args,
      toolCallsUsed: 0,
      maxToolCalls: 10,
    });
    expect(outcome.status).toBe('ok');
    expect(Date.now() - started).toBeGreaterThanOrEqual(20_500);
  }, 60_000);
});

describe('terminal sessions', () => {
  it('createSession fails when the terminal is disabled', async () => {
    await expect(createSession(disabledCtx, USER_ID, { name: 'nope' })).rejects.toThrow(
      /disabled/,
    );
    await expect(
      executeTerminalCommand(disabledCtx, USER_ID, { sessionName: 'agent', command: 'echo hi' }),
    ).rejects.toThrow(/disabled/);
  });

  it('listSessions reports counts and last exit code in one query', async () => {
    const session = await createSession(ctx, USER_ID, { name: 'listed' });
    await executeTerminalCommand(ctx, USER_ID, { sessionId: session.id, command: 'echo hi' });
    await executeTerminalCommand(ctx, USER_ID, {
      sessionId: session.id,
      command: 'exit 3',
    });
    const sessions = await listSessions(ctx, USER_ID);
    const found = sessions.find((entry) => entry.id === session.id);
    expect(found?.commandCount).toBe(2);
    expect(found?.lastExitCode).toBe(3);
  });

  it('gives each agent its own terminal session during a run', async () => {
    const base = makeAgent(['terminal_exec']);
    for (const agentKey of ['alpha', 'beta']) {
      const outcome = await executeTool({
        ctx,
        userId: USER_ID,
        runId: 'orc_session_isolation',
        source: 'orchestration',
        agentKey,
        agent: { ...base, key: agentKey, preApprovedTools: ['terminal_exec'] },
        tool: 'terminal_exec',
        args: { command: 'echo isolated' },
        toolCallsUsed: 0,
        maxToolCalls: 10,
      });
      expect(outcome.status).toBe('ok');
    }
    const sessions = await listSessions(ctx, USER_ID);
    const alpha = sessions.find((entry) => entry.name === 'agent-alpha');
    const beta = sessions.find((entry) => entry.name === 'agent-beta');
    expect(alpha).toBeTruthy();
    expect(beta).toBeTruthy();
    expect(alpha?.id).not.toBe(beta?.id);
    expect(alpha?.commandCount).toBe(1);
    expect(beta?.commandCount).toBe(1);
  });
});

describe('terminal output cap', () => {
  it('truncates each chunk to the remaining bytes, exactly', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-cap-'));
    try {
      const full = Array.from({ length: 200 }, (_, i) => `${i + 1}\n`).join('');
      const head = full.slice(0, 100);
      const out = await runCommand(smallCapCtx, 'seq 1 200', cwd, 5000);
      expect(out.status).toBe('ok');
      expect(out.stdout).toBe(`${head}\n…[output truncated at 100 bytes]`);
      const err = await runCommand(smallCapCtx, 'seq 1 200 >&2', cwd, 5000);
      expect(err.status).toBe('ok');
      expect(err.stderr).toBe(`${head}\n…[output truncated at 100 bytes]`);
      expect(err.stdout).toBe('');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('destructive rm denylist', () => {
  it.each([
    'rm -rf /',
    'rm -rf /*',
    'rm -rf /tmp/../',
    'rm -rf /tmp/..',
    'rm -rf //',
    'rm -f -r /',
    'rm --recursive --force /',
  ])('denies %s', async (command) => {
    const result = await executeTerminalCommand(ctx, USER_ID, { sessionName: 'agent', command });
    expect(result.status).toBe('denied');
  });

  it('still allows a relative recursive delete inside the workspace', async () => {
    const scratch = path.join(dataDir, 'workspace', USER_ID, 'scratch');
    fs.mkdirSync(scratch, { recursive: true });
    fs.writeFileSync(path.join(scratch, 'file.txt'), 'x');
    const result = await executeTerminalCommand(ctx, USER_ID, {
      sessionName: 'agent',
      command: 'rm -rf scratch',
    });
    expect(result.status).toBe('ok');
    expect(fs.existsSync(scratch)).toBe(false);
  });
});

describe('decideApproval on an already-decided approval', () => {
  it('reports already-decided and does not re-execute', async () => {
    const before = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM tool_invocations WHERE user_id = ?',
      USER_ID,
    )?.count;
    const id = insertApproval({
      status: 'approved',
      tool: 'calculator',
      args: { expression: '1+1' },
      decidedAt: now(),
    });
    const result = await decideApproval(ctx, USER_ID, id, 'approved', null);
    expect(result.alreadyDecided).toBe(true);
    expect(result.approval.status).toBe('approved');
    expect(result.execution).toBeUndefined();
    const after = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM tool_invocations WHERE user_id = ?',
      USER_ID,
    )?.count;
    expect(after).toBe(before);
  });

  it('still decides and executes a pending direct tool approval', async () => {
    const id = insertApproval({
      status: 'pending',
      tool: 'calculator',
      args: { expression: '1+1' },
    });
    const result = await decideApproval(ctx, USER_ID, id, 'approved', null);
    expect(result.alreadyDecided).toBeFalsy();
    expect(result.approval.status).toBe('approved');
    expect(result.execution?.status).toBe('ok');
    expect(result.execution?.result).toContain('1+1 = 2');
  });
});
