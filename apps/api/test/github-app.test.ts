import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppConfig, GitHubAppConfig } from '../src/config.js';
import { loadConfig } from '../src/config.js';
import { Database } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp, type BuiltApp } from '../src/app.js';

interface Session {
  token: string;
  user: { id: string; email: string; role: string };
}

let dataDir: string;
let db: Database;
let built: BuiltApp;
let app: FastifyInstance;
let admin: Session;
let outsider: Session;
let github: Server;
let apiUrl: string;
let publicKey: crypto.KeyObject;
let privateKey: string;
let tokenRequests = 0;
let lastIssueBody: Record<string, unknown> | null = null;
let lastCommentBody: Record<string, unknown> | null = null;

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

async function register(target: FastifyInstance, email: string): Promise<Session> {
  const response = await target.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: {
      email,
      name: email.split('@')[0],
      password: 'correct-horse-battery-staple',
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as Session;
}

function makeConfig(githubApp: GitHubAppConfig | null, dir: string): AppConfig {
  return {
    env: 'test',
    isProduction: false,
    host: '127.0.0.1',
    port: 0,
    dataDir: dir,
    dbPath: path.join(dir, 'test.db'),
    webDist: path.join(dir, 'web-dist'),
    jwtSecret: crypto.randomBytes(48).toString('base64url'),
    encryptionKey: crypto.randomBytes(32),
    aiWorkerUrl: 'http://127.0.0.1:9',
    policyEngineUrl: null,
    policyToken: '',
    corsOrigins: ['http://client.example'],
    github: null,
    githubApp,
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
  };
}

async function buildTestApp(
  githubApp: GitHubAppConfig | null,
): Promise<{ built: BuiltApp; app: FastifyInstance; db: Database; dataDir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-github-app-extra-'));
  const config = makeConfig(githubApp, dir);
  const testDb = new Database(config.dbPath);
  migrate(testDb);
  const testBuilt = await buildApp(config, testDb);
  return { built: testBuilt, app: testBuilt.app, db: testDb, dataDir: dir };
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** Verifies the GitHub App JWT and returns its issuer (App id) on success. */
function verifyAppJwt(authorization: string | undefined): string | null {
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice(7);
  const [header, payload, signature] = token.split('.');
  if (!header || !payload || !signature) return null;
  const decodedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as {
    alg?: string;
    typ?: string;
  };
  const decodedPayload = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
    iss?: string;
    iat?: number;
    exp?: number;
  };
  if (decodedHeader.alg !== 'RS256' || decodedHeader.typ !== 'JWT') return null;
  if (typeof decodedPayload.iss !== 'string' || !decodedPayload.iss) return null;
  if (!decodedPayload.iat || !decodedPayload.exp || decodedPayload.exp <= decodedPayload.iat) return null;
  const valid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${header}.${payload}`),
    publicKey,
    Buffer.from(signature, 'base64url'),
  );
  return valid ? decodedPayload.iss : null;
}

beforeAll(async () => {
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  publicKey = pair.publicKey as unknown as crypto.KeyObject;
  privateKey = pair.privateKey as string;

  github = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const authorization = req.headers.authorization;
    if (url.pathname === '/app/installations' && req.method === 'GET') {
      if (!verifyAppJwt(authorization)) return json(res, 401, { message: 'bad app jwt' });
      return json(res, 200, [
        {
          id: 123,
          account: { login: 'g3stavo73' },
          target_type: 'User',
          repository_selection: 'selected',
          app_slug: 'hacinghub',
        },
      ]);
    }
    if (url.pathname === '/app/installations/123' && req.method === 'GET') {
      if (!verifyAppJwt(authorization)) return json(res, 401, { message: 'bad app jwt' });
      return json(res, 200, {
        id: 123,
        account: { login: 'g3stavo73' },
        target_type: 'User',
        repository_selection: 'selected',
        app_slug: 'hacinghub',
      });
    }
    if (url.pathname === '/app/installations/123/access_tokens' && req.method === 'POST') {
      const iss = verifyAppJwt(authorization);
      if (!iss) return json(res, 401, { message: 'bad app jwt' });
      // App id 654321 simulates a token exchange that GitHub rejects.
      if (iss === '654321') return json(res, 401, { message: 'bad credentials' });
      tokenRequests += 1;
      return json(res, 201, {
        token: 'ghs_test_installation_token',
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        permissions: {
          contents: 'read',
          issues: 'write',
          metadata: 'read',
          pull_requests: 'read',
        },
      });
    }
    if (authorization !== 'Bearer ghs_test_installation_token') {
      return json(res, 401, { message: 'bad installation token' });
    }
    if (url.pathname === '/installation/repositories' && req.method === 'GET') {
      return json(res, 200, {
        total_count: 1,
        repositories: [
          {
            id: 1,
            full_name: 'g3stavo73/HacingHub',
            private: true,
            default_branch: 'main',
            html_url: 'https://github.com/g3stavo73/HacingHub',
            description: 'Polyglot AI platform',
            updated_at: '2026-12-06T00:00:00Z',
          },
        ],
      });
    }
    if (url.pathname === '/repos/g3stavo73/HacingHub/issues' && req.method === 'GET') {
      return json(res, 200, [
        {
          number: 7,
          title: 'Real issue',
          state: 'open',
          user: { login: 'g3stavo73' },
          labels: [{ name: 'bug' }],
          comments: 2,
          html_url: 'https://github.com/g3stavo73/HacingHub/issues/7',
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-02T00:00:00Z',
        },
        {
          number: 8,
          title: 'A pull request',
          state: 'open',
          user: { login: 'g3stavo73' },
          labels: [],
          comments: 0,
          html_url: 'https://github.com/g3stavo73/HacingHub/pull/8',
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-02T00:00:00Z',
          pull_request: { url: 'https://api.github.com/pulls/8' },
        },
      ]);
    }
    if (url.pathname === '/repos/g3stavo73/HacingHub/issues/7' && req.method === 'GET') {
      return json(res, 200, {
        number: 7,
        title: 'Real issue',
        state: 'open',
        user: { login: 'g3stavo73' },
        labels: ['bug'],
        comments: 2,
        html_url: 'https://github.com/g3stavo73/HacingHub/issues/7',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-02T00:00:00Z',
        body: 'Issue body',
      });
    }
    if (url.pathname === '/repos/g3stavo73/HacingHub/pulls' && req.method === 'GET') {
      return json(res, 200, [
        {
          number: 8,
          title: 'A pull request',
          state: 'open',
          user: { login: 'g3stavo73' },
          labels: [],
          comments: 0,
          html_url: 'https://github.com/g3stavo73/HacingHub/pull/8',
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-02T00:00:00Z',
        },
      ]);
    }
    if (url.pathname === '/repos/g3stavo73/HacingHub/issues' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      lastIssueBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      return json(res, 201, {
        number: 9,
        title: lastIssueBody.title,
        state: 'open',
        user: { login: 'hacinghub[bot]' },
        labels: [],
        comments: 0,
        html_url: 'https://github.com/g3stavo73/HacingHub/issues/9',
        created_at: '2026-12-06T00:00:00Z',
        updated_at: '2026-12-06T00:00:00Z',
        body: lastIssueBody.body,
      });
    }
    if (url.pathname === '/repos/g3stavo73/HacingHub/issues/7/comments' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      lastCommentBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      return json(res, 201, {
        id: 1,
        html_url: 'https://github.com/g3stavo73/HacingHub/issues/7#issuecomment-1',
      });
    }
    return json(res, 404, { message: `Unhandled ${req.method} ${url.pathname}` });
  });
  await new Promise<void>((resolve) => github.listen(0, '127.0.0.1', resolve));
  const address = github.address();
  if (!address || typeof address === 'string') throw new Error('GitHub stub did not bind');
  apiUrl = `http://127.0.0.1:${address.port}`;

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-github-app-'));
  const githubApp: GitHubAppConfig = {
    appId: '123456',
    privateKey,
    slug: 'hacinghub',
    apiUrl,
    installationId: null,
    writeEnabled: false,
    allowAllUsers: false,
  };
  const config = makeConfig(githubApp, dataDir);
  db = new Database(config.dbPath);
  migrate(db);
  built = await buildApp(config, db);
  app = built.app;
  admin = await register(app, 'admin@example.test');
  outsider = await register(app, 'outsider@example.test');
});

