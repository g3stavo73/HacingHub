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
import { TOOL_MAP } from '../src/tools/builtin.js';

let dataDir: string;
let db: Database;
let app: FastifyInstance;
let ownerToken: string;
let outsiderToken: string;

async function request(
  method: 'GET' | 'POST' | 'PUT',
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

async function register(email: string): Promise<string> {
  const response = await request('POST', '/api/auth/register', {
    email,
    name: email.split('@')[0],
    password: 'correct-horse-battery-staple',
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { token: string }).token;
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-ide-test-'));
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
  ({ app } = await buildApp(config, db));
  ownerToken = await register('ide-owner@example.test');
  outsiderToken = await register('ide-outsider@example.test');
});

afterAll(async () => {
  await app?.close();
  db?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('IDE routes', () => {
  it('rejects unauthenticated requests', async () => {
    const response = await request('GET', '/api/ide/tree');
    expect(response.statusCode).toBe(401);
  });

  it('lists an empty workspace, then round-trips write and read', async () => {
    const empty = await request('GET', '/api/ide/tree', undefined, ownerToken);
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual([]);

    const write = await request('PUT', '/api/ide/file', { path: 'notes/hello.md', content: '# Hello\n' }, ownerToken);
    expect(write.statusCode).toBe(200);
    expect(write.json()).toMatchObject({ path: 'notes/hello.md' });

    const read = await request('GET', '/api/ide/file?path=notes/hello.md', undefined, ownerToken);
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ path: 'notes/hello.md', content: '# Hello\n' });

    const tree = await request('GET', '/api/ide/tree', undefined, ownerToken);
    expect(tree.statusCode).toBe(200);
    expect(tree.json()).toEqual([
      {
        name: 'notes',
        path: 'notes',
        type: 'directory',
        size: null,
        editable: false,
        children: [
          { name: 'hello.md', path: 'notes/hello.md', type: 'file', size: 8, editable: true },
        ],
      },
    ]);
  });

  it('scopes tree and files to a conversation project folder', async () => {
    const created = await request(
      'POST',
      '/api/conversations',
      { title: 'Project demo', project: 'demo-app' },
      ownerToken,
    );
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ project: 'demo-app' });

    const write = await request(
      'PUT',
      '/api/ide/file',
      { path: 'main.py', content: 'print("hi")\n', root: 'projects/demo-app' },
      ownerToken,
    );
    expect(write.statusCode).toBe(200);

    const tree = await request(
      'GET',
      `/api/ide/tree?root=${encodeURIComponent('projects/demo-app')}`,
      undefined,
      ownerToken,
    );
    expect(tree.statusCode).toBe(200);
    expect(tree.json()).toEqual([
      {
        name: 'main.py',
        path: 'main.py',
        type: 'file',
        size: 12,
        editable: true,
      },
    ]);

    const read = await request(
      'GET',
      `/api/ide/file?root=${encodeURIComponent('projects/demo-app')}&path=main.py`,
      undefined,
      ownerToken,
    );
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ path: 'main.py', content: 'print("hi")\n' });

    const escaped = await request(
      'GET',
      `/api/ide/tree?root=${encodeURIComponent('../outside')}`,
      undefined,
      ownerToken,
    );
    expect(escaped.statusCode).toBe(400);
  });

  it('blocks path traversal and absolute paths', async () => {
    for (const bad of ['../escape.txt', 'notes/../../escape.txt', '/etc/passwd']) {
      const write = await request('PUT', '/api/ide/file', { path: bad, content: 'x' }, ownerToken);
      expect(write.statusCode).toBe(400);
      const read = await request('GET', `/api/ide/file?path=${encodeURIComponent(bad)}`, undefined, ownerToken);
      expect(read.statusCode).toBe(400);
    }
    expect(fs.existsSync(path.join(dataDir, 'escape.txt'))).toBe(false);
  });

  it('blocks reads and writes through a symlink that escapes the workspace', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-ide-outside-'));
    try {
      fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside secret');
      const ownerWorkspace = path.join(dataDir, 'workspace');
      const ownerId = (await request('GET', '/api/auth/me', undefined, ownerToken)).json().id as string;
      fs.symlinkSync(outside, path.join(ownerWorkspace, ownerId, 'escape'));
      const read = await request('GET', '/api/ide/file?path=escape/secret.txt', undefined, ownerToken);
      expect(read.statusCode).toBe(400);
      const write = await request('PUT', '/api/ide/file', { path: 'escape/new.txt', content: 'x' }, ownerToken);
      expect(write.statusCode).toBe(400);
      expect(fs.existsSync(path.join(outside, 'new.txt'))).toBe(false);

      fs.mkdirSync(path.join(ownerWorkspace, ownerId, 'projects'), { recursive: true });
      fs.symlinkSync(outside, path.join(ownerWorkspace, ownerId, 'projects', 'linked'));
      for (const url of [
        `/api/ide/info?root=${encodeURIComponent('projects/linked')}`,
        `/api/ide/tree?root=${encodeURIComponent('projects/linked')}`,
      ]) {
        const scoped = await request('GET', url, undefined, ownerToken);
        expect(scoped.statusCode).toBe(400);
      }
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('isolates workspaces per user', async () => {
    // The outsider's tree must not contain the owner's file, and the
    // outsider cannot read it (the path does not exist in their workspace).
    const tree = await request('GET', '/api/ide/tree', undefined, outsiderToken);
    expect(tree.statusCode).toBe(200);
    expect(tree.json()).toEqual([]);
    const read = await request('GET', '/api/ide/file?path=notes/hello.md', undefined, outsiderToken);
    expect(read.statusCode).toBe(404);
  });

  it('rejects non-text files and oversized content', async () => {
    const binary = await request('PUT', '/api/ide/file', { path: 'photo.png', content: 'x' }, ownerToken);
    expect(binary.statusCode).toBe(400);
    const big = await request('PUT', '/api/ide/file', { path: 'big.md', content: 'x'.repeat(1_000_001) }, ownerToken);
    expect(big.statusCode).toBe(400);
  });

  it('returns 404 for a missing file', async () => {
    const read = await request('GET', '/api/ide/file?path=nope.md', undefined, ownerToken);
    expect(read.statusCode).toBe(404);
  });
});

describe('IDE approval boundary', () => {
  it('agent file writes stay approval-gated through the file_write tool', () => {
    // The IDE write endpoint is the signed-in user's own action. Agents
    // have no path to it that bypasses approval: their only write route is
    // the file_write tool, which must remain high-sensitivity and
    // approval-gated. This pins that contract.
    const fileWrite = TOOL_MAP.get('file_write');
    expect(fileWrite).toBeDefined();
    expect(fileWrite!.sensitivity).toBe('high');
    expect(fileWrite!.requiresApproval).toBe(true);
  });
});
