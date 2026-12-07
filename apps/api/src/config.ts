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
  logLevel: string;
  maxBodyBytes: number;
  runWorkers: boolean;
  firebaseProjectId: string;
  /** Test-only override for the JWKS endpoint used to verify Firebase ID tokens. */
  firebaseJwksUrl: string | null;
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
  return {
    env: process.env.NODE_ENV ?? 'development',
    isProduction,
    host: process.env.HACINGHUB_HOST ?? '0.0.0.0',
    port: Number(process.env.PORT ?? process.env.HACINGHUB_PORT ?? 12000),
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
    logLevel: process.env.HACINGHUB_LOG_LEVEL ?? (isProduction ? 'info' : 'debug'),
    maxBodyBytes: Number(process.env.HACINGHUB_MAX_BODY_BYTES ?? 2_000_000),
    runWorkers: process.env.HACINGHUB_RUN_WORKERS !== '0',
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? 'hacinghub',
    firebaseJwksUrl: process.env.FIREBASE_JWKS_URL?.trim() ? process.env.FIREBASE_JWKS_URL : null,
  };
}