afterAll(async () => {
  await app?.close();
  await new Promise<void>((resolve) => github?.close(() => resolve()));
  db?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('GitHub App integration', () => {
  it('reports configuration and installations to an admin', async () => {
    const response = await request('GET', '/api/github/status', undefined, admin.token);
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      configured: boolean;
      slug: string;
      installations: Array<{ account: string; id: number }>;
    };
    expect(body.configured).toBe(true);
    expect(body.slug).toBe('hacinghub');
    expect(body.installations).toEqual([
      expect.objectContaining({ id: 123, account: 'g3stavo73' }),
    ]);
  });

  it('hides installations from non-admin users', async () => {
    const response = await request('GET', '/api/github/status', undefined, outsider.token);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { installations: unknown[]; error: string };
    expect(body.installations).toEqual([]);
    expect(body.error).toContain('Admin role');
    const repos = await request('GET', '/api/github/repos', undefined, outsider.token);
    expect(repos.statusCode).toBe(403);
  });

  it('lists repositories and issues through installation tokens', async () => {
    const repos = await request('GET', '/api/github/repos', undefined, admin.token);
    expect(repos.statusCode).toBe(200);
    expect((repos.json() as Array<{ fullName: string }>)[0]?.fullName).toBe('g3stavo73/HacingHub');

    const issues = await request(
      'GET',
      '/api/github/repos/g3stavo73/HacingHub/issues?state=open&limit=10',
      undefined,
      admin.token,
    );
    expect(issues.statusCode).toBe(200);
    const body = issues.json() as Array<{ number: number; pullRequest: boolean; labels: string[] }>;
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ number: 7, pullRequest: false, labels: ['bug'] });
  });

  it('reuses the installation token until it expires', async () => {
    await request('GET', '/api/github/repos', undefined, admin.token);
    await request('GET', '/api/github/repos', undefined, admin.token);
    expect(tokenRequests).toBe(1);
  });

  it('tests the connection and reports installation permissions', async () => {
    const response = await request('POST', '/api/github/test', undefined, admin.token);
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      ok: boolean;
      installation: { id: number; account: string };
      permissions: Record<string, string>;
      expiresAt: string;
    };
    expect(body.ok).toBe(true);
    expect(body.installation).toEqual({ id: 123, account: 'g3stavo73' });
    expect(body.permissions).toEqual({
      contents: 'read',
      issues: 'write',
      metadata: 'read',
      pull_requests: 'read',
    });
    expect(Number.isFinite(Date.parse(body.expiresAt))).toBe(true);
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    // A successful test reuses the cached token instead of exchanging a new one.
    expect(tokenRequests).toBe(1);
  });

  it('blocks the test action for non-admin users', async () => {
    const response = await request('POST', '/api/github/test', undefined, outsider.token);
    expect(response.statusCode).toBe(403);
  });

  it('blocks writes while disabled and permits them when enabled', async () => {
    const denied = await request(
      'POST',
      '/api/github/repos/g3stavo73/HacingHub/issues',
      { title: 'Blocked', body: 'No' },
      admin.token,
    );
    expect(denied.statusCode).toBe(403);

    built.ctx.githubApp!.config.writeEnabled = true;
    const created = await request(
      'POST',
      '/api/github/repos/g3stavo73/HacingHub/issues',
      { title: 'New issue', body: 'From HacingHub' },
      admin.token,
    );
    expect(created.statusCode).toBe(201);
    expect(lastIssueBody).toEqual({ title: 'New issue', body: 'From HacingHub' });

    const comment = await request(
      'POST',
      '/api/github/repos/g3stavo73/HacingHub/issues/7/comments',
      { body: 'A comment' },
      admin.token,
    );
    expect(comment.statusCode).toBe(201);
    expect(lastCommentBody).toEqual({ body: 'A comment' });
  });

  it('exposes read and approval-gated write tools to agents', async () => {
    const read = await request(
      'POST',
      '/api/tools/github_read/invoke',
      { args: { action: 'repos' } },
      admin.token,
    );
    expect(read.statusCode).toBe(200);
    expect((read.json() as { status: string }).status).toBe('ok');

    const pending = await request(
      'POST',
      '/api/tools/github_write/invoke',
      { args: { action: 'create_issue', repo: 'g3stavo73/HacingHub', title: 'Tool issue', body: 'From a tool' } },
      admin.token,
    );
    expect(pending.statusCode).toBe(200);
    const pendingBody = pending.json() as { status: string; approvalId: string };
    expect(pendingBody.status).toBe('approval_required');

    const approved = await request(
      'POST',
      `/api/approvals/${pendingBody.approvalId}/decide`,
      { decision: 'approved', reason: 'test' },
      admin.token,
    );
    expect(approved.statusCode).toBe(200);
    const executed = await request(
      'POST',
      '/api/tools/github_write/invoke',
      { args: { action: 'create_issue', repo: 'g3stavo73/HacingHub', title: 'Tool issue', body: 'From a tool' } },
      admin.token,
    );
    expect(executed.statusCode).toBe(200);
    expect((executed.json() as { status: string }).status).toBe('ok');
  });

  it('rejects malformed repository names', async () => {
    const response = await request(
      'GET',
      '/api/github/repos/..%2F..%2Fetc/issues',
      undefined,
      admin.token,
    );
    expect([400, 404]).toContain(response.statusCode);
  });
});

