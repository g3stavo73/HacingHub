import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

export const idSchema = z.string().min(1).max(64);
export const isoDateSchema = z.string().datetime();

export const roleSchema = z.enum(['admin', 'user']);
export type Role = z.infer<typeof roleSchema>;

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(10).max(200),
  name: z.string().min(1).max(80),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const githubStartSchema = z.object({
  redirect: z.string().url().max(2048).optional(),
  binding: z.string().min(20).max(200),
});
export type GithubStartInput = z.infer<typeof githubStartSchema>;

export const githubExchangeSchema = z.object({
  code: z.string().min(20).max(256),
  binding: z.string().min(20).max(200),
});
export type GithubExchangeInput = z.infer<typeof githubExchangeSchema>;

/** Firebase ID token exchanged for a HacingHub session. */
export const firebaseLoginSchema = z.object({
  idToken: z.string().min(1).max(8192),
});
export type FirebaseLoginInput = z.infer<typeof firebaseLoginSchema>;

export const firebaseProviderSchema = z.enum(['google', 'microsoft', 'github']);
export type FirebaseProvider = z.infer<typeof firebaseProviderSchema>;

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
  githubLogin: string | null;
  huggingFaceLogin: string | null;
}

export interface AuthSession {
  token: string;
  user: PublicUser;
  expiresAt: string;
}

export interface AuthProvidersView {
  password: { enabled: boolean };
  github: { enabled: boolean };
  huggingface: { enabled: boolean };
}

export interface ApiKeyView {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/* ------------------------------------------------------------------ */
/* Providers & models                                                  */
/* ------------------------------------------------------------------ */

export const providerKindSchema = z.enum([
  'openai',
  'anthropic',
  'gemini',
  'huggingface',
  'groq',
  'mistral',
  'deepseek',
  'openrouter',
  'xai',
  'together',
  'fireworks',
  'perplexity',
  'qwen',
  'moonshot',
  'cerebras',
  'cohere',
  'ollama',
  'compatible',
  'mock',
  'external',
]);
export type ProviderKind = z.infer<typeof providerKindSchema>;

export const providerAuthMethodSchema = z.enum(['api_key', 'oauth', 'none']);
export type ProviderAuthMethod = z.infer<typeof providerAuthMethodSchema>;

export const providerInputSchema = z.object({
  name: z.string().min(1).max(80),
  kind: providerKindSchema,
  baseUrl: z.string().url().max(500).optional(),
  apiKey: z.string().max(4000).optional(),
  organization: z.string().max(200).optional(),
  headers: z.record(z.string().max(200), z.string().max(2000)).optional(),
  config: z.record(z.unknown()).optional(),
  authMethod: providerAuthMethodSchema.optional(),
  enabled: z.boolean().optional(),
});
export type ProviderInput = z.infer<typeof providerInputSchema>;

export interface ProviderView {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string | null;
  organization: string | null;
  headers: Record<string, string>;
  config: Record<string, unknown>;
  enabled: boolean;
  authMethod: ProviderAuthMethod;
  accountLabel: string | null;
  credentialExpiresAt: string | null;
  hasCredential: boolean;
  credentialHint: string | null;
  createdAt: string;
  updatedAt: string;
  modelCount: number;
}

export interface ProviderCapabilitiesView {
  huggingfaceOAuth: { enabled: boolean; authorizeUrl: string | null };
}

export const providerOAuthStartSchema = z.object({
  redirect: z.string().url().max(2048).optional(),
});
export type ProviderOAuthStartInput = z.infer<typeof providerOAuthStartSchema>;


export const capabilitySchema = z.enum([
  'streaming',
  'tools',
  'vision',
  'json',
  'reasoning',
]);
export type Capability = z.infer<typeof capabilitySchema>;

export const modelInputSchema = z.object({
  providerId: idSchema,
  modelId: z.string().min(1).max(200),
  displayName: z.string().min(1).max(120),
  contextWindow: z.number().int().min(0).max(100_000_000).default(0),
  maxOutputTokens: z.number().int().min(0).max(10_000_000).default(0),
  inputPricePerMTok: z.number().min(0).max(1_000_000).default(0),
  outputPricePerMTok: z.number().min(0).max(1_000_000).default(0),
  capabilities: z.array(capabilitySchema).default(['streaming']),
  enabled: z.boolean().default(true),
  metadata: z.record(z.unknown()).optional(),
});
export type ModelInput = z.infer<typeof modelInputSchema>;

export interface ModelView {
  id: string;
  providerId: string;
  providerName: string;
  providerKind: ProviderKind;
  modelId: string;
  displayName: string;
  contextWindow: number;
  maxOutputTokens: number;
  inputPricePerMTok: number;
  outputPricePerMTok: number;
  capabilities: Capability[];
  enabled: boolean;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DiscoveredModel {
  modelId: string;
  displayName: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  capabilities?: Capability[];
  metadata?: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

export const chatRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);
export type ChatRole = z.infer<typeof chatRoleSchema>;

export interface ChatMessage {
  role: ChatRole;
  content: string;
  name?: string;
}

export const chatParamsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().min(0).max(1).optional(),
  maxTokens: z.number().int().min(1).max(1_000_000).optional(),
  stop: z.array(z.string().max(200)).max(8).optional(),
});
export type ChatParams = z.infer<typeof chatParamsSchema>;

