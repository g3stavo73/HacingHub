import type { AppConfig } from './config.js';
import type { Database } from './db/database.js';
import { AuthService } from './auth.js';
import { CredentialVault } from './security/crypto.js';
import { TokenService } from './security/tokens.js';
import { EventBus } from './engine/events.js';
import { AiWorkerClient } from './services/aiWorker.js';
import { PolicyClient } from './services/policy.js';
import { GitHubOAuthClient } from './services/github.js';
import { GitHubAppClient } from './services/githubApp.js';
import { HuggingFaceOAuthClient } from './services/huggingFace.js';

export interface AppContext {
  config: AppConfig;
  db: Database;
  vault: CredentialVault;
  tokens: TokenService;
  auth: AuthService;
  bus: EventBus;
  aiWorker: AiWorkerClient;
  policy: PolicyClient;
  github: GitHubOAuthClient | null;
  githubApp: GitHubAppClient | null;
  huggingFace: HuggingFaceOAuthClient | null;
}

export function createContext(config: AppConfig, db: Database): AppContext {
  const vault = new CredentialVault(config.encryptionKey);
  const tokens = new TokenService(config.jwtSecret);
  return {
    config,
    db,
    vault,
    tokens,
    auth: new AuthService(db, tokens),
    bus: new EventBus(),
    aiWorker: new AiWorkerClient(config.aiWorkerUrl),
    policy: new PolicyClient(config.policyEngineUrl, config.policyToken),
    github: config.github ? new GitHubOAuthClient(config.github) : null,
    githubApp: config.githubApp ? new GitHubAppClient(config.githubApp) : null,
    huggingFace: config.huggingFace ? new HuggingFaceOAuthClient(config.huggingFace) : null,
  };
}
