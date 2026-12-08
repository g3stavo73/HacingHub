import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../src/config.js';
import { Database } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp, type BuiltApp } from '../src/app.js';
import type { ConversationRow } from '../src/db/rows.js';
import type { ModelRow } from '../src/db/rows.js';
import {
  buildHistory,
  mirrorLatestUserMessage,
  mirrorMessageToContext,
} from '../src/services/chat.js';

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
let ctx: BuiltApp['ctx'];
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

async function createConversation(
  token: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const response = await request('POST', '/api/conversations', payload, token);
  expect(response.statusCode).toBe(201);
  return (response.json() as { id: string }).id;
}

async function readContext(
  conversationId: string,
  token: string,
): Promise<{
  entries: Array<{ role: string; content: string; seq: number; segment: number }>;
  totalEntries: number;
  totalEstimatedTokens: number;
}> {
  const read = await request(
    'GET',
    `/api/conversations/${conversationId}/context`,
    undefined,
    token,
  );
  expect(read.statusCode).toBe(200);
  return read.json() as {
    entries: Array<{ role: string; content: string; seq: number; segment: number }>;
    totalEntries: number;
    totalEstimatedTokens: number;
  };
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-chat-context-test-'));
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
    githubApp: null,
    githubAppSlug: 'hacinghub',
    huggingFace: null,
    terminal: {
      enabled: true,
      shell: '/bin/sh',
      timeoutMs: 10_000,
      maxOutputBytes: 50_000,
      isolation: 'workspace-subprocess',
    },
    logLevel: 'silent',
    maxBodyBytes: 2_000_000,
    runWorkers: false,
    firebaseProjectId: 'hacinghub',
    firebaseJwksUrl: null,
  };
  db = new Database(config.dbPath);
  migrate(db);
  ({ app, ctx } = await buildApp(config, db));
  owner = await register('chat-ctx-owner@example.test');
  outsider = await register('chat-ctx-outsider@example.test');

  const provider = await request(
    'POST',
    '/api/providers',
    { name: 'Test mock', kind: 'mock' },
    owner.token,
  );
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
      {
        modelId,
        displayName,
        capabilities: ['streaming'],
        inputPricePerMTok: 1,
        outputPricePerMTok: 2,
      },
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