/**
 * Project folder name inside the user's workspace
 * (`<dataDir>/workspace/<userId>/projects/<slug>`). Slugs are restricted to
 * letters, numbers, dash and underscore so a conversation can never name a
 * path that escapes the workspace.
 */
export const projectSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, dash or underscore');

export const conversationInputSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  modelRecordId: idSchema.optional(),
  systemPrompt: z.string().max(50_000).optional(),
  params: chatParamsSchema.optional(),
  pinned: z.boolean().optional(),
  project: projectSlugSchema.nullable().optional(),
});
export type ConversationInput = z.infer<typeof conversationInputSchema>;

export const conversationPatchSchema = conversationInputSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type ConversationPatch = z.infer<typeof conversationPatchSchema>;

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface MessageView {
  id: string;
  conversationId: string;
  role: ChatRole;
  content: string;
  /**
   * Real reasoning the model emitted before the answer (Anthropic thinking
   * blocks, OpenAI-compatible `reasoning_content`, Gemini thought parts).
   * Null when the provider/model emitted none — never invented.
   */
  reasoning: string | null;
  model: string | null;
  modelName: string | null;
  provider: string | null;
  providerKind: ProviderKind | null;
  usage: Usage | null;
  usageEstimated: boolean;
  costUsd: number | null;
  latencyMs: number | null;
  error: string | null;
  createdAt: string;
}

