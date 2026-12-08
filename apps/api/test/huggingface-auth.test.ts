import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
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
  user: { id: string; email: string; huggingFaceLogin: string | null };
}

interface ProviderView {
  id: string;
  kind: string;
  authMethod: string;
  accountLabel: string | null;
  credential?: unknown;
}

let dataDir: string;
let db: Database;
let app: FastifyInstance;
let hfServer: Server;
let hfUrl: string;
let profile = {
  sub: 'hf-user-1',
  preferred_username: 'hf-user',
  name: 'Hugging Face User',
  email: 'hf@example.test',
  email_verified: true,
  picture: 'https://example.test/avatar.png',
};

const binding = 'b'.repeat(32);

async function request(method: 'GET' | 'POST', url: string, payload?: unknown, token?: string) {
  return app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

async function startLogin(): Promise<URL> {
  const response = await request('POST', '/api/auth/huggingface/start', {
    redirect: 'http://client.example/login',
    binding,
  });
  expect(response.statusCode).toBe(200);
  const url = new URL((response.json() as { url: string }).url);
  expect(url.searchParams.get('code_challenge')).toBeTruthy();
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  return url;
}

async function callback(state: string): Promise<URL> {
  const response = await request(
    'GET',
    `/api/auth/huggingface/callback?code=fake-code&state=${encodeURIComponent(state)}`,
  );
  expect(response.statusCode).toBe(302);
  const location = response.headers.location;
  expect(typeof location).toBe('string');
  return new URL(location as string);
}

beforeAll(async () => {
  hfServer = createServer((req, res) => {
    if (req.url === '/token') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const form = new URLSearchParams(body);
        if (form.get('code') !== 'fake-code') {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: 'hf-access-token',
            refresh_token: 'hf-refresh-token',
            expires_in: 3600,
            scope: 'openid profile email inference-api',
            token_type: 'bearer',
          }),
        );
      });
      return;
    }
    if (req.url === '/userinfo') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(profile));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => hfServer.listen(0, '127.0.0.1', () => resolve()));
  const address = hfServer.address();
  if (!address || typeof address === 'string') throw new Error('Hugging Face test server did not start');
  hfUrl = `http://127.0.0.1:${address.port}`;

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-hf-test-'));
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
    huggingFace: {
      clientId: 'test-client',
      clientSecret: 'test-secret',
      callbackUrl: 'http://localhost:12000/api/auth/huggingface/callback',
      scopes: 'openid profile email inference-api',
      authorizeUrl: 'https://huggingface.co/oauth/authorize',
      tokenUrl: `${hfUrl}/token`,
      userinfoUrl: `${hfUrl}/userinfo`,
    },
    terminal: {
      enabled: false,
      shell: '/bin/sh',
      timeoutMs: 5000,
      maxOutputBytes: 20_000,
      isolation: 'workspace-subprocess',
    },
    logLevel: 'silent',
    maxBodyBytes: 2_000_000,
    runWorkers: false,
    firebaseProjectId: 'hacinghub',
    firebaseJwksUrl: 'http://127.0.0.1:9/jwks',
  };
  db = new Database(config.dbPath);
  migrate(db);
  ({ app } = await buildApp(config, db));
});

afterAll(async () => {
  await app?.close();
  db?.close();
  hfServer?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('Hugging Face AI account sign-in', () => {
  it('advertises Hugging Face when OAuth is configured', async () => {
    const response = await request('GET', '/api/auth/providers');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      password: { enabled: true },
      github: { enabled: false },
      huggingface: { enabled: true },
    });
  });

  it('creates a user, stores encrypted tokens and connects a Hugging Face provider', async () => {
    const authorize = await startLogin();
    const state = authorize.searchParams.get('state');
    expect(state).toBeTruthy();

    const redirected = await callback(state as string);
    expect(redirected.origin).toBe('http://client.example');
    expect(redirected.pathname).toBe('/login');
    const code = redirected.searchParams.get('hf_code');
    expect(code).toBeTruthy();

    const wrongBinding = await request('POST', '/api/auth/huggingface/exchange', {
      code,
      binding: 'c'.repeat(32),
    });
    expect(wrongBinding.statusCode).toBe(401);

    const exchanged = await request('POST', '/api/auth/huggingface/exchange', { code, binding });
    expect(exchanged.statusCode).toBe(200);
    const session = exchanged.json() as Session;
    expect(session.user.email).toBe('hf@example.test');
    expect(session.user.huggingFaceLogin).toBe('hf-user');
    expect(session.token).toBeTruthy();

    const providers = await request('GET', '/api/providers', undefined, session.token);
    expect(providers.statusCode).toBe(200);
    const list = providers.json() as ProviderView[];
    // Seeded defaults (Demo + Ollama) plus the connected Hugging Face account.
    expect(list).toHaveLength(3);
    expect(list.map((entry) => entry.kind).sort()).toEqual(['huggingface', 'mock', 'ollama']);
    const hf = list.find((entry) => entry.kind === 'huggingface');
    expect(hf).toMatchObject({
      kind: 'huggingface',
      authMethod: 'oauth',
      accountLabel: 'hf-user',
    });
    expect(hf?.credential).toBeUndefined();

    const replay = await request('POST', '/api/auth/huggingface/exchange', { code, binding });
    expect(replay.statusCode).toBe(401);
  });

  it('forwards a login state received at the provider callback', async () => {
    const authorize = await startLogin();
    const state = authorize.searchParams.get('state') as string;
    const forwarded = await request(
      'GET',
      `/api/providers/oauth/huggingface/callback?code=fake-code&state=${encodeURIComponent(state)}`,
    );
    expect(forwarded.statusCode).toBe(302);
    const location = new URL(forwarded.headers.location as string);
    expect(location.pathname).toBe('/api/auth/huggingface/callback');
    expect(location.searchParams.get('state')).toBe(state);

    const completed = await callback(state);
    expect(completed.searchParams.get('hf_code')).toBeTruthy();
  });

  it('rejects a reused authorization state', async () => {
    const authorize = await startLogin();
    const state = authorize.searchParams.get('state') as string;
    await callback(state);
    const replay = await request(
      'GET',
      `/api/auth/huggingface/callback?code=fake-code&state=${encodeURIComponent(state)}`,
    );
    expect(replay.statusCode).toBe(400);
  });

  it('does not merge a Hugging Face email into an existing password account', async () => {
    const existing = await request('POST', '/api/auth/register', {
      email: 'taken@example.test',
      name: 'Taken',
      password: 'correct-horse-battery-staple',
    });
    expect(existing.statusCode).toBe(201);

    profile = {
      ...profile,
      sub: 'hf-user-2',
      preferred_username: 'taken-hf',
      email: 'taken@example.test',
    };
    const authorize = await startLogin();
    const redirected = await callback(authorize.searchParams.get('state') as string);
    expect(redirected.searchParams.get('hf_error')).toBe('account_exists');
    expect(redirected.searchParams.get('hf_code')).toBeNull();
  });
});
