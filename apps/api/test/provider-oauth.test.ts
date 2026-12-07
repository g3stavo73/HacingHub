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

let dataDir: string;
let db: Database;
let app: FastifyInstance;
let server: Server;
let tokenCalls = 0;
let lastModelsAuth: string | null = null;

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

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/oauth/token' && req.method === 'POST') {
      tokenCalls += 1;
      let body = '';
      req.on('data', (chunk) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        const params = new URLSearchParams(body);
        const refresh = params.get('grant_type') === 'refresh_token';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: refresh ? 'hf-access-refreshed' : 'hf-access-initial',
            refresh_token: 'hf-refresh-token',
            expires_in: 3600,
            token_type: 'bearer',
            scope: 'openid profile email inference-api',
          }),
        );
      });
      return;
    }
    if (url.pathname === '/oauth/userinfo') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          sub: 'hf-user-1',
          preferred_username: 'hacing-tester',
          name: 'Hacing Tester',
          email: 'tester@example.test',
        }),
      );
      return;
    }
    if (url.pathname === '/v1/models') {
      lastModelsAuth = req.headers.authorization ?? null;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            { id: 'openai/gpt-oss-120b', owned_by: 'huggingface' },
            { id: 'Qwen/Qwen3-8B', owned_by: 'huggingface' },
          ],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-hf-'));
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
      clientId: 'hf-client',
      clientSecret: 'hf-secret',
      callbackUrl: 'http://localhost:12000/api/auth/huggingface/callback',
      scopes: 'openid profile email inference-api',
      authorizeUrl: 'https://huggingface.co/oauth/authorize',
      tokenUrl: `http://127.0.0.1:${port}/oauth/token`,
      userinfoUrl: `http://127.0.0.1:${port}/oauth/userinfo`,
    },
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
  db = new Database(config.dbPath);
  migrate(db);
  ({ app } = await buildApp(config, db));
});