export interface ConversationView {
  id: string;
  title: string;
  modelRecordId: string | null;
  model: ModelView | null;
  systemPrompt: string;
  params: ChatParams;
  pinned: boolean;
  archived: boolean;
  /** Project folder under the user's workspace, or null for the workspace root. */
  project: string | null;
  messageCount: number;
  totalCostUsd: number;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetail extends ConversationView {
  messages: MessageView[];
}

export const sendMessageSchema = z.object({
  content: z.string().min(1).max(400_000),
  modelRecordId: idSchema.optional(),
  params: chatParamsSchema.optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

/* ------------------------------------------------------------------ */
/* Comparison                                                          */
/* ------------------------------------------------------------------ */

export const comparisonInputSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  prompt: z.string().min(1).max(100_000),
  systemPrompt: z.string().max(50_000).optional(),
  modelRecordIds: z.array(idSchema).min(1).max(12),
  params: chatParamsSchema.optional(),
});
export type ComparisonInput = z.infer<typeof comparisonInputSchema>;

export type ComparisonStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
export type ResponseStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface EvaluationMetric {
  key: string;
  label: string;
  value: number;
  unit: string;
  higherIsBetter: boolean;
}

export interface ResponseEvaluation {
  metrics: EvaluationMetric[];
  summary: string;
  evaluator: string;
  computedAt: string;
}

export interface ComparisonResponseView {
  id: string;
  comparisonId: string;
  modelRecordId: string;
  providerName: string;
  modelName: string;
  providerKind: ProviderKind;
  status: ResponseStatus;
  content: string;
  usage: Usage | null;
  usageEstimated: boolean;
  latencyMs: number | null;
  ttftMs: number | null;
  costUsd: number | null;
  finishReason: string | null;
  error: string | null;
  rating: number | null;
  evaluation: ResponseEvaluation | null;
  createdAt: string;
}

export interface ComparisonView {
  id: string;
  title: string;
  prompt: string;
  systemPrompt: string;
  params: ChatParams;
  status: ComparisonStatus;
  responses: ComparisonResponseView[];
  createdAt: string;
  completedAt: string | null;
}

export const ratingSchema = z.object({ rating: z.number().int().min(1).max(5) });

/* ------------------------------------------------------------------ */
/* Agents & orchestration                                              */
/* ------------------------------------------------------------------ */

export const toolPermissionModeSchema = z.enum(['user_defined', 'agent_decides', 'hybrid']);
export type ToolPermissionMode = z.infer<typeof toolPermissionModeSchema>;

export const agentSpecSchema = z.object({
  key: z.string().min(1).max(60).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().min(1).max(80),
  role: z.string().max(200).default(''),
  instructions: z.string().max(50_000).default(''),
  modelRecordId: idSchema,
  tools: z.array(z.string().max(60)).max(64).default(['terminal_exec']),
  permissionMode: toolPermissionModeSchema.default('user_defined'),
  deniedTools: z.array(z.string().max(60)).max(64).default([]),
  preApprovedTools: z.array(z.string().max(60)).max(64).default([]),
  maxToolCalls: z.number().int().min(0).max(100).default(8),
});
export type AgentSpec = z.infer<typeof agentSpecSchema>;

export const orchestrationStrategySchema = z.enum([
  'sequential',
  'parallel',
  'coordinator',
  'collaborative',
  'review',
]);
export type OrchestrationStrategy = z.infer<typeof orchestrationStrategySchema>;

export const runLimitsSchema = z.object({
  maxSteps: z.number().int().min(1).max(200).default(24),
  maxTokens: z.number().int().min(0).max(10_000_000).default(400_000),
  timeoutMs: z.number().int().min(1000).max(3_600_000).default(600_000),
  maxToolCalls: z.number().int().min(0).max(500).default(60),
  retries: z.number().int().min(0).max(5).default(1),
});
export type RunLimits = z.infer<typeof runLimitsSchema>;

export const orchestrationInputSchema = z.object({
  objective: z.string().min(1).max(100_000),
  strategy: orchestrationStrategySchema.default('sequential'),
  agents: z.array(agentSpecSchema).min(1).max(12),
  limits: runLimitsSchema.default({}),
  reviewAgentKey: z.string().max(60).optional(),
  metadata: z.record(z.unknown()).optional(),
});
export type OrchestrationInput = z.infer<typeof orchestrationInputSchema>;

export type RunStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'succeeded'
  | 'failed'
  | 'cancelled';
export type TaskStatus =
  | 'pending'
  | 'running'
  | 'waiting_approval'
  | 'succeeded'
  | 'failed'
  | 'skipped'
  | 'cancelled';

export interface TaskView {
  id: string;
  agentKey: string;
  agentName: string;
  title: string;
  instruction: string;
  status: TaskStatus;
  attempts: number;
  output: string | null;
  error: string | null;
  usage: Usage | null;
  dependsOn: string[];
  startedAt: string | null;
  finishedAt: string | null;
}

export interface RunEventView {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface AgentMessageView {
  id: string;
  fromAgent: string;
  toAgent: string | null;
  kind: string;
  content: string;
  createdAt: string;
}

export const teamBoardKindSchema = z.enum([
  'status',
  'finding',
  'question',
  'answer',
  'claim',
  'artifact',
  'review',
  'note',
]);
export type TeamBoardKind = z.infer<typeof teamBoardKindSchema>;

export interface TeamBoardEntryView {
  id: string;
  agentKey: string;
  kind: TeamBoardKind;
  subject: string;
  content: string;
  createdAt: string;
}

export interface OrchestrationRunView {
  id: string;
  objective: string;
  strategy: OrchestrationStrategy;
  status: RunStatus;
  agents: AgentSpec[];
  limits: RunLimits;
  tasks: TaskView[];
  messages: AgentMessageView[];
  board: TeamBoardEntryView[];
  result: string | null;
  error: string | null;
  usage: Usage;
  costUsd: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Customized agent systems                                            */
/* ------------------------------------------------------------------ */

export const agentEdgeSchema = z.object({
  from: z.string().min(1).max(60),
  to: z.string().min(1).max(60),
  kind: z.enum(['delegate', 'review', 'inform']).default('delegate'),
});
export type AgentEdge = z.infer<typeof agentEdgeSchema>;

export const agentSystemConfigSchema = z.object({
  topology: z.enum(['custom', 'centralized', 'decentralized', 'hierarchical']).default('custom'),
  entryAgentKey: z.string().min(1).max(60),
  agents: z.array(agentSpecSchema).min(1).max(16),
  edges: z.array(agentEdgeSchema).max(64).default([]),
  limits: runLimitsSchema.default({}),
  maxHops: z.number().int().min(1).max(50).default(12),
  completionCondition: z.string().max(2000).default(''),
  failurePolicy: z.enum(['abort', 'continue', 'retry']).default('abort'),
  review: z
    .object({
      enabled: z.boolean().default(false),
      reviewerKey: z.string().max(60).optional(),
      maxRounds: z.number().int().min(1).max(5).default(1),
    })
    .default({ enabled: false, maxRounds: 1 }),
});
export type AgentSystemConfig = z.infer<typeof agentSystemConfigSchema>;

export const agentSystemInputSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
  config: agentSystemConfigSchema,
});
export type AgentSystemInput = z.infer<typeof agentSystemInputSchema>;

export interface AgentSystemView {
  id: string;
  name: string;
  description: string;
  config: AgentSystemConfig;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStepView {
  id: string;
  agentKey: string;
  agentName: string;
  hop: number;
  status: string;
  input: string;
  output: string | null;
  usage: Usage | null;
  toolCalls: string[];
  startedAt: string | null;
  finishedAt: string | null;
}

export interface AgentSystemRunView {
  id: string;
  systemId: string;
  systemName: string;
  objective: string;
  status: RunStatus;
  config: AgentSystemConfig;
  steps: AgentStepView[];
  messages: AgentMessageView[];
  board: TeamBoardEntryView[];
  result: string | null;
  error: string | null;
  usage: Usage;
  costUsd: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Tools                                                               */
/* ------------------------------------------------------------------ */

export type ToolSensitivity = 'low' | 'medium' | 'high';

export interface ToolView {
  slug: string;
  name: string;
  category: string;
  description: string;
  sensitivity: ToolSensitivity;
  requiresApproval: boolean;
  enabled: boolean;
  inputSchema: Record<string, unknown>;
  execution: 'in_process' | 'python_worker' | 'network';
}

export interface ToolInvocationView {
  id: string;
  runId: string | null;
  agentKey: string | null;
  tool: string;
  args: Record<string, unknown>;
  status: string;
  result: string | null;
  error: string | null;
  durationMs: number | null;
  decision: Record<string, unknown> | null;
  approvalId: string | null;
  createdAt: string;
}

export interface ApprovalView {
  id: string;
  runId: string | null;
  agentKey: string | null;
  tool: string;
  argsPreview: string;
  status: 'pending' | 'approved' | 'denied' | 'expired';
  reason: string | null;
  createdAt: string;
  decidedAt: string | null;
}

/* ------------------------------------------------------------------ */
/* AI integrations                                                     */
/* ------------------------------------------------------------------ */

export const integrationKindSchema = z.enum(['http', 'mcp', 'cli', 'agent', 'gateway']);
export type IntegrationKind = z.infer<typeof integrationKindSchema>;

export const integrationAuthTypeSchema = z.enum(['none', 'bearer', 'api_key', 'basic']);
export type IntegrationAuthType = z.infer<typeof integrationAuthTypeSchema>;

export const integrationOperationSchema = z.object({
  name: z.string().min(1).max(80).regex(/^[a-zA-Z0-9_.:-]+$/),
  description: z.string().max(500).default(''),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('POST'),
  path: z.string().max(500).default(''),
  command: z.string().max(2000).default(''),
  tool: z.string().max(200).default(''),
});
export type IntegrationOperation = z.infer<typeof integrationOperationSchema>;

export const integrationInputSchema = z.object({
  name: z.string().min(1).max(120),
  kind: integrationKindSchema,
  category: z.string().min(1).max(60).default('custom'),
  description: z.string().max(2000).default(''),
  baseUrl: z.string().url().max(1000).optional(),
  authType: integrationAuthTypeSchema.default('none'),
  authHeader: z.string().max(120).optional(),
  apiKey: z.string().max(8000).optional(),
  username: z.string().max(200).optional(),
  password: z.string().max(4000).optional(),
  headers: z.record(z.string().max(200), z.string().max(2000)).optional(),
  operations: z.array(integrationOperationSchema).max(100).default([]),
  config: z.record(z.unknown()).optional(),
  enabled: z.boolean().optional(),
});
export type IntegrationInput = z.infer<typeof integrationInputSchema>;

export interface IntegrationView {
  id: string;
  name: string;
  kind: IntegrationKind;
  category: string;
  description: string;
  baseUrl: string | null;
  authType: IntegrationAuthType;
  authHeader: string | null;
  headers: Record<string, string>;
  operations: IntegrationOperation[];
  config: Record<string, unknown>;
  enabled: boolean;
  hasCredential: boolean;
  credentialHint: string | null;
  lastStatus: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationRunView {
  id: string;
  integrationId: string;
  integrationName: string;
  operation: string;
  status: 'ok' | 'failed' | 'timeout' | 'denied';
  exitCode: number | null;
  output: string;
  error: string | null;
  durationMs: number;
  createdAt: string;
}

export interface CliToolView {
  command: string;
  available: boolean;
  version: string | null;
  path: string | null;
  purpose: string;
}

/* ------------------------------------------------------------------ */
/* Agent terminal                                                      */
/* ------------------------------------------------------------------ */

export interface TerminalSessionView {
  id: string;
  name: string;
  cwd: string;
  status: string;
  commandCount: number;
  lastExitCode: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TerminalCommandView {
  id: string;
  sessionId: string;
  command: string;
  cwd: string;
  status: 'ok' | 'failed' | 'timeout' | 'denied';
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  createdAt: string;
}

export const terminalExecSchema = z.object({
  command: z.string().min(1).max(8000),
  timeoutMs: z.number().int().min(1000).max(60_000).optional(),
});
export type TerminalExecInput = z.infer<typeof terminalExecSchema>;

/* ------------------------------------------------------------------ */
/* Usage & settings                                                    */
/* ------------------------------------------------------------------ */

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  requests: number;
  bySource: Array<{ source: string; requests: number; tokens: number; costUsd: number }>;
  byModel: Array<{ model: string; provider: string; requests: number; tokens: number; costUsd: number }>;
}

export interface UsagePoint {
  bucket: string;
  requests: number;
  tokens: number;
  costUsd: number;
}

export interface SettingsView {
  theme: 'dark' | 'light' | 'system';
  defaultModelRecordId: string | null;
  webSearch: {
    kind: 'none' | 'tavily' | 'searxng';
    url: string;
    hasKey: boolean;
  };
  retentionDays: number;
  /** Stored team-working rules; empty means the built-in rules apply. */
  teamInstructions: string;
  terminalThinking: TerminalThinkingSettings;
}

/**
 * Built-in rules for agents working as a team. Applied whenever the stored
 * teamInstructions are empty; the web settings editor shows this text so
 * the user can edit it rather than starting from a blank box.
 */
export const DEFAULT_TEAM_INSTRUCTIONS = [
  'When you work as part of a team of agents, follow these rules:',
  '- Respect role boundaries: do only the work assigned to you; do not take over a teammate\u2019s subtask.',
  '- Take turns: build on what teammates already produced instead of starting over.',
  '- Do not correct a teammate\u2019s work unless it is wrong in a way that blocks your own task. If you spot a possible mistake, flag it and explain why instead of silently fixing it.',
  '- Do not redo or overwrite a teammate\u2019s output without cause. If you must change it, say what you changed and why.',
  '- Respect ownership: the agent assigned to a subtask owns its result. Ask or delegate back instead of silently overwriting it.',
  '- If you disagree with a teammate, say so with reasons and let the coordinator (or the user) decide. Do not fight over the same file or answer across turns.',
].join('\n');

/** Terminal thinking loop: reason first, run the terminal, then reason again. */
export const terminalThinkingSchema = z.object({
  enabled: z.boolean().default(true),
  requireInvestigation: z.boolean().default(true),
});
export type TerminalThinkingSettings = z.infer<typeof terminalThinkingSchema>;

export const settingsPatchSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  defaultModelRecordId: idSchema.nullable().optional(),
  webSearch: z
    .object({
      kind: z.enum(['none', 'tavily', 'searxng']),
      url: z.string().max(500).optional(),
      apiKey: z.string().max(4000).optional(),
    })
    .optional(),
  retentionDays: z.number().int().min(1).max(3650).optional(),
  teamInstructions: z.string().max(50_000).optional(),
  terminalThinking: terminalThinkingSchema.partial().optional(),
});
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

/* ------------------------------------------------------------------ */
/* SSE event envelope                                                  */
/* ------------------------------------------------------------------ */

export interface StreamEvent<T = Record<string, unknown>> {
  event: string;
  data: T;
}

export type ChatStreamEvent =
  | { event: 'start'; data: { messageId: string; model: string; modelName?: string; provider: string; providerKind?: ProviderKind } }
  | { event: 'reasoning'; data: { text: string } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'usage'; data: { usage: Usage; costUsd: number; latencyMs: number } }
  | { event: 'done'; data: { message: MessageView } }
  | { event: 'error'; data: { message: string; code: string } };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function emptyUsage(): Usage {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
}

export function defaultRunLimits(): RunLimits {
  return { maxSteps: 24, maxTokens: 400_000, timeoutMs: 600_000, maxToolCalls: 60, retries: 1 };
}

export function emptyAgentSystemConfig(): AgentSystemConfig {
  return {
    topology: 'custom',
    entryAgentKey: '',
    agents: [],
    edges: [],
    limits: defaultRunLimits(),
    maxHops: 12,
    completionCondition: '',
    failurePolicy: 'abort',
    review: { enabled: false, maxRounds: 1 },
  };
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

export function computeCost(
  usage: Usage,
  inputPricePerMTok: number,
  outputPricePerMTok: number,
): number {
  return (
    (usage.inputTokens / 1_000_000) * inputPricePerMTok +
    (usage.outputTokens / 1_000_000) * outputPricePerMTok
  );
}

/** Rough token estimate used only when a provider returns no usage data. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}