describe('GitHub App config env aliases and defaults', () => {
  const envKeys = [
    'HACINGHUB_GITHUB_APP_ID',
    'HACINGHUB_GITHUB_APP_PRIVATE_KEY',
    'HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH',
    'HACINGHUB_GITHUB_APP_INSTALLATION_ID',
    'GITHUB_APP_ID',
    'GITHUB_APP_PRIVATE_KEY',
    'GITHUB_APP_PRIVATE_KEY_PATH',
    'GITHUB_APP_INSTALLATION_ID',
    'HACINGHUB_DATA_DIR',
    'HACINGHUB_JWT_SECRET',
    'HACINGHUB_ENCRYPTION_KEY',
  ];
  let saved: Record<string, string | undefined>;
  let tmpDir: string;
  let testKey: string;

  beforeAll(() => {
    saved = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-github-app-config-'));
    testKey = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    }).privateKey as unknown as string;
  });

  afterAll(() => {
    for (const key of envKeys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function setEnv(vars: Record<string, string>): void {
    for (const key of envKeys) delete process.env[key];
    process.env.HACINGHUB_DATA_DIR = tmpDir;
    process.env.HACINGHUB_JWT_SECRET = 'test-jwt-secret';
    process.env.HACINGHUB_ENCRYPTION_KEY = Buffer.alloc(32).toString('base64');
    Object.assign(process.env, vars);
  }

  function loadGitHubApp(): GitHubAppConfig | null {
    return loadConfig().githubApp;
  }

  it('returns null when no private key is present', () => {
    setEnv({});
    expect(loadGitHubApp()).toBeNull();
  });

  it('returns null when only an app id is set but no key', () => {
    setEnv({ GITHUB_APP_ID: '6101774' });
    expect(loadGitHubApp()).toBeNull();
  });

  it('uses this App defaults when only a key is set', () => {
    setEnv({ GITHUB_APP_PRIVATE_KEY: testKey });
    const app = loadGitHubApp();
    expect(app).toMatchObject({ appId: '6101774', installationId: 190117065, slug: 'hacinghub' });
    expect(app?.privateKey).toContain('BEGIN PRIVATE KEY');
  });

  it('reads the unprefixed GITHUB_APP_ID and GITHUB_APP_INSTALLATION_ID', () => {
    setEnv({
      GITHUB_APP_PRIVATE_KEY: testKey,
      GITHUB_APP_ID: '999',
      GITHUB_APP_INSTALLATION_ID: '42',
    });
    expect(loadGitHubApp()).toMatchObject({ appId: '999', installationId: 42 });
  });

  it('accepts a base64-encoded key via the unprefixed alias', () => {
    setEnv({ GITHUB_APP_PRIVATE_KEY: Buffer.from(testKey, 'utf8').toString('base64') });
    const app = loadGitHubApp();
    expect(app?.appId).toBe('6101774');
    expect(app?.privateKey).toContain('BEGIN PRIVATE KEY');
  });

  it('prefers HACINGHUB_* names over the unprefixed aliases', () => {
    setEnv({
      GITHUB_APP_PRIVATE_KEY: testKey,
      GITHUB_APP_ID: '999',
      GITHUB_APP_INSTALLATION_ID: '42',
      HACINGHUB_GITHUB_APP_ID: '111',
      HACINGHUB_GITHUB_APP_INSTALLATION_ID: '7',
    });
    expect(loadGitHubApp()).toMatchObject({ appId: '111', installationId: 7 });
  });

  it('rejects a non-numeric app id', () => {
    setEnv({ GITHUB_APP_PRIVATE_KEY: testKey, GITHUB_APP_ID: 'not-a-number' });
    expect(() => loadGitHubApp()).toThrow(/numeric GitHub App id/);
  });

  it('rejects a non-positive installation id', () => {
    setEnv({ GITHUB_APP_PRIVATE_KEY: testKey, GITHUB_APP_INSTALLATION_ID: '0' });
    expect(() => loadGitHubApp()).toThrow(/positive integer/);
  });
});

describe('GitHub App test-connection failures', () => {
  const extra: Array<{ app: FastifyInstance; db: Database; dataDir: string }> = [];
  let unconfiguredApp: FastifyInstance;
  let unconfiguredAdmin: Session;
  let failingApp: FastifyInstance;
  let failingAdmin: Session;

  beforeAll(async () => {
    const unconfigured = await buildTestApp(null);
    extra.push(unconfigured);
    unconfiguredApp = unconfigured.app;
    unconfiguredAdmin = await register(unconfiguredApp, 'admin-unconfigured@example.test');

    const failing = await buildTestApp({
      appId: '654321',
      privateKey,
      slug: 'hacinghub',
      apiUrl,
      installationId: 123,
      writeEnabled: false,
      allowAllUsers: false,
    });
    extra.push(failing);
    failingApp = failing.app;
    failingAdmin = await register(failingApp, 'admin-failing@example.test');
  });

  afterAll(async () => {
    for (const item of extra) {
      await item.app.close();
      item.db.close();
      fs.rmSync(item.dataDir, { recursive: true, force: true });
    }
  });

  it('returns 503 when the App is not configured', async () => {
    const response = await unconfiguredApp.inject({
      method: 'POST',
      url: '/api/github/test',
      headers: { authorization: `Bearer ${unconfiguredAdmin.token}` },
    });
    expect(response.statusCode).toBe(503);
    const body = response.json() as { ok?: boolean; error?: { code: string } };
    expect(body.ok).not.toBe(true);
    expect(body.error?.code).toBe('unavailable');
  });

  it('never reports ok when the token exchange fails', async () => {
    const response = await failingApp.inject({
      method: 'POST',
      url: '/api/github/test',
      headers: { authorization: `Bearer ${failingAdmin.token}` },
    });
    expect(response.statusCode).toBe(502);
    const body = response.json() as { ok?: boolean; error?: { code: string } };
    expect(body.ok).not.toBe(true);
    expect(body.error?.code).toBe('github_app_error');
  });
});