describe('chat completions mirror messages into the context store', () => {
  it('injects the conversation project folder into the system prompt', async () => {
    const conversationId = await createConversation(owner.token, {
      title: 'Project context',
      modelRecordId: models[0]!.id,
      systemPrompt: 'Base instructions.',
      project: 'demo-app',
    });
    await request(
      'POST',
      `/api/conversations/${conversationId}/messages`,
      { content: 'Where do I put files?' },
      owner.token,
    );
    const conversation = db.get<ConversationRow>(
      'SELECT * FROM conversations WHERE id = ?',
      conversationId,
    )!;
    const model = db.get<ModelRow>('SELECT * FROM models WHERE id = ?', models[0]!.id)!;
    const history = buildHistory(db, conversation, model, {});
    expect(history[0]?.role).toBe('system');
    expect(history[0]?.content).toContain('Base instructions.');
    expect(history[0]?.content).toContain('projects/demo-app');
    expect(history.some((message) => message.content === 'Where do I put files?')).toBe(true);
  });

  it('mirrors a completed non-streaming chat (user + assistant) and never the system prompt', async () => {
    const conversationId = await createConversation(owner.token, {
      title: 'Non-streaming mirror',
      modelRecordId: models[0]!.id,
      systemPrompt: 'You are a test system prompt.',
    });
    const sent = await request(
      'POST',
      `/api/conversations/${conversationId}/messages`,
      { content: 'Explain provider isolation.' },
      owner.token,
    );
    expect(sent.statusCode).toBe(200);
    const body = sent.json() as {
      userMessage: { content: string };
      assistantMessage: { content: string; error: string | null };
    };
    expect(body.assistantMessage.error).toBeNull();
    expect(body.assistantMessage.content).toContain('[mock:');

    const context = await readContext(conversationId, owner.token);
    expect(context.totalEntries).toBe(2);
    expect(context.entries.map((entry) => entry.role)).toEqual(['user', 'assistant']);
    expect(context.entries.map((entry) => entry.seq)).toEqual([1, 2]);
    expect(context.entries[0]!.content).toBe('Explain provider isolation.');
    expect(context.entries[1]!.content).toBe(body.assistantMessage.content);
    // The system prompt is sent to the model but never mirrored: only user
    // and assistant messages belong in the store.
    expect(context.entries.some((entry) => entry.role === 'system')).toBe(false);
    expect(context.entries.some((entry) => entry.content.includes('test system prompt'))).toBe(
      false,
    );
    expect(context.totalEstimatedTokens).toBeGreaterThan(0);
  });

  it('mirrors a streamed chat into the context store', async () => {
    const conversationId = await createConversation(owner.token, {
      title: 'Streaming mirror',
      modelRecordId: models[0]!.id,
    });
    const stream = await request(
      'POST',
      `/api/conversations/${conversationId}/messages/stream`,
      { content: 'Stream a short answer.' },
      owner.token,
    );
    expect(stream.statusCode).toBe(200);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(stream.body).toContain('event: delta');
    expect(stream.body).toContain('event: done');

    const context = await readContext(conversationId, owner.token);
    expect(context.totalEntries).toBe(2);
    expect(context.entries.map((entry) => entry.role)).toEqual(['user', 'assistant']);
    expect(context.entries[0]!.content).toBe('Stream a short answer.');
    expect(context.entries[1]!.content).toContain('[mock:');
  });

  it('keeps appending across turns in order', async () => {
    const conversationId = await createConversation(owner.token, {
      title: 'Multi-turn mirror',
      modelRecordId: models[0]!.id,
    });
    for (const content of ['First question.', 'Second question.']) {
      const sent = await request(
        'POST',
        `/api/conversations/${conversationId}/messages`,
        { content },
        owner.token,
      );
      expect(sent.statusCode).toBe(200);
    }
    const context = await readContext(conversationId, owner.token);
    expect(context.totalEntries).toBe(4);
    expect(context.entries.map((entry) => entry.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(context.entries[0]!.content).toBe('First question.');
    expect(context.entries[2]!.content).toBe('Second question.');
  });

  it('does not duplicate the user message when regenerating the reply', async () => {
    const conversationId = await createConversation(owner.token, {
      title: 'Regenerate mirror',
      modelRecordId: models[0]!.id,
    });
    const sent = await request(
      'POST',
      `/api/conversations/${conversationId}/messages`,
      { content: 'Say something twice.' },
      owner.token,
    );
    expect(sent.statusCode).toBe(200);

    const regenerated = await request(
      'POST',
      `/api/conversations/${conversationId}/regenerate/stream`,
      {},
      owner.token,
    );
    expect(regenerated.statusCode).toBe(200);
    expect(regenerated.body).toContain('event: done');

    const context = await readContext(conversationId, owner.token);
    // One user entry, two assistant replies (original + regenerated).
    expect(context.totalEntries).toBe(3);
    expect(context.entries.map((entry) => entry.role)).toEqual([
      'user',
      'assistant',
      'assistant',
    ]);
    expect(context.entries.filter((entry) => entry.role === 'user')).toHaveLength(1);
    expect(context.entries[0]!.content).toBe('Say something twice.');
  });

  it('never lets a second user read chat-mirrored context', async () => {
    const conversationId = await createConversation(owner.token, {
      title: 'Isolation mirror',
      modelRecordId: models[0]!.id,
    });
    const sent = await request(
      'POST',
      `/api/conversations/${conversationId}/messages`,
      { content: 'Secret context, do not share.' },
      owner.token,
    );
    expect(sent.statusCode).toBe(200);

    const read = await request(
      'GET',
      `/api/conversations/${conversationId}/context`,
      undefined,
      outsider.token,
    );
    expect(read.statusCode).toBe(404);

    // The owner's mirrored entries are untouched by the failed attempt.
    const context = await readContext(conversationId, owner.token);
    expect(context.totalEntries).toBe(2);
    expect(context.entries[0]!.content).toBe('Secret context, do not share.');
  });

  it('completes the chat when the context store is broken', async () => {
    const conversationId = await createConversation(owner.token, {
      title: 'Broken store',
      modelRecordId: models[0]!.id,
    });
    // Block the store directory with a plain file, so every store write
    // (mkdir / open) fails. The chat must still succeed.
    const blockedDir = path.join(dataDir, 'conversations', owner.user.id, conversationId);
    fs.mkdirSync(path.dirname(blockedDir), { recursive: true });
    fs.writeFileSync(blockedDir, 'not a directory');

    const sent = await request(
      'POST',
      `/api/conversations/${conversationId}/messages`,
      { content: 'Chat on, even with a broken store.' },
      owner.token,
    );
    expect(sent.statusCode).toBe(200);
    const body = sent.json() as {
      userMessage: { content: string };
      assistantMessage: { content: string; error: string | null };
    };
    expect(body.userMessage.content).toBe('Chat on, even with a broken store.');
    expect(body.assistantMessage.error).toBeNull();
    expect(body.assistantMessage.content).toContain('[mock:');
    // The messages themselves are still persisted in the main DB.
    const detail = await request(
      'GET',
      `/api/conversations/${conversationId}`,
      undefined,
      owner.token,
    );
    expect(detail.statusCode).toBe(200);
    expect((detail.json() as { messages: unknown[] }).messages).toHaveLength(2);
  });

  it('mirror helpers never throw on missing ids or conversations', () => {
    const ghost = {
      id: 'cnv_doesnotexist',
      user_id: owner.user.id,
      title: '',
      model_record_id: null,
      system_prompt: '',
      params: '{}',
      pinned: 0,
      archived: 0,
      created_at: '',
      updated_at: '',
    } satisfies ConversationRow;
    expect(() =>
      mirrorMessageToContext(ctx, owner.user.id, 'cnv_doesnotexist', 'user', 'hello'),
    ).not.toThrow();
    expect(() => mirrorMessageToContext(ctx, '', 'cnv_doesnotexist', 'user', 'hello')).not.toThrow();
    expect(() =>
      mirrorMessageToContext(ctx, owner.user.id, '', 'assistant', 'hello'),
    ).not.toThrow();
    // No user messages saved for the ghost conversation: nothing to mirror.
    expect(() => mirrorLatestUserMessage(ctx, owner.user.id, ghost)).not.toThrow();
  });
});
