import { afterEach, describe, expect, it } from 'vitest';
import type { MessageView } from '@hacinghub/shared';
import fs from 'node:fs';
import http, { type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { flagFalse, flagList, parseArgs, parseKeyValuePairs } from '../src/args.js';
import { loadConfigFile, resolveRuntime, saveConfigFile } from '../src/config.js';
import { ApiClient, ApiError } from '../src/client.js';
import { formatConversationMarkdown, formatCost, formatDuration, truncate } from '../src/format.js';

const tempFiles: string[] = [];

afterEach(() => {
  for (const file of tempFiles.splice(0)) fs.rmSync(file, { recursive: true, force: true });
  delete process.env.HACINGHUB_CONFIG;
  delete process.env.HACINGHUB_URL;
  delete process.env.HACINGHUB_TOKEN;
});

describe('argument parsing', () => {
  it('parses negated flags without swallowing the next token', () => {
    const parsed = parseArgs(['compare', 'run', '--no-wait', 'hello'], {
      booleans: ['wait'],
    });
    expect(parsed.positionals).toEqual(['compare', 'run', 'hello']);
    expect(flagFalse(parsed.flags, 'wait')).toBe(true);
  });

  it('collects repeated array flags', () => {
    const parsed = parseArgs(['tools', 'invoke', '--arg', 'a=1', '--arg', 'b=2'], {
      arrays: ['arg'],
    });
    expect(parsed.flags.arg).toEqual(['a=1', 'b=2']);
    expect(parseKeyValuePairs(flagList(parsed.flags, 'arg'), '--arg')).toEqual({ a: '1', b: '2' });
  });

  it('keeps comma-separated model lists as one string', () => {
    const parsed = parseArgs(['compare', 'run', '--models', 'a,b,c', 'prompt']);
    expect(parsed.flags.models).toBe('a,b,c');
    expect(flagList(parsed.flags, 'models')).toEqual(['a', 'b', 'c']);
  });
});

describe('CLI config', () => {
  it('stores credentials with owner-only permissions', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-cli-test-'));
    const file = path.join(dir, 'config.json');
    tempFiles.push(dir);
    const flags = { config: file };
    saveConfigFile({ url: 'http://127.0.0.1:12000', token: 'secret-token' }, flags);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(loadConfigFile(flags)).toMatchObject({ url: 'http://127.0.0.1:12000', token: 'secret-token' });
  });

  it('prefers flags over environment and config', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hacinghub-cli-test-'));
    const file = path.join(dir, 'config.json');
    tempFiles.push(dir);
    saveConfigFile({ url: 'http://config.example', token: 'config-token' }, { config: file });
    process.env.HACINGHUB_URL = 'http://env.example';
    const runtime = resolveRuntime({ config: file, url: 'http://flag.example' });
    expect(runtime.url).toBe('http://flag.example');
    expect(runtime.token).toBe('config-token');
  });
});

describe('API client', () => {
  let server: Server;
  let baseUrl: string;
  let seen: { authorization?: string; apiKey?: string; path?: string; body?: unknown } = {};

  async function start(handler: http.RequestListener): Promise<void> {
    server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('server did not bind');
    baseUrl = `http://127.0.0.1:${address.port}`;
  }

  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('sends bearer and API-key authentication', async () => {
    seen = {};
    await start((req, res) => {
      seen = {
        authorization: req.headers.authorization,
        apiKey: req.headers['x-api-key'] as string | undefined,
        path: req.url,
      };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
    const client = new ApiClient({ baseUrl, token: 'jwt', apiKey: 'key' });
    expect(await client.request('GET', '/test')).toEqual({ ok: true });
    expect(seen).toEqual({ authorization: 'Bearer jwt', apiKey: 'key', path: '/api/test' });
  });

  it('normalizes API errors', async () => {
    await start((_req, res) => {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end('{"error":{"code":"forbidden","message":"no access","details":{"x":1}}}');
    });
    const client = new ApiClient({ baseUrl });
    await expect(client.request('GET', '/test')).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
      message: 'no access',
      details: { x: 1 },
    } satisfies Partial<ApiError>);
  });

  it('parses SSE events split across chunks', async () => {
    await start((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: delta\ndata: {"text":"hel');
      setTimeout(() => {
        res.write('lo"}\n\nevent: done\ndata: {"ok":true}\n\n');
        res.end();
      }, 5);
    });
    const client = new ApiClient({ baseUrl });
    const events: Array<{ event: string; data: unknown }> = [];
    await client.stream('/stream', {}, (event) => events.push(event));
    expect(events).toEqual([
      { event: 'delta', data: { text: 'hello' } },
      { event: 'done', data: { ok: true } },
    ]);
  });
});

describe('formatting', () => {
  it('formats costs, durations and long text', () => {
    expect(formatCost(0)).toBe('$0');
    expect(formatCost(0.001234)).toBe('$0.001234');
    expect(formatDuration(1500)).toBe('1.50 s');
    expect(truncate('a'.repeat(20), 10)).toBe('aaaaaaaaa…');
  });

  it('renders a readable Markdown conversation transcript', () => {
    const messages: MessageView[] = [
      {
        id: 'msg_1',
        conversationId: 'cnv_1',
        role: 'user',
        content: 'Explain WAL.',
        model: null,
        modelName: null,
        provider: null,
        providerKind: null,
        usage: null,
        usageEstimated: false,
        costUsd: null,
        latencyMs: null,
        error: null,
        createdAt: '2026-12-07T10:00:00.000Z',
      },
      {
        id: 'msg_2',
        conversationId: 'cnv_1',
        role: 'assistant',
        content: 'Write-ahead logging records changes before pages are written.',
        model: 'atlas-7b',
        modelName: 'Atlas 7B',
        provider: 'Mock Lab',
        providerKind: 'mock',
        usage: { inputTokens: 8, outputTokens: 12, totalTokens: 20 },
        usageEstimated: false,
        costUsd: 0.0001,
        latencyMs: 420,
        error: null,
        createdAt: '2026-12-07T10:00:01.000Z',
      },
    ];
    const markdown = formatConversationMarkdown({
      exportedAt: '2026-12-07T10:01:00.000Z',
      conversation: {
        id: 'cnv_1',
        title: 'Database notes',
        systemPrompt: 'Be precise.',
        createdAt: '2026-12-07T09:59:00.000Z',
      },
      messages,
    });
    expect(markdown).toContain('# Database notes');
    expect(markdown).toContain('## System prompt');
    expect(markdown).toContain('## Assistant · Atlas 7B');
    expect(markdown).toContain('20 tokens · $0.0001 · 420 ms');
    expect(markdown).toContain('Write-ahead logging records changes before pages are written.');
  });
});