afterAll(async () => {
  await app?.close();
  db?.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('Hugging Face provider connection', () => {
  it('connects an account through OAuth and discovers models with the stored token', async () => {
    const registered = await request('POST', '/api/auth/register', {
      email: 'hf@example.test',
      name: 'HF User',
      password: 'correct-horse-battery-staple',
    });
    expect(registered.statusCode).toBe(201);
    const token = (registered.json() as { token: string }).token;

    const capabilities = await request('GET', '/api/providers/oauth/capabilities', undefined, token);
    expect(capabilities.statusCode).toBe(200);
    expect((capabilities.json() as { huggingfaceOAuth: { enabled: boolean } }).huggingfaceOAuth.enabled).toBe(true);

    const started = await request(
      'POST',
      '/api/providers/oauth/huggingface/start',
      { redirect: 'http://client.example/providers' },
      token,
    );
    expect(started.statusCode).toBe(200);
    const authorize = new URL((started.json() as { url: string }).url);
    expect(authorize.origin).toBe('https://huggingface.co');
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorize.searchParams.get('scope')).toContain('inference-api');
    expect(authorize.searchParams.get('redirect_uri')).toBe(
      'http://localhost:12000/api/auth/huggingface/callback',
    );
    const state = authorize.searchParams.get('state');
    expect(state).toBeTruthy();

    const forwarded = await request(
      'GET',
      `/api/auth/huggingface/callback?code=test-code&state=${encodeURIComponent(state ?? '')}`,
    );
    expect(forwarded.statusCode).toBe(302);
    const forwardedTo = new URL(forwarded.headers.location as string);
    expect(forwardedTo.pathname).toBe('/api/providers/oauth/huggingface/callback');
    expect(forwardedTo.searchParams.get('state')).toBe(state);

    const callback = await request(
      'GET',
      `${forwardedTo.pathname}${forwardedTo.search}`,
    );
    expect(callback.statusCode).toBe(302);
    const location = new URL(callback.headers.location as string);
    expect(location.origin).toBe('http://client.example');
    expect(location.searchParams.get('hf')).toBe('connected');
    expect(location.searchParams.get('account')).toBe('hacing-tester');
    expect(tokenCalls).toBe(1);

    const providers = await request('GET', '/api/providers', undefined, token);
    const provider = (providers.json() as Array<{
      id: string;
      kind: string;
      authMethod: string;
      accountLabel: string | null;
      hasCredential: boolean;
      credentialHint: string | null;
    }>).find((entry) => entry.kind === 'huggingface');
    expect(provider?.authMethod).toBe('oauth');
    expect(provider?.accountLabel).toBe('hacing-tester');
    expect(provider?.hasCredential).toBe(true);
    expect(JSON.stringify(providers.json())).not.toContain('hf-access-initial');

    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const patched = await request(
      'PATCH',
      `/api/providers/${provider?.id}`,
      { baseUrl: `http://127.0.0.1:${port}/v1` },
      token,
    );
    expect(patched.statusCode).toBe(200);

    const discovered = await request('POST', `/api/providers/${provider?.id}/discover-models`, undefined, token);
    expect(discovered.statusCode).toBe(200);
    expect((discovered.json() as { models: Array<{ modelId: string }> }).models.map((m) => m.modelId)).toContain(
      'openai/gpt-oss-120b',
    );
    expect(lastModelsAuth).toBe('Bearer hf-access-initial');

    const providerRow = db.get<{ credential_expires_at: string }>(
      'SELECT credential_expires_at FROM providers WHERE id = ?',
      provider?.id,
    );
    expect(providerRow?.credential_expires_at).toBeTruthy();
    db.run(
      'UPDATE providers SET credential_expires_at = ? WHERE id = ?',
      new Date(Date.now() - 60_000).toISOString(),
      provider?.id,
    );
    const tested = await request('POST', `/api/providers/${provider?.id}/test`, undefined, token);
    expect(tested.statusCode).toBe(200);
    expect((tested.json() as { ok: boolean }).ok).toBe(true);
    expect(tokenCalls).toBe(2);
    expect(lastModelsAuth).toBe('Bearer hf-access-refreshed');
  });

  it('rejects an OAuth state that was already consumed', async () => {
    const registered = await request('POST', '/api/auth/register', {
      email: 'replay@example.test',
      name: 'Replay',
      password: 'correct-horse-battery-staple',
    });
    const token = (registered.json() as { token: string }).token;
    const started = await request(
      'POST',
      '/api/providers/oauth/huggingface/start',
      { redirect: 'http://client.example/providers' },
      token,
    );
    const state = new URL((started.json() as { url: string }).url).searchParams.get('state') ?? '';
    const first = await request(
      'GET',
      `/api/providers/oauth/huggingface/callback?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(first.statusCode).toBe(302);
    const replay = await request(
      'GET',
      `/api/providers/oauth/huggingface/callback?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(replay.statusCode).toBe(400);
  });

  it('creates a Hugging Face API-key provider with the compatible adapter', async () => {
    const registered = await request('POST', '/api/auth/register', {
      email: 'key@example.test',
      name: 'Key User',
      password: 'correct-horse-battery-staple',
    });
    const token = (registered.json() as { token: string }).token;
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const created = await request(
      'POST',
      '/api/providers',
      {
        name: 'HF token',
        kind: 'huggingface',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKey: 'hf-api-key',
        authMethod: 'api_key',
      },
      token,
    );
    expect(created.statusCode).toBe(201);
    expect((created.json() as { authMethod: string }).authMethod).toBe('api_key');
    const id = (created.json() as { id: string }).id;
    const tested = await request('POST', `/api/providers/${id}/test`, undefined, token);
    expect((tested.json() as { ok: boolean }).ok).toBe(true);
    expect(lastModelsAuth).toBe('Bearer hf-api-key');
  });
});
