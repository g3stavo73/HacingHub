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
import { adapterContext } from '../src/providers/index.js';
import { CredentialVault } from '../src/security/crypto.js';
import type { ProviderRow } from '../src/db/rows.js';

interface Session {
  token: string;
  user: { id: string; email: string };
}

interface ProviderView {
  id: string;
  name: string;
  kind: string;
  baseUrl: string | null;
  authMethod: string;
  hasCredential: boolean;
  modelCount: number;
}

interface ModelView {
  id: string;
  providerId: string;
  modelId: string;
  displayName: string;
}

let dataDir: string;
let db: Database;
let app: FastifyInstance;
let vault: CredentialVault;
let owner: Session;
let outsider: Session;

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

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-default-models-'));
  const encryptionKey = randomBytes(32);
  const config: AppConfig = {
    env: 'test',
    isProduction: false,
    host: '127.0.0.1',
    port: 0,
    dataDir,
    dbPath: path.join(dataDir, 'test.db'),
    webDist: path.join(dataDir, 'web-dist'),
    jwtSecret: randomBytes(48).toString('base64url'),
    encryptionKey,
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
  vault = new CredentialVault(encryptionKey);
  ({ app } = await buildApp(config, db));
  owner = await register('owner@example.test');
  outsider = await register('outsider@example.test');
});

afterAll(async () => {
  await app?.close();
  db?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('default no-key providers', () => {
  it('seeds Demo + Ollama providers and eleven models at registration, with demo-general as default', async () => {
    const providers = await request('GET', '/api/providers', undefined, owner.token);
    expect(providers.statusCode).toBe(200);
    const list = providers.json() as ProviderView[];
    const demo = list.find((entry) => entry.name === 'HacingHub Demo');
    const ollama = list.find((entry) => entry.name === 'Local Ollama');
    expect(demo).toMatchObject({ kind: 'mock', authMethod: 'none', modelCount: 2 });
    expect(ollama).toMatchObject({ kind: 'ollama', authMethod: 'none', modelCount: 9 });
    expect(ollama?.baseUrl).toBe('http://127.0.0.1:11434/v1');

    const models = await request('GET', '/api/models', undefined, owner.token);
    expect(models.statusCode).toBe(200);
    const modelIds = (models.json() as ModelView[]).map((model) => model.modelId).sort();
    expect(modelIds).toEqual([
      'deepseek-coder:1.3b',
      'deepseek-r1:1.5b',
      'demo-coder',
      'demo-general',
      'gemma2:2b',
      'llama3.2:1b',
      'llama3.2:3b',
      'qwen2.5-coder:0.5b',
      'qwen2.5-coder:1.5b',
      'qwen2.5:1.5b',
      'tinyllama:1.1b',
    ]);

    const small = (models.json() as ModelView[]).find((model) => model.modelId === 'llama3.2:1b');
    expect(small).toMatchObject({
      displayName: 'Llama 3.2 1B (Ollama)',
      contextWindow: 131072,
      metadata: { suggested: true, purpose: 'general', pullCommand: 'ollama pull llama3.2:1b' },
    });

    const demoGeneral = (models.json() as ModelView[]).find((model) => model.modelId === 'demo-general');
    expect(demoGeneral).toBeTruthy();
    const settings = await request('GET', '/api/settings', undefined, owner.token);
    expect(settings.statusCode).toBe(200);
    expect((settings.json() as { defaultModelRecordId: string | null }).defaultModelRecordId).toBe(
      demoGeneral!.id,
    );

    // A conversation with no model resolves to the seeded demo model.
    const conversation = await request('POST', '/api/conversations', { title: 'Hello' }, owner.token);
    expect(conversation.statusCode).toBe(201);
    expect((conversation.json() as { modelRecordId: string | null }).modelRecordId).toBe(demoGeneral!.id);
  });

  it('returns a newly added default model on the first /models read, before /providers', async () => {
    // Simulate an account created before the small models existed.
    db.run('DELETE FROM models WHERE user_id = ? AND model_id = ?', owner.user.id, 'llama3.2:1b');
    const models = await request('GET', '/api/models', undefined, owner.token);
    expect(models.statusCode).toBe(200);
    expect((models.json() as ModelView[]).map((model) => model.modelId)).toContain('llama3.2:1b');
  });

  it('is idempotent: repeat reads never duplicate the seeded providers or models', async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const providers = await request('GET', '/api/providers', undefined, owner.token);
      expect(providers.statusCode).toBe(200);
      expect((providers.json() as ProviderView[]).filter((entry) => entry.name === 'HacingHub Demo')).toHaveLength(1);
      expect((providers.json() as ProviderView[]).filter((entry) => entry.name === 'Local Ollama')).toHaveLength(1);
    }
    const models = await request('GET', '/api/models', undefined, owner.token);
    expect((models.json() as ModelView[]).map((model) => model.modelId).sort()).toEqual([
      'deepseek-coder:1.3b',
      'deepseek-r1:1.5b',
      'demo-coder',
      'demo-general',
      'gemma2:2b',
      'llama3.2:1b',
      'llama3.2:3b',
      'qwen2.5-coder:0.5b',
      'qwen2.5-coder:1.5b',
      'qwen2.5:1.5b',
      'tinyllama:1.1b',
    ]);
  });

  it('seeds each user separately', async () => {
    const providers = await request('GET', '/api/providers', undefined, outsider.token);
    expect(providers.statusCode).toBe(200);
    const names = (providers.json() as ProviderView[]).map((entry) => entry.name).sort();
    expect(names).toEqual(['HacingHub Demo', 'Local Ollama']);
    const models = await request('GET', '/api/models', undefined, outsider.token);
    expect((models.json() as ModelView[])).toHaveLength(11);
  });

  it('discovers the fixed demo catalog from the mock provider', async () => {
    const providers = await request('GET', '/api/providers', undefined, owner.token);
    const demo = (providers.json() as ProviderView[]).find((entry) => entry.name === 'HacingHub Demo');
    expect(demo).toBeTruthy();
    const discovered = await request(
      'POST',
      `/api/providers/${demo!.id}/discover-models`,
      undefined,
      owner.token,
    );
    expect(discovered.statusCode).toBe(200);
    const found = (
      discovered.json() as { models: Array<{ modelId: string; displayName: string; alreadyRegistered: boolean }> }
    ).models;
    expect(found.map((model) => model.modelId).sort()).toEqual(['demo-coder', 'demo-general']);
    expect(found.every((model) => model.alreadyRegistered)).toBe(true);
  });

  it('reports Ollama as unreachable when no local server answers (honest status, no invented availability)', async () => {
    const providers = await request('GET', '/api/providers', undefined, owner.token);
    const ollama = (providers.json() as ProviderView[]).find((entry) => entry.name === 'Local Ollama');
    expect(ollama).toBeTruthy();
    const tested = await request('POST', `/api/providers/${ollama!.id}/test`, undefined, owner.token);
    expect(tested.statusCode).toBe(200);
    // Nothing listens on 127.0.0.1:11434 in this test environment, so the
    // seeded Ollama provider must report failure — never fake availability.
    expect((tested.json() as { ok: boolean }).ok).toBe(false);
  });
});

