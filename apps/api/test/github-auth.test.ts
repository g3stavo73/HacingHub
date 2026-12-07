import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../src/config.js';
import { Database } from '../src/db/database.js';
import { migrate } from '../src/db/migrate.js';
import { buildApp } from '../src/app.js';

interface Profile {
  id: number;
  login: string;
  name: string;
  email: string | null;
}

let dataDir: string;
let db: Database;
let app: FastifyInstance;
let profile: Profile;

const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const USER_URL = 'https://api.github.com/user';
const EMAILS_URL = 'https://api.github.com/user/emails';
const BINDING = 'test-browser-binding-0123456789';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function request(
  method: 'GET' | 'POST',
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

async function register(email: string): Promise<{ token: string; user: { id: string; email: string } }> {
  const response = await request('POST', '/api/auth/register', {
    email,
    name: email.split('@')[0],
    password: 'correct-horse-battery-staple',
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { token: string; user: { id: string; email: string } };
}

async function start(redirect = 'http://client.example/', token?: string) {
  const response = await request(
    'POST',
    token ? '/api/auth/github/link' : '/api/auth/github/start',
    { redirect, binding: BINDING },
    token,
  );
  expect(response.statusCode).toBe(200);
  const { url } = response.json() as { url: string };
  const parsed = new URL(url);
  expect(parsed.origin).toBe('https://github.com');
  expect(parsed.searchParams.get('client_id')).toBe('test-client');
  expect(parsed.searchParams.get('state')).toBeTruthy();
  return parsed.searchParams.get('state')!;
}

async function callback(state: string, code = 'test-code') {
  const response = await request(
    'GET',
    `/api/auth/github/callback?state=${encodeURIComponent(state)}&code=${encodeURIComponent(code)}`,
  );
  expect(response.statusCode).toBe(302);
  return new URL(response.headers.location as string);
}

beforeAll(async () => {
  profile = { id: 10_001, login: 'octocat', name: 'Octo Cat', email: 'octocat@example.test' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === TOKEN_URL) {
        const body = new URLSearchParams(String(init?.body));
        const code = body.get('code');
        if (!code || code === 'invalid') {
          return json({ error: 'bad_verification_code', error_description: 'The code is invalid' });
        }
        return json({ access_token: `gho_${code}`, token_type: 'bearer', scope: 'read:user,user:email' });
      }
      if (url === USER_URL) {
        return json({
          id: profile.id,
          login: profile.login,
          name: profile.name,
          email: profile.email,
          avatar_url: `https://avatars.example/${profile.id}`,
        });
      }
      if (url === EMAILS_URL) {
        return json(
          profile.email
            ? [{ email: profile.email, primary: true, verified: true, visibility: 'private' }]
            : [],
        );
      }
      return json({ message: 'not found' }, 404);
    }),
  );

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-github-test-'));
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
    huggingFace: null,
    terminal: {
      enabled: true,
      shell: '/bin/sh',
      timeoutMs: 10_000,
      maxOutputBytes: 50_000,
      isolation: 'workspace-subprocess',
    },
    github: {
      clientId: 'test-client',
      clientSecret: 'test-secret',
      callbackUrl: 'http://localhost:12000/api/auth/github/callback',
      scopes: 'read:user user:email',
    },
    githubApp: null,
    githubAppSlug: 'hacinghub',
    logLevel: 'silent',
    maxBodyBytes: 2_000_000,
    runWorkers: false,
  };
  db = new Database(config.dbPath);
  migrate(db);
  ({ app } = await buildApp(config, db));
});

beforeEach(() => {
  profile = { id: 10_001, login: 'octocat', name: 'Octo Cat', email: 'octocat@example.test' };
});

