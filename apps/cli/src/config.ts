import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flagBool, flagFalse, flagString, type FlagValue } from './args.js';

export interface CliConfig {
  url: string;
  token?: string;
  apiKey?: string;
  defaultModel?: string;
}

export interface RuntimeConfig {
  url: string;
  token?: string;
  apiKey?: string;
  defaultModel?: string;
  timeoutMs: number;
  json: boolean;
  quiet: boolean;
  color: boolean;
}

export function configPath(flags: Record<string, FlagValue> = {}): string {
  const explicit = flagString(flags, 'config') ?? process.env.HACINGHUB_CONFIG;
  if (explicit) return path.resolve(explicit);
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA ?? os.homedir(), 'hacinghub', 'config.json');
  }
  return path.join(
    process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'),
    'hacinghub',
    'config.json',
  );
}

export function loadConfigFile(flags: Record<string, FlagValue> = {}): CliConfig {
  const file = configPath(flags);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<CliConfig>;
    return {
      url: typeof parsed.url === 'string' ? parsed.url : 'http://127.0.0.1:12000',
      ...(typeof parsed.token === 'string' ? { token: parsed.token } : {}),
      ...(typeof parsed.apiKey === 'string' ? { apiKey: parsed.apiKey } : {}),
      ...(typeof parsed.defaultModel === 'string' ? { defaultModel: parsed.defaultModel } : {}),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { url: 'http://127.0.0.1:12000' };
    }
    throw new Error(`Cannot read CLI config at ${file}: ${(error as Error).message}`);
  }
}

export function saveConfigFile(config: CliConfig, flags: Record<string, FlagValue> = {}): string {
  const file = configPath(flags);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return file;
}

export function clearAuth(flags: Record<string, FlagValue> = {}): string {
  const current = loadConfigFile(flags);
  const file = saveConfigFile({ url: current.url }, flags);
  return file;
}

function normalizeUrl(raw: string): string {
  const value = raw.trim().replace(/\/+$/, '');
  if (!value) throw new Error('HacingHub URL is empty');
  const parsed = new URL(value);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('HacingHub URL must use http or https');
  }
  return value;
}

export function resolveRuntime(flags: Record<string, FlagValue>): RuntimeConfig {
  const file = loadConfigFile(flags);
  const url = normalizeUrl(
    flagString(flags, 'url') ??
      process.env.HACINGHUB_URL ??
      file.url ??
      'http://127.0.0.1:12000',
  );
  const token = flagString(flags, 'token') ?? process.env.HACINGHUB_TOKEN ?? file.token;
  const apiKey = flagString(flags, 'api-key') ?? process.env.HACINGHUB_API_KEY ?? file.apiKey;
  const timeoutMs = Math.max(
    1000,
    Number(flagString(flags, 'timeout') ?? process.env.HACINGHUB_TIMEOUT_MS ?? 120_000) || 120_000,
  );
  return {
    url,
    ...(token ? { token } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(file.defaultModel ? { defaultModel: file.defaultModel } : {}),
    timeoutMs,
    json: flagBool(flags, 'json'),
    quiet: flagBool(flags, 'quiet'),
    color:
      !flagFalse(flags, 'color') &&
      !process.env.NO_COLOR &&
      Boolean(process.stdout.isTTY) &&
      process.env.TERM !== 'dumb',
  };
}