describe('provider PATCH base-URL validation', () => {
  it('rejects turning a provider into external/compatible without a base URL', async () => {
    const created = await request(
      'POST',
      '/api/providers',
      { name: 'Keyed', kind: 'openai', apiKey: 'test-key' },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;

    // A provider with no stored base URL (e.g. legacy rows, or one whose URL
    // was never set) must not become external/compatible with nothing to call.
    db.run('UPDATE providers SET base_url = NULL WHERE id = ? AND user_id = ?', id, owner.user.id);
    const toExternal = await request('PATCH', `/api/providers/${id}`, { kind: 'external' }, owner.token);
    expect(toExternal.statusCode).toBe(400);
    const toCompatible = await request('PATCH', `/api/providers/${id}`, { kind: 'compatible' }, owner.token);
    expect(toCompatible.statusCode).toBe(400);
    const emptyUrl = await request(
      'PATCH',
      `/api/providers/${id}`,
      { kind: 'compatible', baseUrl: '' },
      owner.token,
    );
    expect(emptyUrl.statusCode).toBe(400);

    const valid = await request(
      'PATCH',
      `/api/providers/${id}`,
      { kind: 'compatible', baseUrl: 'https://example.invalid/v1' },
      owner.token,
    );
    expect(valid.statusCode).toBe(200);
    expect((valid.json() as { kind: string; baseUrl: string }).kind).toBe('compatible');

    // A provider that already has a base URL keeps it when the kind changes:
    // the requirement (a base URL must exist) is satisfied by the inherited one.
    const kept = await request('PATCH', `/api/providers/${id}`, { kind: 'external' }, owner.token);
    expect(kept.statusCode).toBe(200);
    expect((kept.json() as { baseUrl: string }).baseUrl).toBe('https://example.invalid/v1');
  });

  it('rejects clearing the base URL of an external provider', async () => {
    const created = await request(
      'POST',
      '/api/providers',
      { name: 'Gateway', kind: 'external', baseUrl: 'http://127.0.0.1:12200' },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;
    // An empty base URL is not a valid URL, so the request is rejected.
    const cleared = await request('PATCH', `/api/providers/${id}`, { baseUrl: '' }, owner.token);
    expect(cleared.statusCode).toBe(400);
  });
});

describe('undecryptable stored credential', () => {
  it('throws a clear error instead of sending the request unauthenticated', async () => {
    const created = await request(
      'POST',
      '/api/providers',
      { name: 'Corrupt key', kind: 'openai', apiKey: 'test-key' },
      owner.token,
    );
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;
    db.run('UPDATE providers SET credential = ? WHERE id = ? AND user_id = ?', 'v1.corrupt.payload', id, owner.user.id);

    const row = db.get<ProviderRow>('SELECT * FROM providers WHERE id = ?', id);
    expect(row).toBeTruthy();
    expect(() => adapterContext(row!, vault)).toThrow(/unreadable/i);

    const tested = await request('POST', `/api/providers/${id}/test`, undefined, owner.token);
    expect(tested.statusCode).toBe(200);
    expect((tested.json() as { ok: boolean }).ok).toBe(false);
    expect((tested.json() as { detail: string }).detail).toMatch(/unreadable/i);
  });
});