afterAll(async () => {
  await app?.close();
  db?.close();
  vi.unstubAllGlobals();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('GitHub OAuth sign-in', () => {
  it('advertises GitHub only when credentials are configured', async () => {
    const response = await request('GET', '/api/auth/providers');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      password: { enabled: true },
      github: { enabled: true },
      huggingface: { enabled: false },
    });
  });

  it('creates an account from a verified GitHub identity and exchanges a single-use code', async () => {
    const state = await start();
    const redirect = await callback(state);
    expect(redirect.origin).toBe('http://client.example');
    const code = redirect.searchParams.get('github_code');
    expect(code).toBeTruthy();

    const exchanged = await request('POST', '/api/auth/github/exchange', { code, binding: BINDING });
    expect(exchanged.statusCode).toBe(200);
    const session = exchanged.json() as {
      token: string;
      user: { id: string; email: string; name: string; githubLogin: string | null };
    };
    expect(session.user.email).toBe('octocat@example.test');
    expect(session.user.name).toBe('Octo Cat');
    expect(session.user.githubLogin).toBe('octocat');

    const me = await request('GET', '/api/auth/me', undefined, session.token);
    expect(me.statusCode).toBe(200);
    expect((me.json() as { githubLogin: string }).githubLogin).toBe('octocat');

    const replay = await request('POST', '/api/auth/github/exchange', { code, binding: BINDING });
    expect(replay.statusCode).toBe(401);
  });

  it('rejects a one-time code presented by a different browser binding', async () => {
    const state = await start();
    const redirect = await callback(state);
    const code = redirect.searchParams.get('github_code');
    const response = await request('POST', '/api/auth/github/exchange', {
      code,
      binding: 'a-different-browser-binding-0123456789',
    });
    expect(response.statusCode).toBe(401);
  });

  it('rejects a replayed OAuth state', async () => {
    const state = await start();
    await callback(state);
    const replay = await request(
      'GET',
      `/api/auth/github/callback?state=${encodeURIComponent(state)}&code=again`,
    );
    expect(replay.statusCode).toBe(400);
  });

  it('rejects redirect origins outside the configured allowlist', async () => {
    const response = await request('POST', '/api/auth/github/start', {
      redirect: 'https://attacker.example/callback',
      binding: BINDING,
    });
    expect(response.statusCode).toBe(400);
  });

  it('does not silently merge a GitHub email into a password account', async () => {
    await register('collision@example.test');
    profile = {
      id: 11_001,
      login: 'collision-gh',
      name: 'Collision GitHub',
      email: 'collision@example.test',
    };
    const state = await start();
    const redirect = await callback(state);
    expect(redirect.searchParams.get('github_error')).toBe('account_exists');
    expect(redirect.searchParams.get('github_code')).toBeNull();
  });

  it('links GitHub to an authenticated account and signs in with it afterwards', async () => {
    const account = await register('link@example.test');
    profile = { id: 20_002, login: 'linked-gh', name: 'Linked GitHub', email: 'linked@example.test' };
    const state = await start('http://client.example/settings', account.token);
    const redirect = await callback(state);
    expect(redirect.searchParams.get('github_linked')).toBe('1');

    const me = await request('GET', '/api/auth/me', undefined, account.token);
    expect((me.json() as { githubLogin: string }).githubLogin).toBe('linked-gh');

    const loginState = await start();
    const loginRedirect = await callback(loginState);
    const code = loginRedirect.searchParams.get('github_code');
    expect(code).toBeTruthy();
    const exchanged = await request('POST', '/api/auth/github/exchange', { code, binding: BINDING });
    expect(exchanged.statusCode).toBe(200);
    expect((exchanged.json() as { user: { id: string } }).user.id).toBe(account.user.id);
  });

  it('disconnects GitHub from password accounts but refuses OAuth-only accounts', async () => {
    const account = await register('disconnect@example.test');
    profile = { id: 21_002, login: 'disconnect-gh', name: 'Disconnect', email: 'disconnect@example.test' };
    const state = await start('http://client.example/settings', account.token);
    await callback(state);
    const removed = await request('DELETE', '/api/auth/github/link', undefined, account.token);
    expect(removed.statusCode).toBe(200);
    const me = await request('GET', '/api/auth/me', undefined, account.token);
    expect((me.json() as { githubLogin: string | null }).githubLogin).toBeNull();
    const again = await request('DELETE', '/api/auth/github/link', undefined, account.token);
    expect(again.statusCode).toBe(400);

    profile = { id: 22_003, login: 'oauth-only', name: 'OAuth Only', email: 'oauth-only@example.test' };
    const loginState = await start();
    const redirect = await callback(loginState);
    const code = redirect.searchParams.get('github_code');
    const exchanged = await request('POST', '/api/auth/github/exchange', { code, binding: BINDING });
    expect(exchanged.statusCode).toBe(200);
    const session = exchanged.json() as { token: string; user: { id: string } };
    const refused = await request('DELETE', '/api/auth/github/link', undefined, session.token);
    expect(refused.statusCode).toBe(409);
    expect((refused.json() as { error: { message: string } }).error.message).toContain('only with GitHub');
  });

  it('fails closed when GitHub returns no verified email', async () => {
    profile = { id: 30_003, login: 'no-email', name: 'No Email', email: null };
    const state = await start();
    const redirect = await callback(state);
    expect(redirect.searchParams.get('github_error')).toBe('email_unavailable');
  });

  it('redirects GitHub token exchange failures without leaking details', async () => {
    const state = await start();
    const redirect = await callback(state, 'invalid');
    expect(redirect.searchParams.get('github_error')).toBe('exchange_failed');
  });
});
