export interface UserRow {
  id: string;
  email: string;
  name: string;
  /** NULL for social-only accounts created through Firebase; they cannot sign in with a password. */
  password_hash: string | null;
  role: string;
  created_at: string;
  github_id: string | null;
  github_login: string | null;
  huggingface_login: string | null;
  avatar_url: string | null;
}

export interface OAuthIdentityRow {
  id: string;
  user_id: string;
  provider: string;
  provider_user_id: string;
  email: string | null;
  created_at: string;
}

export interface ProviderRow {
  id: string;
  user_id: string;
  name: string;
  kind: string;
  base_url: string | null;
  credential: string | null;
  organization: string | null;
  headers: string;
  config: string;
  enabled: number;
  auth_method: string;
  account_label: string | null;
  credential_expires_at: string | null;
  credential_refresh: string | null;
  created_at: string;
  updated_at: string;
}

export interface ModelRow {
  id: string;
  user_id: string;
  provider_id: string;
  model_id: string;
  display_name: string;
  context_window: number;
  max_output_tokens: number;
  input_price_per_mtok: number;
  output_price_per_mtok: number;
  capabilities: string;
  enabled: number;
  metadata: string;
  created_at: string;
  provider_name?: string;
  provider_kind?: string;
}

export interface ConversationRow {
  id: string;
  user_id: string;
  title: string;
  model_record_id: string | null;
  system_prompt: string;
  params: string;
  pinned: number;
  archived: number;
  project_slug: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  reasoning: string | null;
  model: string | null;
  model_name: string | null;
  provider: string | null;
  provider_kind: string | null;
  usage: string | null;
  usage_estimated: number;
  cost_usd: number | null;
  latency_ms: number | null;
  error: string | null;
  created_at: string;
}

export interface ComparisonRow {
  id: string;
  user_id: string;
  title: string;
  prompt: string;
  system_prompt: string;
  params: string;
  status: string;
  created_at: string;
  completed_at: string | null;
}

export interface ComparisonResponseRow {
  id: string;
  comparison_id: string;
  model_record_id: string;
  provider_name: string;
  model_name: string;
  provider_kind: string;
  status: string;
  content: string;
  usage: string | null;
  usage_estimated: number;
  latency_ms: number | null;
  ttft_ms: number | null;
  cost_usd: number | null;
  finish_reason: string | null;
  error: string | null;
  rating: number | null;
  evaluation: string | null;
  created_at: string;
}

export interface OrchestrationRunRow {
  id: string;
  user_id: string;
  objective: string;
  strategy: string;
  review_agent_key: string | null;
  status: string;
  agents: string;
  limits: string;
  result: string | null;
  error: string | null;
  usage: string | null;
  cost_usd: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface OrchestrationTaskRow {
  id: string;
  run_id: string;
  agent_key: string;
  agent_name: string;
  title: string;
  instruction: string;
  status: string;
  attempts: number;
  output: string | null;
  error: string | null;
  usage: string | null;
  depends_on: string;
  position: number;
  started_at: string | null;
  finished_at: string | null;
}

export interface TeamBoardEntryRow {
  id: string;
  user_id: string;
  source: string;
  run_id: string;
  agent_key: string;
  kind: string;
  subject: string;
  content: string;
  created_at: string;
}

export interface AgentSystemRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  config: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface AgentSystemRunRow {
  id: string;
  system_id: string;
  user_id: string;
  system_name: string;
  objective: string;
  status: string;
  config: string;
  result: string | null;
  error: string | null;
  usage: string | null;
  cost_usd: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface AgentStepRow {
  id: string;
  run_id: string;
  agent_key: string;
  agent_name: string;
  hop: number;
  status: string;
  input: string;
  output: string | null;
  usage: string | null;
  tool_calls: string;
  position: number;
  started_at: string | null;
  finished_at: string | null;
}

export interface ToolInvocationRow {
  id: string;
  user_id: string;
  run_id: string | null;
  agent_key: string | null;
  tool: string;
  args: string;
  status: string;
  result: string | null;
  error: string | null;
  duration_ms: number | null;
  decision: string | null;
  approval_id: string | null;
  created_at: string;
}

export interface ApprovalRow {
  id: string;
  user_id: string;
  run_id: string | null;
  agent_key: string | null;
  tool: string;
  args_hash: string;
  args_preview: string;
  args: string | null;
  status: string;
  reason: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface UsageRow {
  id: string;
  user_id: string;
  provider_id: string | null;
  model_record_id: string | null;
  provider_name: string | null;
  model_name: string | null;
  source: string;
  source_id: string | null;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  cost_usd: number | null;
  latency_ms: number | null;
  created_at: string;
}

export interface ProviderOAuthStateRow {
  state_hash: string;
  user_id: string;
  provider: string;
  redirect: string;
  code_verifier: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

export interface IntegrationRow {
  id: string;
  user_id: string;
  name: string;
  kind: string;
  category: string;
  description: string;
  base_url: string | null;
  auth_type: string;
  auth_header: string | null;
  credential: string | null;
  headers: string;
  operations: string;
  config: string;
  enabled: number;
  last_status: string | null;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IntegrationRunRow {
  id: string;
  user_id: string;
  integration_id: string;
  integration_name: string;
  operation: string;
  status: string;
  exit_code: number | null;
  output: string;
  error: string | null;
  duration_ms: number;
  created_at: string;
}

export interface TerminalSessionRow {
  id: string;
  user_id: string;
  name: string;
  cwd: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface TerminalCommandRow {
  id: string;
  user_id: string;
  session_id: string;
  command: string;
  cwd: string;
  status: string;
  exit_code: number | null;
  stdout: string;
  stderr: string;
  duration_ms: number;
  created_at: string;
}

/**
 * One entry in a per-conversation context store file
 * (`<dataDir>/conversations/<userId>/<conversationId>/context-NNNN.sqlite`).
 * `seq` orders entries inside a single segment file; `estimated_tokens` is
 * the chars/4 estimate for that entry's content (see
 * services/conversationContext.ts).
 */
export interface ConversationContextEntryRow {
  id: string;
  seq: number;
  role: string;
  content: string;
  estimated_tokens: number;
  created_at: string;
}
