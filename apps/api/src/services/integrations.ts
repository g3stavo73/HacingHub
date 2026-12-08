import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  CliToolView,
  IntegrationInput,
  IntegrationOperation,
  IntegrationRunView,
  IntegrationView,
} from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { IntegrationRow, IntegrationRunRow } from '../db/rows.js';
import { newId, now, truncate } from '../lib/util.js';
import { VERSION } from '../routes/platform.js';
import { executeTerminalCommand } from './terminal.js';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT = 100_000;

interface CredentialPayload {
  apiKey?: string;
  username?: string;
  password?: string;
  headers?: Record<string, string>;
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toIntegrationView(row: IntegrationRow, ctx: AppContext): IntegrationView {
  let hint: string | null = null;
  if (row.credential) {
    try {
      const payload = JSON.parse(ctx.vault.decrypt(row.credential)) as CredentialPayload;
      const secret = payload.apiKey ?? payload.password ?? null;
      hint = secret ? `${secret.slice(0, 3)}…${secret.slice(-4)}` : 'credential set';
    } catch {
      hint = 'unreadable';
    }
  }
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as IntegrationView['kind'],
    category: row.category,
    description: row.description,
    baseUrl: row.base_url,
    authType: row.auth_type as IntegrationView['authType'],
    authHeader: row.auth_header,
    headers: parseJson<Record<string, string>>(row.headers, {}),
    operations: parseJson<IntegrationOperation[]>(row.operations, []),
    config: parseJson<Record<string, unknown>>(row.config, {}),
    enabled: Boolean(row.enabled),
    hasCredential: Boolean(row.credential),
    credentialHint: hint,
    lastStatus: row.last_status,
    lastCheckedAt: row.last_checked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toIntegrationRunView(row: IntegrationRunRow): IntegrationRunView {
  return {
    id: row.id,
    integrationId: row.integration_id,
    integrationName: row.integration_name,
    operation: row.operation,
    status: row.status as IntegrationRunView['status'],
    exitCode: row.exit_code,
    output: row.output,
    error: row.error,
    durationMs: row.duration_ms,
    createdAt: row.created_at,
  };
}

function credentialOf(row: IntegrationRow, ctx: AppContext): CredentialPayload {
  if (!row.credential) return {};
  try {
    return JSON.parse(ctx.vault.decrypt(row.credential)) as CredentialPayload;
  } catch {
    return {};
  }
}

function credentialPayload(input: IntegrationInput, previous: CredentialPayload = {}): CredentialPayload | null {
  const payload: CredentialPayload = {
    ...previous,
    ...(input.apiKey !== undefined ? { apiKey: input.apiKey } : {}),
    ...(input.username !== undefined ? { username: input.username } : {}),
    ...(input.password !== undefined ? { password: input.password } : {}),
    ...(input.headers !== undefined ? { headers: input.headers } : {}),
  };
  return Object.keys(payload).length ? payload : null;
}

export function createIntegration(ctx: AppContext, userId: string, input: IntegrationInput): IntegrationRow {
  const id = newId('int');
  const createdAt = now();
  const credential = credentialPayload(input);
  ctx.db.run(
    `INSERT INTO integrations
      (id, user_id, name, kind, category, description, base_url, auth_type, auth_header,
       credential, headers, operations, config, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    input.name,
    input.kind,
    input.category,
    input.description,
    input.baseUrl?.replace(/\/$/, '') ?? null,
    input.authType,
    input.authHeader ?? null,
    credential ? ctx.vault.encrypt(JSON.stringify(credential)) : null,
    JSON.stringify(input.headers ?? {}),
    JSON.stringify(input.operations ?? []),
    JSON.stringify(input.config ?? {}),
    input.enabled === false ? 0 : 1,
    createdAt,
    createdAt,
  );
  const row = ctx.db.get<IntegrationRow>('SELECT * FROM integrations WHERE id = ?', id);
  if (!row) throw new Error('Failed to create integration');
  return row;
}

export function updateIntegration(
  ctx: AppContext,
  current: IntegrationRow,
  input: Partial<IntegrationInput>,
): IntegrationRow {
  const previous = credentialOf(current, ctx);
  const clearsCredential = input.apiKey === '' || input.password === '';
  const updatesCredential =
    input.apiKey !== undefined ||
    input.password !== undefined ||
    input.username !== undefined ||
    input.headers !== undefined;
  const nextPayload = updatesCredential && !clearsCredential
    ? credentialPayload(input as IntegrationInput, previous)
    : null;
  const credential = clearsCredential
    ? null
    : nextPayload
      ? ctx.vault.encrypt(JSON.stringify(nextPayload))
      : current.credential;
  ctx.db.run(
    `UPDATE integrations SET name = ?, kind = ?, category = ?, description = ?, base_url = ?,
       auth_type = ?, auth_header = ?, credential = ?, headers = ?, operations = ?, config = ?,
       enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    input.name ?? current.name,
    input.kind ?? current.kind,
    input.category ?? current.category,
    input.description ?? current.description,
    input.baseUrl === undefined ? current.base_url : input.baseUrl.replace(/\/$/, ''),
    input.authType ?? current.auth_type,
    input.authHeader === undefined ? current.auth_header : input.authHeader,
    credential,
    input.headers === undefined ? current.headers : JSON.stringify(input.headers),
    input.operations === undefined ? current.operations : JSON.stringify(input.operations),
    input.config === undefined ? current.config : JSON.stringify(input.config),
    input.enabled === undefined ? current.enabled : input.enabled ? 1 : 0,
    now(),
    current.id,
    current.user_id,
  );
  const row = ctx.db.get<IntegrationRow>('SELECT * FROM integrations WHERE id = ?', current.id);
  if (!row) throw new Error('Failed to update integration');
  return row;
}

function headersFor(row: IntegrationRow, ctx: AppContext): Record<string, string> {
  const credential = credentialOf(row, ctx);
  const headers: Record<string, string> = {
    accept: 'application/json, text/event-stream',
    ...parseJson<Record<string, string>>(row.headers, {}),
    ...(credential.headers ?? {}),
  };
  if (row.auth_type === 'bearer' && credential.apiKey) {
    headers.authorization = `Bearer ${credential.apiKey}`;
  } else if (row.auth_type === 'api_key' && credential.apiKey) {
    headers[row.auth_header || 'x-api-key'] = credential.apiKey;
  } else if (row.auth_type === 'basic') {
    headers.authorization = `Basic ${Buffer.from(
      `${credential.username ?? ''}:${credential.password ?? ''}`,
    ).toString('base64')}`;
  }
  return headers;
}

function operationFor(row: IntegrationRow, name: string): IntegrationOperation {
  const operations = parseJson<IntegrationOperation[]>(row.operations, []);
  const operation = operations.find((entry) => entry.name === name);
  if (!operation) throw new Error(`Operation "${name}" is not configured for this integration`);
  return operation;
}

async function runHttp(
  row: IntegrationRow,
  ctx: AppContext,
  operation: IntegrationOperation,
  args: Record<string, unknown>,
): Promise<{ status: 'ok' | 'failed'; exitCode: number | null; output: string; error: string | null }> {
  if (!row.base_url) throw new Error('This integration has no base URL');
  const base = new URL(row.base_url);
  const target = operation.path ? new URL(operation.path, base) : base;
  if (target.origin !== base.origin) throw new Error('Operation path must stay on the configured origin');
  if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Unsupported integration protocol');
  const method = operation.method || 'POST';
  const config = parseJson<Record<string, unknown>>(row.config, {});
  const timeoutMs = Math.min(120_000, Math.max(1000, Number(config.timeoutMs ?? 30_000)));
  const response = await fetch(target, {
    method,
    headers: { ...headersFor(row, ctx), 'content-type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(args) }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  return {
    status: response.ok ? 'ok' : 'failed',
    exitCode: response.status,
    output: truncate(text, MAX_OUTPUT),
    error: response.ok ? null : `HTTP ${response.status}`,
  };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

async function runCli(
  row: IntegrationRow,
  ctx: AppContext,
  userId: string,
  operation: IntegrationOperation,
  args: Record<string, unknown>,
): Promise<{ status: 'ok' | 'failed' | 'timeout' | 'denied'; exitCode: number | null; output: string; error: string | null }> {
  const template = operation.command || operation.tool;
  if (!template) throw new Error('CLI operation requires a command template');
  const rendered = template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) =>
    shellQuote(String(args[key] ?? '')),
  );
  const result = await executeTerminalCommand(ctx, userId, {
    sessionName: `integration-${row.id}`,
    command: rendered,
    timeoutMs: 30_000,
  });
  return {
    status: result.status,
    exitCode: result.exitCode,
    output: truncate(`${result.stdout}${result.stderr ? `\n${result.stderr}` : ''}`, MAX_OUTPUT),
    error: result.status === 'ok' ? null : result.stderr || result.status,
  };
}

async function mcpRequest(
  row: IntegrationRow,
  ctx: AppContext,
  body: Record<string, unknown>,
  sessionId: string | null,
): Promise<{ result: unknown; sessionId: string | null }> {
  if (!row.base_url) throw new Error('MCP integration requires an HTTP endpoint');
  const response = await fetch(row.base_url, {
    method: 'POST',
    headers: {
      ...headersFor(row, ctx),
      'content-type': 'application/json',
      ...(body.method === 'initialize' ? {} : { 'mcp-protocol-version': '2025-03-26' }),
      ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`MCP HTTP ${response.status}: ${text.slice(0, 300)}`);
  const contentType = response.headers.get('content-type') ?? '';
  let parsed: unknown = null;
  if (contentType.includes('text/event-stream')) {
    for (const line of text.split('\n')) {
      if (line.startsWith('data:')) {
        try {
          parsed = JSON.parse(line.slice(5).trim());
          break;
        } catch {
          /* try the next event */
        }
      }
    }
  } else {
    parsed = JSON.parse(text);
  }
  const record = parsed as { result?: unknown; error?: { message?: string } } | null;
  if (record?.error) throw new Error(record.error.message ?? 'MCP request failed');
  return {
    result: record?.result ?? null,
    sessionId: response.headers.get('mcp-session-id') ?? sessionId,
  };
}

async function mcpInitialize(
  row: IntegrationRow,
  ctx: AppContext,
): Promise<{ result: unknown; sessionId: string | null }> {
  const initialized = await mcpRequest(
    row,
    ctx,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'HacingHub', version: VERSION },
      },
    },
    null,
  );
  if (initialized.sessionId) {
    await mcpRequest(
      row,
      ctx,
      { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
      initialized.sessionId,
    ).catch(() => undefined);
  }
  return initialized;
}

async function runMcp(
  row: IntegrationRow,
  ctx: AppContext,
  operation: IntegrationOperation,
  args: Record<string, unknown>,
): Promise<{ status: 'ok' | 'failed'; exitCode: number | null; output: string; error: string | null }> {
  const initialized = await mcpInitialize(row, ctx);
  const tool = operation.tool || operation.name;
  let result: unknown;
  if (tool === 'tools/list' || operation.name === 'tools/list') {
    const response = await mcpRequest(
      row,
      ctx,
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      initialized.sessionId,
    );
    result = response.result;
  } else {
    const response = await mcpRequest(
      row,
      ctx,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: tool, arguments: args },
      },
      initialized.sessionId,
    );
    result = response.result;
  }
  return {
    status: 'ok',
    exitCode: 0,
    output: truncate(JSON.stringify(result, null, 2), MAX_OUTPUT),
    error: null,
  };
}

export async function testIntegration(
  ctx: AppContext,
  userId: string,
  row: IntegrationRow,
): Promise<{ ok: boolean; latencyMs: number; detail: string; checkedAt: string }> {
  const started = Date.now();
  let ok = false;
  let detail = '';
  try {
    if (row.kind === 'cli') {
      const configured = parseJson<Record<string, unknown>>(row.config, {}).command;
      const probe = await probeCommand(
        typeof configured === 'string' ? configured : row.base_url ?? undefined,
      );
      ok = probe.available;
      detail = probe.available
        ? `${probe.command} available${probe.version ? ` · ${probe.version}` : ''}`
        : `${probe.command} is not installed`;
    } else if (row.kind === 'mcp') {
      const initialized = await mcpInitialize(row, ctx);
      const server = (initialized.result as { serverInfo?: { name?: string; version?: string } } | null)
        ?.serverInfo;
      ok = true;
      detail = `MCP connected${server?.name ? ` · ${server.name}` : ''}${server?.version ? ` ${server.version}` : ''}`;
    } else {
      if (!row.base_url) throw new Error('Integration has no base URL');
      const response = await fetch(row.base_url, {
        headers: headersFor(row, ctx),
        signal: AbortSignal.timeout(15_000),
      });
      ok = response.status < 500;
      detail = `HTTP ${response.status} from ${row.base_url}`;
    }
  } catch (error) {
    detail = error instanceof Error ? error.message : String(error);
  }
  const checkedAt = now();
  ctx.db.run(
    'UPDATE integrations SET last_status = ?, last_checked_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    ok ? 'ok' : 'failed',
    checkedAt,
    checkedAt,
    row.id,
    userId,
  );
  return { ok, latencyMs: Date.now() - started, detail, checkedAt };
}

export async function executeIntegration(
  ctx: AppContext,
  userId: string,
  row: IntegrationRow,
  operationName: string,
  args: Record<string, unknown>,
): Promise<IntegrationRunView> {
  if (!row.enabled) throw new Error('Integration is disabled');
  const operation = operationFor(row, operationName);
  const started = Date.now();
  let result: {
    status: 'ok' | 'failed' | 'timeout' | 'denied';
    exitCode: number | null;
    output: string;
    error: string | null;
  };
  try {
    if (row.kind === 'cli') {
      result = await runCli(row, ctx, userId, operation, args);
    } else if (row.kind === 'mcp') {
      result = await runMcp(row, ctx, operation, args);
    } else {
      result = await runHttp(row, ctx, operation, args);
    }
  } catch (error) {
    result = {
      status: 'failed',
      exitCode: null,
      output: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
  const id = newId('irun');
  const createdAt = now();
  const durationMs = Date.now() - started;
  ctx.db.run(
    `INSERT INTO integration_runs
      (id, user_id, integration_id, integration_name, operation, status, exit_code, output, error, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    row.id,
    row.name,
    operationName,
    result.status,
    result.exitCode,
    result.output,
    result.error,
    durationMs,
    createdAt,
  );
  ctx.db.run(
    'UPDATE integrations SET last_status = ?, last_checked_at = ?, updated_at = ? WHERE id = ?',
    result.status,
    createdAt,
    createdAt,
    row.id,
  );
  return {
    id,
    integrationId: row.id,
    integrationName: row.name,
    operation: operationName,
    status: result.status,
    exitCode: result.exitCode,
    output: result.output,
    error: result.error,
    durationMs,
    createdAt,
  };
}

const KNOWN_CLIS: Array<{ command: string; purpose: string }> = [
  { command: 'hf', purpose: 'Hugging Face Hub and Inference Providers CLI' },
  { command: 'huggingface-cli', purpose: 'Legacy Hugging Face Hub CLI' },
  { command: 'ollama', purpose: 'Local Ollama model runtime and CLI' },
  { command: 'gh', purpose: 'GitHub CLI for repositories and Actions' },
  { command: 'openhands', purpose: 'OpenHands CLI agent' },
  { command: 'aider', purpose: 'Aider coding agent CLI' },
  { command: 'llm', purpose: 'Simon Willison llm CLI' },
];

async function probeCommand(command: string | undefined): Promise<CliToolView> {
  const known = KNOWN_CLIS.find((entry) => entry.command === command);
  if (!known) {
    return {
      command: command ?? '',
      available: false,
      version: null,
      path: null,
      purpose: 'Unknown CLI',
    };
  }
  try {
    const { stdout, stderr } = await execFileAsync(known.command, ['--version'], {
      timeout: 5000,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
    });
    const version = `${stdout}${stderr}`.trim().split('\n')[0]?.slice(0, 200) ?? null;
    return { ...known, available: true, version, path: known.command };
  } catch {
    return { ...known, available: false, version: null, path: null };
  }
}

export async function discoverCliTools(): Promise<CliToolView[]> {
  return Promise.all(KNOWN_CLIS.map((entry) => probeCommand(entry.command)));
}

export function integrationTemplates(): Array<Record<string, unknown>> {
  return [
    {
      name: 'Hugging Face Inference',
      kind: 'http',
      category: 'AI platform',
      description: 'Call Hugging Face Inference Providers through the OpenAI-compatible router.',
      baseUrl: 'https://router.huggingface.co/v1',
      authType: 'bearer',
      operations: [
        {
          name: 'chat',
          method: 'POST',
          path: '/chat/completions',
          description: 'OpenAI-compatible chat completion',
        },
      ],
    },
    {
      name: 'Ollama local runtime',
      kind: 'http',
      category: 'Local models',
      description: 'Use a local Ollama server through its OpenAI-compatible endpoint.',
      baseUrl: 'http://127.0.0.1:11434/v1',
      authType: 'none',
      operations: [{ name: 'chat', method: 'POST', path: '/chat/completions' }],
    },
    {
      name: 'MCP HTTP server',
      kind: 'mcp',
      category: 'MCP',
      description: 'Connect an MCP Streamable HTTP server and call its tools.',
      baseUrl: 'http://127.0.0.1:8000/mcp',
      authType: 'none',
      operations: [{ name: 'tools/list', tool: 'tools/list' }],
    },
    {
      name: 'CLI agent',
      kind: 'cli',
      category: 'CLI',
      description: 'Invoke an installed CLI with a fixed command template.',
      authType: 'none',
      config: { command: 'openhands' },
      operations: [{ name: 'version', command: 'openhands --version' }],
    },
  ];
}
