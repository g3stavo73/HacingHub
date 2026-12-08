import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface AppConfig {
  env: string;
  isProduction: boolean;
  host: string;
  port: number;
  dataDir: string;
  dbPath: string;
  webDist: string;
  jwtSecret: string;
  encryptionKey: Buffer;
  aiWorkerUrl: string;
  policyEngineUrl: string | null;
  policyToken: string;
  corsOrigins: string[];
  github: GitHubOAuthConfig | null;
  githubApp: GitHubAppConfig | null;
  githubAppSlug: string;
  huggingFace: HuggingFaceOAuthConfig | null;
  terminal: TerminalConfig;
  logLevel: string;
  maxBodyBytes: number;
  runWorkers: boolean;
  firebaseProjectId: string;
  /** Test-only override for the JWKS endpoint used to verify Firebase ID tokens. */
  firebaseJwksUrl: string | null;
}

export interface GitHubOAuthConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  scopes: string;
}

export interface GitHubAppConfig {
  appId: string;
  privateKey: string;
  slug: string;
  apiUrl: string;
  installationId: number | null;
  writeEnabled: boolean;
  allowAllUsers: boolean;
}

export interface HuggingFaceOAuthConfig {
  clientId: string;
  clientSecret: string | null;
  callbackUrl: string;
  scopes: string;
  authorizeUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
}

export interface TerminalConfig {
  enabled: boolean;
  shell: string;
  timeoutMs: number;
  maxOutputBytes: number;
  isolation: 'workspace-subprocess';
}

interface Secrets {
  jwtSecret: string;
  encryptionKey: string;
}

function ensureSecrets(dataDir: string): Secrets {
  const envJwt = process.env.HACINGHUB_JWT_SECRET;
  const envKey = process.env.HACINGHUB_ENCRYPTION_KEY;
  if (envJwt && envKey) {
    return { jwtSecret: envJwt, encryptionKey: envKey };
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'secrets.json');
  if (fs.existsSync(file)) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Secrets>;
    if (parsed.jwtSecret && parsed.encryptionKey) {
      return { jwtSecret: envJwt ?? parsed.jwtSecret, encryptionKey: envKey ?? parsed.encryptionKey };
    }
  }
  const secrets: Secrets = {
    jwtSecret: envJwt ?? crypto.randomBytes(48).toString('base64url'),
    encryptionKey: envKey ?? crypto.randomBytes(32).toString('base64'),
  };
  fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  return secrets;
}

function loadGithubConfig(port: number): GitHubOAuthConfig | null {
  const clientId = process.env.HACINGHUB_GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.HACINGHUB_GITHUB_CLIENT_SECRET?.trim();
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) {
    throw new Error(
      'GitHub sign-in requires both HACINGHUB_GITHUB_CLIENT_ID and HACINGHUB_GITHUB_CLIENT_SECRET',
    );
  }
  const publicUrl = process.env.HACINGHUB_PUBLIC_URL?.trim() || `http://localhost:${port}`;
  const callbackUrl =
    process.env.HACINGHUB_GITHUB_CALLBACK_URL?.trim() ||
    new URL('/api/auth/github/callback', publicUrl).toString();
  const callback = new URL(callbackUrl);
  if (callback.protocol !== 'http:' && callback.protocol !== 'https:') {
    throw new Error('HACINGHUB_GITHUB_CALLBACK_URL must use http or https');
  }
  return {
    clientId,
    clientSecret,
    callbackUrl: callback.toString(),
    scopes: process.env.HACINGHUB_GITHUB_SCOPES?.trim() || 'read:user user:email',
  };
}

/** First set (non-empty after trim) env var among the given names, in order. */
function pickEnv(...names: string[]): { name: string; value: string } | null {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return { name, value };
  }
  return null;
}

