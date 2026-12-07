import fs from 'node:fs';
import readline from 'node:readline';
import type { ConversationView, ModelView, ProviderView } from '@hacinghub/shared';
import type { ApiClient } from './client.js';
import { ApiError } from './client.js';
import { printWarning } from './format.js';

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8').trim();
}

export function readTextFile(file: string, label = 'file'): string {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch (error) {
    throw new Error(`Cannot read ${label} ${file}: ${(error as Error).message}`);
  }
}

export async function promptSecret(label: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(`${label} requires a TTY, or pass it as a flag or environment variable`);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const mutable = rl as unknown as { _writeToOutput?: (value: string) => void };
  const original = mutable._writeToOutput?.bind(rl);
  let muted = false;
  if (original) {
    mutable._writeToOutput = (value: string) => {
      if (!muted) original(value);
    };
  }
  muted = true;
  try {
    const answer = await new Promise<string>((resolve) => rl.question(label, resolve));
    process.stdout.write('\n');
    return answer;
  } finally {
    rl.close();
  }
}

export async function readSecret(
  flags: Record<string, unknown>,
  valueName: string,
  stdinName: string,
  envName: string,
  label: string,
): Promise<string> {
  const direct = flags[valueName];
  if (typeof direct === 'string' && direct) return direct;
  if (flags[stdinName] === true) {
    const value = await readStdin();
    if (value) return value;
    throw new Error(`${label} was not provided on stdin`);
  }
  const env = process.env[envName];
  if (env) return env;
  throw new Error(`${label} is required (use --${valueName}, --${stdinName}, or ${envName})`);
}

function uniqueMatch<T>(
  items: T[],
  label: string,
  test: (item: T) => boolean,
  describe: (item: T) => string,
): T {
  const matches = items.filter(test);
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new Error(
      `Ambiguous ${label}. Matches:\n${matches.map((item) => `  ${describe(item)}`).join('\n')}`,
    );
  }
  throw new Error(`No ${label} matched. Available:\n${items.map((item) => `  ${describe(item)}`).join('\n')}`);
}

export async function resolveModel(client: ApiClient, query: string): Promise<ModelView> {
  const models = await client.request<ModelView[]>('GET', '/models');
  const lower = query.toLowerCase();
  const exact = models.filter(
    (model) =>
      model.id === query ||
      model.modelId.toLowerCase() === lower ||
      model.displayName.toLowerCase() === lower ||
      `${model.providerName}/${model.modelId}`.toLowerCase() === lower ||
      `${model.providerName}:${model.modelId}`.toLowerCase() === lower,
  );
  if (exact.length) {
    return uniqueMatch(exact, 'model', () => true, (model) => `${model.id}  ${model.displayName}  ${model.providerName}/${model.modelId}`);
  }
  return uniqueMatch(
    models,
    'model',
    (model) =>
      model.modelId.toLowerCase().includes(lower) ||
      model.displayName.toLowerCase().includes(lower) ||
      model.providerName.toLowerCase().includes(lower),
    (model) => `${model.id}  ${model.displayName}  ${model.providerName}/${model.modelId}`,
  );
}

export async function resolveProvider(client: ApiClient, query: string): Promise<ProviderView> {
  const providers = await client.request<ProviderView[]>('GET', '/providers');
  const lower = query.toLowerCase();
  const exact = providers.filter(
    (provider) =>
      provider.id === query ||
      provider.name.toLowerCase() === lower ||
      provider.kind.toLowerCase() === lower,
  );
  if (exact.length) {
    return uniqueMatch(exact, 'provider', () => true, (provider) => `${provider.id}  ${provider.name}  ${provider.kind}`);
  }
  return uniqueMatch(
    providers,
    'provider',
    (provider) =>
      provider.name.toLowerCase().includes(lower) || provider.kind.toLowerCase().includes(lower),
    (provider) => `${provider.id}  ${provider.name}  ${provider.kind}`,
  );
}

export async function resolveConversation(
  client: ApiClient,
  query: string | undefined,
  options: { archived?: boolean } = {},
): Promise<ConversationView | null> {
  const conversations = await client.request<ConversationView[]>('GET', '/conversations', {
    query: { limit: 200, ...(options.archived ? { archived: 'true' } : {}) },
  });
  if (!query) return conversations[0] ?? null;
  const lower = query.toLowerCase();
  const matches = conversations.filter(
    (conversation) =>
      conversation.id === query ||
      conversation.title.toLowerCase() === lower ||
      conversation.title.toLowerCase().includes(lower),
  );
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new Error(
      `Ambiguous conversation. Matches:\n${matches
        .map((item) => `  ${item.id}  ${item.title}`)
        .join('\n')}`,
    );
  }
  throw new Error(
    `No conversation matched. Available:\n${conversations
      .map((item) => `  ${item.id}  ${item.title}`)
      .join('\n')}`,
  );
}

export function parseJsonInput(raw: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${(error as Error).message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

export async function waitFor<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  options: { intervalMs?: number; timeoutMs?: number; label?: string } = {},
): Promise<T> {
  const interval = options.intervalMs ?? 750;
  const deadline = Date.now() + (options.timeoutMs ?? 300_000);
  let latest: T | undefined;
  while (Date.now() < deadline) {
    latest = await read();
    if (done(latest)) return latest;
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${options.label ?? 'operation'}`);
}

export function isTerminalStatus(status: string): boolean {
  return ['succeeded', 'completed', 'failed', 'cancelled'].includes(status);
}

export function agentKey(name: string, index: number): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `agent-${index + 1}`;
}

export function handleError(error: unknown): never {
  if (error instanceof ApiError) {
    throw error;
  }
  throw error;
}

export function warn(message: string): void {
  printWarning(message);
}
