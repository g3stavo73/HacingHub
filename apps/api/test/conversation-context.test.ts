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
import {
  CONTEXT_TOKEN_LIMIT,
  ConversationContextStore,
  estimateTokens,
} from '../src/services/conversationContext.js';

interface Session {
  token: string;
  user: { id: string; email: string };
}

let dataDir: string;
let db: Database;
let app: FastifyInstance;
let ctx: BuiltApp['ctx'];
let owner: Session;
let outsider: Session;
let conversationId: string;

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

async function createConversation(token: string, title: string): Promise<string> {
  const response = await request('POST', '/api/conversations', { title }, token);
  expect(response.statusCode).toBe(201);
  return (response.json() as { id: string }).id;
}

function conversationsDir(): string {
  return path.join(dataDir, 'conversations');
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-context-test-'));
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
  owner = await register('ctx-owner@example.test');
  outsider = await register('ctx-outsider@example.test');
  conversationId = await createConversation(owner.token, 'Context test');
});

afterAll(async () => {
  await app?.close();
  db?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('estimateTokens', () => {
  it('estimates characters / 4, rounded up — an estimate, not a tokenizer count', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
    expect(estimateTokens('a'.repeat(400))).toBe(100);
    expect(estimateTokens('a'.repeat(401))).toBe(101);
  });

  it('counts Unicode code points, so one emoji is one character', () => {
    expect(estimateTokens('😀'.repeat(4))).toBe(1);
    expect(estimateTokens('😀'.repeat(5))).toBe(2);
  });

  it('uses the 1,000,000 estimated-token limit per store file', () => {
    expect(CONTEXT_TOKEN_LIMIT).toBe(1_000_000);
  });
});

describe('context endpoints (lazy, per-conversation stores)', () => {
  it('list and detail endpoints never create or open context files', async () => {
    const freshId = await createConversation(owner.token, 'Never touched');
    const list = await request('GET', '/api/conversations', undefined, owner.token);
    expect(list.statusCode).toBe(200);
    const detail = await request('GET', `/api/conversations/${freshId}`, undefined, owner.token);
    expect(detail.statusCode).toBe(200);
    // No context store exists anywhere yet: nothing created the directory.
    expect(fs.existsSync(conversationsDir())).toBe(false);
  });

  it('reads an empty context without creating any store file', async () => {
    const freshId = await createConversation(owner.token, 'Empty context');
    const read = await request('GET', `/api/conversations/${freshId}/context`, undefined, owner.token);
    expect(read.statusCode).toBe(200);
    const body = read.json() as { entries: unknown[]; totalEntries: number; totalEstimatedTokens: number };
    expect(body.entries).toEqual([]);
    expect(body.totalEntries).toBe(0);
    expect(body.totalEstimatedTokens).toBe(0);
    const stats = await request('GET', `/api/conversations/${freshId}/context/stats`, undefined, owner.token);
    expect(stats.statusCode).toBe(200);
    expect(stats.json()).toMatchObject({
      totalEstimatedTokens: 0,
      totalEntries: 0,
      currentSegment: 0,
      segmentCount: 0,
      segments: [],
    });
    expect(fs.existsSync(conversationsDir())).toBe(false);
  });

  it('appends and reads entries back in order with estimated tokens', async () => {
    const first = await request(
      'POST',
      `/api/conversations/${conversationId}/context`,
      { role: 'user', content: 'Hello, context!' },
      owner.token,
    );
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as {
      entry: { role: string; content: string; estimatedTokens: number; segment: number };
      segment: number;
      rolledOver: boolean;
    };
    expect(firstBody.entry.role).toBe('user');
    expect(firstBody.entry.content).toBe('Hello, context!');
    // 15 characters / 4 -> 4 estimated tokens.
    expect(firstBody.entry.estimatedTokens).toBe(4);
    expect(firstBody.segment).toBe(1);
    expect(firstBody.rolledOver).toBe(false);

    const second = await request(
      'POST',
      `/api/conversations/${conversationId}/context`,
      { role: 'assistant', content: 'Hi there.' },
      owner.token,
    );
    expect(second.statusCode).toBe(201);

    const read = await request('GET', `/api/conversations/${conversationId}/context`, undefined, owner.token);
    expect(read.statusCode).toBe(200);
    const body = read.json() as {
      entries: Array<{ role: string; content: string; seq: number; segment: number }>;
      totalEntries: number;
      totalEstimatedTokens: number;
      tokenLimit: number;
      tokenUnit: string;
    };
    expect(body.totalEntries).toBe(2);
    expect(body.tokenLimit).toBe(1_000_000);
    expect(body.tokenUnit).toBe('estimated');
    expect(body.entries.map((entry) => entry.role)).toEqual(['user', 'assistant']);
    expect(body.entries.map((entry) => entry.seq)).toEqual([1, 2]);
    expect(body.entries.every((entry) => entry.segment === 1)).toBe(true);
    // 4 + ceil(9 / 4) = 4 + 3 = 7 estimated tokens in total.
    expect(body.totalEstimatedTokens).toBe(7);

    const stats = await request(
      'GET',
      `/api/conversations/${conversationId}/context/stats`,
      undefined,
      owner.token,
    );
    expect(stats.statusCode).toBe(200);
    const statsBody = stats.json() as {
      segmentCount: number;
      segments: Array<{ segment: number; file: string; entries: number; estimatedTokens: number }>;
    };
    expect(statsBody.segmentCount).toBe(1);
    expect(statsBody.segments).toHaveLength(1);
    expect(statsBody.segments[0]).toMatchObject({
      segment: 1,
      file: 'context-0001.sqlite',
      entries: 2,
      estimatedTokens: 7,
    });
    // The store really is a local file under the owner's private dir.
    const storeFile = path.join(
      conversationsDir(),
      owner.user.id,
      conversationId,
      'context-0001.sqlite',
    );
    expect(fs.existsSync(storeFile)).toBe(true);
  });

  it('pages entries', async () => {
    const read = await request(
      'GET',
      `/api/conversations/${conversationId}/context?limit=1&offset=1`,
      undefined,
      owner.token,
    );
    expect(read.statusCode).toBe(200);
    const body = read.json() as {
      entries: Array<{ role: string }>;
      totalEntries: number;
      limit: number;
      offset: number;
    };
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]?.role).toBe('assistant');
    expect(body.totalEntries).toBe(2);
    expect(body.limit).toBe(1);
    expect(body.offset).toBe(1);
  });

  it('rejects unknown roles and unknown conversations', async () => {
    const badRole = await request(
      'POST',
      `/api/conversations/${conversationId}/context`,
      { role: 'narrator', content: 'x' },
      owner.token,
    );
    expect(badRole.statusCode).toBe(400);
    const missing = await request(
      'GET',
      '/api/conversations/cnv_doesnotexist/context',
      undefined,
      owner.token,
    );
    expect(missing.statusCode).toBe(404);
  });

  it('never lets another user read, write or stat a conversation store', async () => {
    const read = await request(
      'GET',
      `/api/conversations/${conversationId}/context`,
      undefined,
      outsider.token,
    );
    expect(read.statusCode).toBe(404);
    const stats = await request(
      'GET',
      `/api/conversations/${conversationId}/context/stats`,
      undefined,
      outsider.token,
    );
    expect(stats.statusCode).toBe(404);
    const append = await request(
      'POST',
      `/api/conversations/${conversationId}/context`,
      { role: 'user', content: 'sneaky' },
      outsider.token,
    );
    expect(append.statusCode).toBe(404);
    // The failed attempts created nothing under the outsider's dir.
    expect(fs.existsSync(path.join(conversationsDir(), outsider.user.id))).toBe(false);
    // And the owner's store is untouched by them.
    const readBack = await request(
      'GET',
      `/api/conversations/${conversationId}/context`,
      undefined,
      owner.token,
    );
    expect((readBack.json() as { totalEntries: number }).totalEntries).toBe(2);
  });

  it('deleting a conversation removes its context store files', async () => {
    const doomedId = await createConversation(owner.token, 'Doomed');
    const append = await request(
      'POST',
      `/api/conversations/${doomedId}/context`,
      { role: 'user', content: 'temporary' },
      owner.token,
    );
    expect(append.statusCode).toBe(201);
    const dir = path.join(conversationsDir(), owner.user.id, doomedId);
    expect(fs.existsSync(path.join(dir, 'context-0001.sqlite'))).toBe(true);
    const deleted = await request('DELETE', `/api/conversations/${doomedId}`, undefined, owner.token);
    expect(deleted.statusCode).toBe(204);
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe('rollover (small test-only token limit on the real code path)', () => {
  it('rolls over to a new file past the limit and keeps the old file', async () => {
    const id = await createConversation(owner.token, 'Rollover');
    // Explicit test-only override: 10 estimated tokens per file, so
    // rollover happens with tiny inputs. Production uses 1,000,000.
    const store = new ConversationContextStore(db, { dataDir, tokenLimit: 10 });
    const chunk = 'a'.repeat(20); // 5 estimated tokens each.

    const first = store.append(owner.user.id, id, 'user', chunk);
    expect(first.segment).toBe(1);
    expect(first.rolledOver).toBe(false);
    expect(first.segmentEstimatedTokens).toBe(5);

    const second = store.append(owner.user.id, id, 'assistant', chunk);
    expect(second.segment).toBe(1);
    expect(second.rolledOver).toBe(false);
    expect(second.segmentEstimatedTokens).toBe(10);

    // 10 + 5 > 10: a new file must be created, the entry goes there.
    const third = store.append(owner.user.id, id, 'user', chunk);
    expect(third.segment).toBe(2);
    expect(third.rolledOver).toBe(true);
    expect(third.segmentEstimatedTokens).toBe(5);
    expect(third.totalEstimatedTokens).toBe(15);

    const dir = path.join(conversationsDir(), owner.user.id, id);
    expect(fs.existsSync(path.join(dir, 'context-0001.sqlite'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'context-0002.sqlite'))).toBe(true);

    const stats = store.stats(owner.user.id, id);
    expect(stats.segmentCount).toBe(2);
    expect(stats.totalEstimatedTokens).toBe(15);
    expect(stats.totalEntries).toBe(3);
    expect(stats.currentSegment).toBe(2);
    expect(stats.segments[0]).toMatchObject({ segment: 1, entries: 2, estimatedTokens: 10 });
    expect(stats.segments[1]).toMatchObject({ segment: 2, entries: 1, estimatedTokens: 5 });

    // Old file kept and still readable: its entries are intact.
    const firstSegment = store.read(owner.user.id, id, { segment: 1 });
    expect(firstSegment.entries).toHaveLength(2);
    expect(firstSegment.totalEntries).toBe(3);
    const all = store.read(owner.user.id, id);
    expect(all.entries).toHaveLength(3);
    expect(all.entries.map((entry) => entry.segment)).toEqual([1, 1, 2]);
    // Paging across the rollover boundary works.
    const page = store.read(owner.user.id, id, { limit: 1, offset: 2 });
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0]?.segment).toBe(2);
  });

  it('never splits a single entry larger than the limit', async () => {
    const id = await createConversation(owner.token, 'Giant entry');
    const store = new ConversationContextStore(db, { dataDir, tokenLimit: 10 });
    const giant = store.append(owner.user.id, id, 'user', 'b'.repeat(100)); // 25 tokens.
    expect(giant.segment).toBe(1);
    expect(giant.rolledOver).toBe(false);
    expect(giant.segmentEstimatedTokens).toBe(25);
    // The next entry rolls over even though the file is already over the limit.
    const next = store.append(owner.user.id, id, 'user', 'c');
    expect(next.segment).toBe(2);
    expect(next.rolledOver).toBe(true);
  });

  it('enforces ownership on the service itself, not just the routes', async () => {
    const id = await createConversation(owner.token, 'Service isolation');
    const store = new ConversationContextStore(db, { dataDir });
    expect(() => store.append(outsider.user.id, id, 'user', 'nope')).toThrow(/not found/i);
    expect(() => store.read(outsider.user.id, id)).toThrow(/not found/i);
    expect(() => store.stats(outsider.user.id, id)).toThrow(/not found/i);
    expect(store.storeExists(outsider.user.id, id)).toBe(false);
  });
});