function readGitHubAppPrivateKey(): string | null {
  const keyPath = pickEnv(
    'HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH',
    'GITHUB_APP_PRIVATE_KEY_PATH',
  );
  if (keyPath) {
    try {
      return fs.readFileSync(path.resolve(keyPath.value), 'utf8').trim();
    } catch (error) {
      throw new Error(
        `Unable to read ${keyPath.name} at ${path.resolve(keyPath.value)}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  const raw = pickEnv('HACINGHUB_GITHUB_APP_PRIVATE_KEY', 'GITHUB_APP_PRIVATE_KEY');
  if (!raw) return null;
  const unescaped = raw.value.includes('\\n') ? raw.value.replace(/\\n/g, '\n') : raw.value;
  if (unescaped.includes('BEGIN')) return unescaped.trim();
  try {
    const decoded = Buffer.from(unescaped, 'base64').toString('utf8');
    if (decoded.includes('BEGIN')) return decoded.trim();
  } catch {
    // Fall through to the explicit error below.
  }
  throw new Error(
    'GitHub App private key must be a PEM key, a base64-encoded PEM key, or use HACINGHUB_GITHUB_APP_PRIVATE_KEY_PATH (or GITHUB_APP_PRIVATE_KEY_PATH)',
  );
}

/** Defaults for this App (hacinghub): used when neither env form sets a value. */
const GITHUB_APP_DEFAULTS = { appId: '6101774', installationId: 190117065, slug: 'hacinghub' };

function loadGitHubAppConfig(): GitHubAppConfig | null {
  const privateKey = readGitHubAppPrivateKey();
  // No private key means the App is not configured; the client stays null.
  if (!privateKey) return null;
  const appId =
    pickEnv('HACINGHUB_GITHUB_APP_ID', 'GITHUB_APP_ID')?.value ?? GITHUB_APP_DEFAULTS.appId;
  if (!/^[0-9]+$/.test(appId)) {
    throw new Error('HACINGHUB_GITHUB_APP_ID (or GITHUB_APP_ID) must be the numeric GitHub App id');
  }
  const installationId =
    pickEnv('HACINGHUB_GITHUB_APP_INSTALLATION_ID', 'GITHUB_APP_INSTALLATION_ID')?.value ??
    String(GITHUB_APP_DEFAULTS.installationId);
  if (!/^[0-9]+$/.test(installationId) || Number(installationId) <= 0) {
    throw new Error(
      'HACINGHUB_GITHUB_APP_INSTALLATION_ID (or GITHUB_APP_INSTALLATION_ID) must be a positive integer',
    );
  }
  return {
    appId,
    privateKey,
    slug: process.env.HACINGHUB_GITHUB_APP_SLUG?.trim() || GITHUB_APP_DEFAULTS.slug,
    apiUrl: (process.env.HACINGHUB_GITHUB_API_URL?.trim() || 'https://api.github.com').replace(/\/$/, ''),
    installationId: Number(installationId),
    writeEnabled: ['1', 'true', 'yes'].includes(
      (process.env.HACINGHUB_GITHUB_APP_WRITE_ENABLED ?? '').toLowerCase(),
    ),
    allowAllUsers: ['1', 'true', 'yes'].includes(
      (process.env.HACINGHUB_GITHUB_APP_ALLOW_ALL_USERS ?? '').toLowerCase(),
    ),
  };
}

function loadHuggingFaceConfig(port: number): HuggingFaceOAuthConfig | null {
  const clientId = process.env.HACINGHUB_HF_CLIENT_ID?.trim();
  if (!clientId) return null;
  const publicUrl = process.env.HACINGHUB_PUBLIC_URL?.trim() || `http://localhost:${port}`;
  const callbackUrl =
    process.env.HACINGHUB_HF_CALLBACK_URL?.trim() ||
    new URL('/api/auth/huggingface/callback', publicUrl).toString();
  const callback = new URL(callbackUrl);
  if (callback.protocol !== 'http:' && callback.protocol !== 'https:') {
    throw new Error('HACINGHUB_HF_CALLBACK_URL must use http or https');
  }
  return {
    clientId,
    clientSecret: process.env.HACINGHUB_HF_CLIENT_SECRET?.trim() || null,
    callbackUrl: callback.toString(),
    scopes:
      process.env.HACINGHUB_HF_SCOPES?.trim() || 'openid profile email inference-api',
    authorizeUrl:
      process.env.HACINGHUB_HF_AUTHORIZE_URL?.trim() || 'https://huggingface.co/oauth/authorize',
    tokenUrl: process.env.HACINGHUB_HF_TOKEN_URL?.trim() || 'https://huggingface.co/oauth/token',
    userinfoUrl:
      process.env.HACINGHUB_HF_USERINFO_URL?.trim() || 'https://huggingface.co/oauth/userinfo',
  };
}

function loadTerminalConfig(): TerminalConfig {
  return {
    enabled: process.env.HACINGHUB_TERMINAL_ENABLED !== '0',
    shell: process.env.HACINGHUB_TERMINAL_SHELL?.trim() || (process.platform === 'win32' ? 'cmd.exe' : '/bin/sh'),
    timeoutMs: Math.min(
      120_000,
      Math.max(1000, Number(process.env.HACINGHUB_TERMINAL_TIMEOUT_MS ?? 20_000) || 20_000),
    ),
    maxOutputBytes: Math.min(
      1_000_000,
      Math.max(4000, Number(process.env.HACINGHUB_TERMINAL_MAX_OUTPUT_BYTES ?? 200_000) || 200_000),
    ),
    isolation: 'workspace-subprocess',
  };
}

export function loadConfig(): AppConfig {
  const isProduction = process.env.NODE_ENV === 'production';
  const dataDir = path.resolve(process.env.HACINGHUB_DATA_DIR ?? 'data');
  const secrets = ensureSecrets(dataDir);
  const key = Buffer.from(secrets.encryptionKey, 'base64');
  if (key.length !== 32) {
    throw new Error('HACINGHUB_ENCRYPTION_KEY must be 32 bytes encoded as base64');
  }
  if (isProduction && (!process.env.HACINGHUB_JWT_SECRET || !process.env.HACINGHUB_ENCRYPTION_KEY)) {
    throw new Error('Production requires HACINGHUB_JWT_SECRET and HACINGHUB_ENCRYPTION_KEY');
  }
  const port = Number(process.env.PORT ?? process.env.HACINGHUB_PORT ?? 12000);
  return {
    env: process.env.NODE_ENV ?? 'development',
    isProduction,
    host: process.env.HACINGHUB_HOST ?? '0.0.0.0',
    port,
    dataDir,
    dbPath: path.resolve(process.env.HACINGHUB_DB_PATH ?? path.join(dataDir, 'hacinghub.db')),
    webDist: path.resolve(process.env.HACINGHUB_WEB_DIST ?? 'apps/web/dist'),
    jwtSecret: secrets.jwtSecret,
    encryptionKey: key,
    aiWorkerUrl: process.env.HACINGHUB_AI_WORKER_URL ?? 'http://127.0.0.1:12100',
    policyEngineUrl: (() => {
      const raw = process.env.HACINGHUB_POLICY_ENGINE_URL;
      if (raw === undefined) return 'http://127.0.0.1:12300';
      if (raw === '' || raw === 'off' || raw === 'disabled') return null;
      return raw;
    })(),
    policyToken: process.env.HACINGHUB_POLICY_TOKEN ?? '',
    corsOrigins: (process.env.HACINGHUB_CORS_ORIGINS ?? 'http://localhost:12001,http://127.0.0.1:12001')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    github: loadGithubConfig(port),
    githubApp: loadGitHubAppConfig(),
    githubAppSlug: process.env.HACINGHUB_GITHUB_APP_SLUG?.trim() || 'hacinghub',
    huggingFace: loadHuggingFaceConfig(port),
    terminal: loadTerminalConfig(),
    logLevel: process.env.HACINGHUB_LOG_LEVEL ?? (isProduction ? 'info' : 'debug'),
    maxBodyBytes: Number(process.env.HACINGHUB_MAX_BODY_BYTES ?? 2_000_000),
    runWorkers: process.env.HACINGHUB_RUN_WORKERS !== '0',
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? 'hacinghub',
    firebaseJwksUrl: process.env.FIREBASE_JWKS_URL?.trim() ? process.env.FIREBASE_JWKS_URL : null,
  };
}
