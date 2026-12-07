import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../src/config.js';
import { Database } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/app.js';

interface Session {
  token: string;
  user: { id: string; email: string };
}

interface Model {
  id: string;
  displayName: string;
}

let dataDir: string;
let db: Database;
let app: FastifyInstance;
let owner: Session;
let outsider: Session;
let models: Model[];

async function request(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  token?: string,
) {
  return app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

async function register(email: string): Promise<Session> {
  const response = await request('POST', '/api/auth/register', {
    email,
    name: email.split('@')[0],
    password: 'correct-horse-battery-staple',
  });
  expect(response.statusCode).toBe(201);
  return response.json() as Session;
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, label: string): Promise<T> {
  const deadline = Date.now() + 15_000;
  let latest: T | undefined;
  while (Date.now() < deadline) {
    latest = await read();
    if (done(latest)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 75));
  }
  throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(latest)}`);
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-test-'));
  const config: AppConfig = {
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
    logLevel: 'silent',
    maxBodyBytes: 2_000_000,
    runWorkers: false,
  };
  db = new Database(config.dbPath);
  migrate(db);
  ({ app } = await buildApp(config, db));
  owner = await register('owner@example.test');
  outsider = await register('outsider@example.test');

  const provider = await request('POST', '/api/providers', { name: 'Test mock', kind: 'mock' }, owner.token);
  expect(provider.statusCode).toBe(201);
  const providerId = (provider.json() as { id: string }).id;
  models = [];
  for (const [modelId, displayName] of [
    ['mock-deep', 'Mock Deep'],
    ['mock-fast', 'Mock Fast'],
  ]) {
    const created = await request(
      'POST',
      `/api/providers/${providerId}/models`,
      { modelId, displayName, capabilities: ['streaming'], inputPricePerMTok: 1, outputPricePerMTok: 2 },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    models.push(created.json() as Model);
  }
});

afterAll(async () => {
  await app?.close();
  db?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('authentication and isolation', () => {
  it('rejects unauthenticated API requests', async () => {
    const response = await request('GET', '/api/providers');
    expect(response.statusCode).toBe(401);
  });

  it('advertises password auth and hides unconfigured GitHub sign-in', async () => {
    const response = await request('GET', '/api/auth/providers');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      password: { enabled: true },
      github: { enabled: false },
    });
  });

  it('returns the registered identity', async () => {
    const response = await request('GET', '/api/auth/me', undefined, owner.token);
    expect(response.statusCode).toBe(200);
    expect((response.json() as { email: string }).email).toBe('owner@example.test');
  });

  it('does not expose one user\'s provider or conversation to another', async () => {
    const providers = await request('GET', '/api/providers', undefined, outsider.token);
    expect(providers.statusCode).toBe(200);
    expect(providers.json()).toEqual([]);

    const conversation = await request('POST', '/api/conversations', { title: 'Private' }, owner.token);
    const id = (conversation.json() as { id: string }).id;
    const crossRead = await request('GET', `/api/conversations/${id}`, undefined, outsider.token);
    expect(crossRead.statusCode).toBe(404);
  });

  it('authenticates API keys and never returns the raw secret', async () => {
    const created = await request('POST', '/api/keys', { name: 'automation' }, owner.token);
    expect(created.statusCode).toBe(201);
    const key = created.json() as { key: string; prefix: string };
    expect(key.key).toMatch(/^hh_/);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-api-key': key.key } });
    expect(me.statusCode).toBe(200);
    const listed = await request('GET', '/api/keys', undefined, owner.token);
    expect(JSON.stringify(listed.json())).not.toContain(key.key);
  });
});

describe('multi-chat', () => {
  it('creates a conversation and persists a mock completion with usage and cost', async () => {
    const created = await request(
      'POST',
      '/api/conversations',
      { title: 'Persistence check', modelRecordId: models[0]!.id },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    const conversationId = (created.json() as { id: string }).id;

    const sent = await request(
      'POST',
      `/api/conversations/${conversationId}/messages`,
      { content: 'Explain provider isolation.' },
      owner.token,
    );
    expect(sent.statusCode).toBe(200);
    const body = sent.json() as {
      assistantMessage: { content: string; usage: { totalTokens: number }; costUsd: number | null; error: string | null };
    };
    expect(body.assistantMessage.error).toBeNull();
    expect(body.assistantMessage.content).toContain('[mock:Test mock/mock-deep');
    expect(body.assistantMessage.usage.totalTokens).toBeGreaterThan(0);
    expect(body.assistantMessage.costUsd).not.toBeNull();

    const detail = await request('GET', `/api/conversations/${conversationId}`, undefined, owner.token);
    const messages = (detail.json() as { messages: unknown[] }).messages;
    expect(messages).toHaveLength(2);
  });

  it('streams server-sent events for a continuation', async () => {
    const created = await request('POST', '/api/conversations', { modelRecordId: models[0]!.id }, owner.token);
    const id = (created.json() as { id: string }).id;
    const stream = await request(
      'POST',
      `/api/conversations/${id}/messages/stream`,
      { content: 'Stream a short answer.' },
      owner.token,
    );
    expect(stream.statusCode).toBe(200);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(stream.body).toContain('event: delta');
    expect(stream.body).toContain('event: done');
  });

  it('keeps CORS headers on hijacked SSE responses', async () => {
    const created = await request('POST', '/api/conversations', { modelRecordId: models[0]!.id }, owner.token);
    const id = (created.json() as { id: string }).id;
    const stream = await app.inject({
      method: 'POST',
      url: `/api/conversations/${id}/messages/stream`,
      headers: { authorization: `Bearer ${owner.token}`, origin: 'http://client.example' },
      payload: { content: 'Check cross-origin streaming.' },
    });
    expect(stream.statusCode).toBe(200);
    expect(stream.headers['access-control-allow-origin']).toBe('http://client.example');
    expect(stream.body).toContain('event: done');
  });
});

describe('comparison', () => {
  it('runs the same prompt against two models and records measured fields', async () => {
    const created = await request(
      'POST',
      '/api/comparisons',
      { prompt: 'Compare two database options.', modelRecordIds: models.map((model) => model.id) },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;

    const view = await waitFor(
      async () => (await request('GET', `/api/comparisons/${id}`, undefined, owner.token)).json() as {
        status: string;
        responses: Array<{ status: string; content: string; latencyMs: number | null; usage: unknown }>;
      },
      (value) => value.status === 'completed' || value.status === 'failed',
      'comparison completion',
    );
    expect(view.status).toBe('completed');
    expect(view.responses).toHaveLength(2);
    for (const response of view.responses) {
      expect(response.status).toBe('succeeded');
      expect(response.content).toContain('[mock:Test mock/');
      expect(response.latencyMs).toBeTypeOf('number');
      expect(response.usage).not.toBeNull();
    }
  });
});

describe('orchestration', () => {
  it('executes a sequential plan and records tasks, messages and a consolidated result', async () => {
    const created = await request(
      'POST',
      '/api/orchestrations',
      {
        objective: 'Produce a two-step plan.',
        strategy: 'sequential',
        agents: [
          { key: 'lead', name: 'Lead', role: 'Draft', instructions: 'Draft a plan.', modelRecordId: models[0]!.id },
          { key: 'reviewer', name: 'Reviewer', role: 'Review', instructions: 'Review the plan.', modelRecordId: models[1]!.id },
        ],
      },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;

    const view = await waitFor(
      async () => (await request('GET', `/api/orchestrations/${id}`, undefined, owner.token)).json() as {
        status: string;
        result: string | null;
        tasks: unknown[];
        messages: unknown[];
      },
      (value) => value.status === 'succeeded' || value.status === 'failed',
      'orchestration completion',
    );
    expect(view.status).toBe('succeeded');
    expect(view.result).toContain('[mock:Test mock/');
    expect(view.tasks).toHaveLength(2);
    expect(view.messages.length).toBeGreaterThan(0);
  });
});

describe('customized agent systems', () => {
  it('validates, saves and executes a two-agent graph with a review edge', async () => {
    const created = await request(
      'POST',
      '/api/agent-systems',
      {
        name: 'Review pair',
        description: 'Draft then review.',
        config: {
          topology: 'custom',
          entryAgentKey: 'drafter',
          agents: [
            { key: 'drafter', name: 'Drafter', role: 'Draft', instructions: 'Draft.', modelRecordId: models[0]!.id },
            { key: 'reviewer', name: 'Reviewer', role: 'Review', instructions: 'Review.', modelRecordId: models[1]!.id },
          ],
          edges: [{ from: 'drafter', to: 'reviewer', kind: 'review' }],
          review: { enabled: true, reviewerKey: 'reviewer', maxRounds: 1 },
        },
      },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    const systemId = (created.json() as { id: string }).id;

    const run = await request(
      'POST',
      `/api/agent-systems/${systemId}/runs`,
      { objective: 'Draft and review a launch checklist.' },
      owner.token,
    );
    expect(run.statusCode).toBe(201);
    const runId = (run.json() as { id: string }).id;

    const view = await waitFor(
      async () => (await request('GET', `/api/agent-runs/${runId}`, undefined, owner.token)).json() as {
        status: string;
        result: string | null;
        steps: unknown[];
      },
      (value) => value.status === 'succeeded' || value.status === 'failed',
      'agent system completion',
    );
    expect(view.status).toBe('succeeded');
    expect(view.result).toBeTruthy();
    expect(view.steps).toHaveLength(3);
    expect(view.steps.map((step) => (step as { agentKey: string }).agentKey)).toEqual([
      'drafter',
      'reviewer',
      'reviewer',
    ]);
  }, 25_000);

  it('rejects a graph whose entry agent does not exist', async () => {
    const created = await request(
      'POST',
      '/api/agent-systems',
      {
        name: 'Broken graph',
        config: {
          topology: 'custom',
          entryAgentKey: 'missing',
          agents: [
            { key: 'only', name: 'Only', modelRecordId: models[0]!.id },
          ],
        },
      },
      owner.token,
    );
    expect(created.statusCode).toBe(400);
  });
});

describe('tool ecosystem and approvals', () => {
  it('lists the catalog and executes a safe calculator call', async () => {
    const catalog = await request('GET', '/api/tools', undefined, owner.token);
    expect(catalog.statusCode).toBe(200);
    expect((catalog.json() as Array<{ slug: string }>).some((tool) => tool.slug === 'calculator')).toBe(true);

    const result = await request(
      'POST',
      '/api/tools/calculator/invoke',
      { args: { expression: '(12 + 8) * 3' } },
      owner.token,
    );
    expect(result.statusCode).toBe(200);
    const body = result.json() as { status: string; result: string };
    expect(body.status).toBe('ok');
    expect(body.result).toContain('60');

    const history = await request('GET', '/api/tool-invocations?limit=10', undefined, owner.token);
    expect(history.statusCode).toBe(200);
    expect((history.json() as Array<{ tool: string; status: string }>).some(
      (entry) => entry.tool === 'calculator' && entry.status === 'ok',
    )).toBe(true);
  });

  it('holds a sensitive file write for approval, then executes it exactly once', async () => {
    const invoked = await request(
      'POST',
      '/api/tools/file_write/invoke',
      { args: { path: 'notes/approval.txt', content: 'approved content' } },
      owner.token,
    );
    expect(invoked.statusCode).toBe(200);
    const pending = invoked.json() as { status: string; approvalId: string };
    expect(pending.status).toBe('approval_required');
    expect(pending.approvalId).toMatch(/^apr_/);

    const queue = await request('GET', '/api/approvals?status=pending', undefined, owner.token);
    expect((queue.json() as Array<{ id: string }>).some((approval) => approval.id === pending.approvalId)).toBe(true);

    const decided = await request(
      'POST',
      `/api/approvals/${pending.approvalId}/decide`,
      { decision: 'approved' },
      owner.token,
    );
    expect(decided.statusCode).toBe(200);
    const body = decided.json() as { approval: { status: string }; execution: { status: string; result: string } };
    expect(body.approval.status).toBe('approved');
    expect(body.execution.status).toBe('ok');
    expect(body.execution.result).toContain('notes/approval.txt');

    const file = path.join(dataDir, 'workspace', owner.user.id, 'notes', 'approval.txt');
    expect(fs.readFileSync(file, 'utf8')).toBe('approved content');
  });

  it('denies a sensitive call after an explicit rejection', async () => {
    const invoked = await request(
      'POST',
      '/api/tools/file_write/invoke',
      { args: { path: 'notes/rejected.txt', content: 'should not exist' } },
      owner.token,
    );
    const pending = invoked.json() as { approvalId: string };
    const denied = await request(
      'POST',
      `/api/approvals/${pending.approvalId}/decide`,
      { decision: 'denied', reason: 'test rejection' },
      owner.token,
    );
    expect(denied.statusCode).toBe(200);
    expect((denied.json() as { approval: { status: string } }).approval.status).toBe('denied');

    const retried = await request(
      'POST',
      '/api/tools/file_write/invoke',
      { args: { path: 'notes/rejected.txt', content: 'should not exist' } },
      owner.token,
    );
    expect((retried.json() as { status: string }).status).toBe('approval_required');
    const file = path.join(dataDir, 'workspace', owner.user.id, 'notes', 'rejected.txt');
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe('usage and settings', () => {
  it('aggregates usage from chat, comparison, orchestration and agent runs', async () => {
    const usage = await request('GET', '/api/usage/summary?days=7', undefined, owner.token);
    expect(usage.statusCode).toBe(200);
    const body = usage.json() as {
      requests: number;
      totalTokens: number;
      costUsd: number;
      bySource: Array<{ source: string }>;
    };
    expect(body.requests).toBeGreaterThan(0);
    expect(body.totalTokens).toBeGreaterThan(0);
    expect(new Set(body.bySource.map((row) => row.source))).toEqual(
      new Set(['chat', 'comparison', 'orchestration', 'agent_system']),
    );
  });

  it('persists workspace settings', async () => {
    const updated = await request(
      'PUT',
      '/api/settings',
      { defaultModelRecordId: models[1]!.id, retentionDays: 30, theme: 'light' },
      owner.token,
    );
    expect(updated.statusCode).toBe(200);
    const read = await request('GET', '/api/settings', undefined, owner.token);
    const body = read.json() as { defaultModelRecordId: string; retentionDays: number; theme: string };
    expect(body.defaultModelRecordId).toBe(models[1]!.id);
    expect(body.retentionDays).toBe(30);
    expect(body.theme).toBe('light');
  });
});
