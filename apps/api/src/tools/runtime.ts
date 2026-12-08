import type { AgentSpec, ApprovalView, ToolInvocationView, ToolView } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { ApprovalRow, ToolInvocationRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { newId, now, sha256, truncate } from '../lib/util.js';
import { getStoredSettings } from '../services/settings.js';
import type { TeamBoardSource } from '../services/teamBoard.js';
import { BUILTIN_TOOLS, TOOL_MAP, type ToolDefinition } from './builtin.js';
import { metrics } from '../metrics.js';

export interface ToolExecutionRequest {
  ctx: AppContext;
  userId: string;
  runId: string | null;
  source?: TeamBoardSource | null;
  agentKey: string | null;
  agent: AgentSpec;
  tool: string;
  args: Record<string, unknown>;
  toolCallsUsed: number;
  maxToolCalls: number;
}

export interface ToolExecutionResult {
  status: 'ok' | 'denied' | 'approval_required' | 'error' | 'unavailable';
  result?: string;
  error?: string;
  approvalId?: string;
  durationMs: number;
  decision: Record<string, unknown>;
}

export function directToolAgent(): AgentSpec {
  return {
    key: 'tool_test',
    name: 'Tool test',
    role: 'direct tool invocation',
    instructions: '',
    modelRecordId: '',
    tools: BUILTIN_TOOLS.map((tool) => tool.slug),
    permissionMode: 'user_defined',
    deniedTools: [],
    preApprovedTools: [],
    maxToolCalls: 10,
  };
}

export function listToolViews(ctx: AppContext, userId: string): ToolView[] {
  const settings = getStoredSettings(ctx.db, userId);
  const disabled = new Set(settings.disabledTools);
  return BUILTIN_TOOLS.map((tool) => ({
    slug: tool.slug,
    name: tool.name,
    category: tool.category,
    description: tool.description,
    sensitivity: tool.sensitivity,
    requiresApproval: tool.requiresApproval,
    enabled: !disabled.has(tool.slug),
    inputSchema: tool.inputSchema,
    execution: tool.execution,
  }));
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function baselineDecision(
  agent: AgentSpec,
  tool: ToolDefinition,
  enabled: boolean,
  hasApproval: boolean,
  toolCallsUsed: number,
  maxToolCalls: number,
): { allow: boolean; requiresApproval: boolean; reason: string; remainingCalls: number } {
  const remainingCalls = Math.max(0, maxToolCalls - toolCallsUsed);
  if (!enabled) return { allow: false, requiresApproval: false, reason: 'Tool is disabled in settings', remainingCalls };
  if (agent.deniedTools.includes(tool.slug)) {
    return { allow: false, requiresApproval: false, reason: 'Tool is explicitly denied for this agent', remainingCalls };
  }
  if (remainingCalls <= 0) {
    return { allow: false, requiresApproval: false, reason: 'Tool call budget exhausted', remainingCalls };
  }
  if (!agent.tools.includes(tool.slug)) {
    return { allow: false, requiresApproval: false, reason: 'Tool is not in the agent allowlist', remainingCalls };
  }
  const preApproved = agent.preApprovedTools.includes(tool.slug);
  const requiresApproval = tool.requiresApproval && !preApproved && !hasApproval;
  return {
    allow: true,
    requiresApproval,
    reason: requiresApproval
      ? 'Sensitive tool requires explicit approval'
      : preApproved
        ? 'Pre-approved for this agent'
        : 'Allowed by agent permission mode',
    remainingCalls,
  };
}

function findApproval(
  ctx: AppContext,
  userId: string,
  runId: string | null,
  agentKey: string | null,
  tool: string,
  argsHash: string,
): ApprovalRow | undefined {
  return ctx.db.get<ApprovalRow>(
    `SELECT * FROM approvals
     WHERE user_id = ? AND run_id IS ? AND agent_key IS ? AND tool = ? AND args_hash = ?
     ORDER BY CASE status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, created_at DESC
     LIMIT 1`,
    userId,
    runId,
    agentKey,
    tool,
    argsHash,
  );
}

function recordInvocation(
  ctx: AppContext,
  input: {
    userId: string;
    runId: string | null;
    agentKey: string | null;
    tool: string;
    args: Record<string, unknown>;
    status: string;
    result: string | null;
    error: string | null;
    durationMs: number;
    decision: Record<string, unknown>;
    approvalId: string | null;
  },
): string {
  const id = newId('tiv');
  ctx.db.run(
    `INSERT INTO tool_invocations
      (id, user_id, run_id, agent_key, tool, args, status, result, error, duration_ms, decision, approval_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.userId,
    input.runId,
    input.agentKey,
    input.tool,
    JSON.stringify(input.args),
    input.status,
    input.result,
    input.error,
    input.durationMs,
    JSON.stringify(input.decision),
    input.approvalId,
    now(),
  );
  return id;
}

export async function executeTool(request: ToolExecutionRequest): Promise<ToolExecutionResult> {
  const started = Date.now();
  const tool = TOOL_MAP.get(request.tool);
  if (!tool) {
    return {
      status: 'denied',
      error: `Unknown tool: ${request.tool}`,
      durationMs: 0,
      decision: { allow: false, reason: 'Unknown tool' },
    };
  }
  const settings = getStoredSettings(request.ctx.db, request.userId);
  const enabled = !settings.disabledTools.includes(tool.slug);
  const argsHash = sha256(stableStringify(request.args));
  const existing = findApproval(
    request.ctx,
    request.userId,
    request.runId,
    request.agentKey,
    tool.slug,
    argsHash,
  );
  const hasApproval = existing?.status === 'approved';

  const local = baselineDecision(
    request.agent,
    tool,
    enabled,
    hasApproval,
    request.toolCallsUsed,
    request.maxToolCalls,
  );

  const remote = await request.ctx.policy.evaluate({
    mode: request.agent.permissionMode,
    allowedTools: request.agent.tools,
    deniedTools: request.agent.deniedTools,
    preApprovedTools: request.agent.preApprovedTools,
    tool: {
      slug: tool.slug,
      sensitivity: tool.sensitivity,
      requiresApproval: tool.requiresApproval,
      enabled,
    },
    callCount: request.toolCallsUsed,
    maxCalls: request.maxToolCalls,
    hasApproval,
  });

  const allow = local.allow && (remote ? remote.allow : true);
  const requiresApproval = local.requiresApproval || (remote?.requiresApproval ?? false);
  const decision: Record<string, unknown> = {
    allow,
    requiresApproval,
    reason: remote?.reason ?? local.reason,
    engine: remote ? remote.engine : 'typescript-baseline',
    local,
    remote: remote ?? null,
  };

  if (!allow) {
    metrics.inc('hacinghub_tool_invocations_total', { tool: tool.slug, status: 'denied' });
    recordInvocation(request.ctx, {
      userId: request.userId,
      runId: request.runId,
      agentKey: request.agentKey,
      tool: tool.slug,
      args: request.args,
      status: 'denied',
      result: null,
      error: local.reason,
      durationMs: Date.now() - started,
      decision,
      approvalId: null,
    });
    audit(request.ctx.db, request.userId, 'tool.denied', 'tool', tool.slug, { runId: request.runId }, null);
    return { status: 'denied', error: local.reason, durationMs: Date.now() - started, decision };
  }

  if (requiresApproval) {
    let approval = existing;
    if (!approval || approval.status === 'denied' || approval.status === 'expired') {
      const approvalId = newId('apr');
      request.ctx.db.run(
        `INSERT INTO approvals
          (id, user_id, run_id, agent_key, tool, args_hash, args_preview, args, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        approvalId,
        request.userId,
        request.runId,
        request.agentKey,
        tool.slug,
        argsHash,
        truncate(JSON.stringify(request.args), 1000),
        JSON.stringify(request.args),
        now(),
      );
      approval = request.ctx.db.get<ApprovalRow>('SELECT * FROM approvals WHERE id = ?', approvalId);
    }
    if (!approval || approval.status !== 'approved') {
      const approvalId = approval?.id ?? null;
      metrics.inc('hacinghub_tool_invocations_total', { tool: tool.slug, status: 'approval_required' });
      recordInvocation(request.ctx, {
        userId: request.userId,
        runId: request.runId,
        agentKey: request.agentKey,
        tool: tool.slug,
        args: request.args,
        status: 'approval_required',
        result: null,
        error: 'Waiting for user approval',
        durationMs: Date.now() - started,
        decision,
        approvalId,
      });
      audit(request.ctx.db, request.userId, 'tool.approval_requested', 'tool', tool.slug, {
        runId: request.runId,
        approvalId,
      }, null);
      return {
        status: 'approval_required',
        error: 'Sensitive tool requires approval',
        approvalId: approvalId ?? undefined,
        durationMs: Date.now() - started,
        decision,
      };
    }
  }

  try {
    const timeoutMs = tool.handlerTimeoutMs ?? (tool.sensitivity === 'high' ? 20_000 : 15_000);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Tool ${tool.slug} timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    let value: string;
    try {
      value = await Promise.race([
        tool.handler({
          ctx: request.ctx,
          userId: request.userId,
          args: request.args,
          runId: request.runId,
          runSource: request.source ?? null,
          agentKey: request.agentKey,
        }),
        timeout,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    const result = truncate(value, 20_000);
    const durationMs = Date.now() - started;
    metrics.inc('hacinghub_tool_invocations_total', { tool: tool.slug, status: 'ok' });
    metrics.observe('hacinghub_tool_duration_ms', durationMs, { tool: tool.slug });
    recordInvocation(request.ctx, {
      userId: request.userId,
      runId: request.runId,
      agentKey: request.agentKey,
      tool: tool.slug,
      args: request.args,
      status: 'ok',
      result,
      error: null,
      durationMs,
      decision,
      approvalId: existing?.status === 'approved' ? existing.id : null,
    });
    audit(request.ctx.db, request.userId, 'tool.execute', 'tool', tool.slug, {
      runId: request.runId,
      agentKey: request.agentKey,
      durationMs,
    }, null);
    return { status: 'ok', result, durationMs, decision };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = tool.execution === 'python_worker' && /fetch|ECONNREFUSED|worker/i.test(message)
      ? 'unavailable'
      : 'error';
    metrics.inc('hacinghub_tool_invocations_total', { tool: tool.slug, status });
    recordInvocation(request.ctx, {
      userId: request.userId,
      runId: request.runId,
      agentKey: request.agentKey,
      tool: tool.slug,
      args: request.args,
      status,
      result: null,
      error: truncate(message, 1000),
      durationMs: Date.now() - started,
      decision,
      approvalId: null,
    });
    return { status, error: message, durationMs: Date.now() - started, decision };
  }
}

export function toToolInvocationView(row: ToolInvocationRow): ToolInvocationView {
  return {
    id: row.id,
    runId: row.run_id,
    agentKey: row.agent_key,
    tool: row.tool,
    args: JSON.parse(row.args) as Record<string, unknown>,
    status: row.status,
    result: row.result,
    error: row.error,
    durationMs: row.duration_ms,
    decision: row.decision ? (JSON.parse(row.decision) as Record<string, unknown>) : null,
    approvalId: row.approval_id,
    createdAt: row.created_at,
  };
}

export function toApprovalView(row: ApprovalRow): ApprovalView {
  return {
    id: row.id,
    runId: row.run_id,
    agentKey: row.agent_key,
    tool: row.tool,
    argsPreview: row.args_preview,
    status: row.status as ApprovalView['status'],
    reason: row.reason,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

export interface ApprovalDecisionResult {
  approval: ApprovalView;
  /** True when the approval was already decided before this call; nothing was re-decided or re-executed. */
  alreadyDecided?: boolean;
  execution?: ToolExecutionResult;
}

export async function decideApproval(
  ctx: AppContext,
  userId: string,
  approvalId: string,
  decision: 'approved' | 'denied',
  reason: string | null,
): Promise<ApprovalDecisionResult> {
  const row = ctx.db.get<ApprovalRow>(
    'SELECT * FROM approvals WHERE id = ? AND user_id = ?',
    approvalId,
    userId,
  );
  if (!row) throw new Error('Approval not found');
  if (row.status !== 'pending') return { approval: toApprovalView(row), alreadyDecided: true };
  const decidedAt = now();
  ctx.db.run(
    'UPDATE approvals SET status = ?, reason = ?, decided_at = ? WHERE id = ?',
    decision,
    reason,
    decidedAt,
    approvalId,
  );
  audit(ctx.db, userId, `tool.approval_${decision}`, 'approval', approvalId, { tool: row.tool }, null);
  const approval = toApprovalView({ ...row, status: decision, reason, decided_at: decidedAt });
  if (decision !== 'approved' || row.run_id !== null || row.agent_key !== 'tool_test' || !row.args) {
    return { approval };
  }
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(row.args) as Record<string, unknown>;
  } catch {
    return { approval };
  }
  const execution = await executeTool({
    ctx,
    userId,
    runId: null,
    agentKey: 'tool_test',
    agent: directToolAgent(),
    tool: row.tool,
    args,
    toolCallsUsed: 0,
    maxToolCalls: 10,
  });
  return { approval, execution };
}

