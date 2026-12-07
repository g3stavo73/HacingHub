import type { ApprovalView, ToolInvocationView, ToolView } from '@hacinghub/shared';
import { flagBool, flagFalse, flagList, flagNumber, flagString, parseKeyValuePairs, requireFlag } from '../args.js';
import {
  color,
  formatDuration,
  line,
  printJson,
  printTable,
  statusColor,
  timeAgo,
  truncate,
} from '../format.js';
import { parseJsonInput } from '../util.js';
import type { CommandContext } from './context.js';

interface ToolInvokeResult {
  status: string;
  result?: string;
  error?: string;
  approvalId?: string;
  durationMs: number;
  decision: Record<string, unknown>;
}

export async function toolsCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action === 'list') return listTools(ctx);
  if (action === 'show') return showTool(ctx);
  if (action === 'invoke' || action === 'run') return invokeTool(ctx);
  if (action === 'invocations') return listInvocations(ctx);
  if (action === 'approvals') return listApprovals(ctx);
  if (action === 'approve' || action === 'deny') return decideApproval(ctx, action === 'approve');
  if (action === 'enable' || action === 'disable') return toggleTool(ctx, action === 'enable');
  throw new Error(`Unknown tools action: ${action}`);
}

async function listTools(ctx: CommandContext): Promise<void> {
  const tools = await ctx.client.request<ToolView[]>('GET', '/tools');
  const category = flagString(ctx.flags, 'category');
  const filtered = category ? tools.filter((tool) => tool.category.toLowerCase() === category.toLowerCase()) : tools;
  if (ctx.runtime.json) {
    printJson(filtered);
    return;
  }
  printTable(
    ['SLUG', 'NAME', 'CATEGORY', 'SENSITIVITY', 'APPROVAL', 'ON', 'DESCRIPTION'],
    filtered.map((tool) => [
      tool.slug,
      tool.name,
      tool.category,
      tool.sensitivity,
      tool.requiresApproval ? color.yellow('yes') : 'no',
      tool.enabled ? color.green('yes') : color.red('no'),
      truncate(tool.description, 52),
    ]),
    { maxWidth: [18, 22, 14, 12, 8, 5, 52] },
  );
}

async function showTool(ctx: CommandContext): Promise<void> {
  const slug = ctx.positionals[1] ?? requireFlag(ctx.flags, 'slug');
  const tools = await ctx.client.request<ToolView[]>('GET', '/tools');
  const tool = tools.find((item) => item.slug === slug);
  if (!tool) throw new Error(`Unknown tool: ${slug}`);
  if (ctx.runtime.json) {
    printJson(tool);
    return;
  }
  line(color.bold(`${tool.name} (${tool.slug})`));
  line(tool.description);
  line();
  line(color.dim(`category=${tool.category} sensitivity=${tool.sensitivity} approval=${tool.requiresApproval} execution=${tool.execution}`));
  line();
  printJson(tool.inputSchema);
}

function argsFrom(ctx: CommandContext): Record<string, unknown> {
  const raw = flagString(ctx.flags, 'args');
  if (raw) return parseJsonInput(raw, '--args');
  const pairs = parseKeyValuePairs(flagList(ctx.flags, 'arg'), '--arg');
  if (!Object.keys(pairs).length) throw new Error('Tool arguments are required (--args JSON or --arg key=value)');
  return pairs;
}

async function invokeTool(ctx: CommandContext): Promise<void> {
  const slug = ctx.positionals[1] ?? requireFlag(ctx.flags, 'slug');
  const args = argsFrom(ctx);
  let result = await ctx.client.request<ToolInvokeResult>('POST', `/tools/${slug}/invoke`, {
    body: { args },
  });
  if (result.status === 'approval_required' && result.approvalId) {
    if (flagBool(ctx.flags, 'approve')) {
      await ctx.client.request('POST', `/approvals/${result.approvalId}/decide`, {
        body: { decision: 'approved', reason: 'Approved from HacingHub CLI' },
      });
      result = await ctx.client.request<ToolInvokeResult>('POST', `/tools/${slug}/invoke`, {
        body: { args },
      });
    }
  }
  if (ctx.runtime.json) {
    printJson(result);
    return;
  }
  line(`${statusColor(result.status)} · ${formatDuration(result.durationMs)}`);
  if (result.result) line(result.result);
  if (result.error) line(color.red(result.error));
  if (result.approvalId && result.status === 'approval_required') {
    line(color.yellow(`Approval required: hacinghub tools approve ${result.approvalId}`));
  }
}

async function listInvocations(ctx: CommandContext): Promise<void> {
  const invocations = await ctx.client.request<ToolInvocationView[]>('GET', '/tool-invocations', {
    query: {
      limit: flagNumber(ctx.flags, 'limit') ?? 50,
      runId: flagString(ctx.flags, 'run'),
    },
  });
  if (ctx.runtime.json) {
    printJson(invocations);
    return;
  }
  printTable(
    ['ID', 'TOOL', 'STATUS', 'DURATION', 'AGENT', 'CREATED', 'ERROR'],
    invocations.map((invocation) => [
      invocation.id,
      invocation.tool,
      statusColor(invocation.status),
      formatDuration(invocation.durationMs),
      invocation.agentKey ?? '—',
      timeAgo(invocation.createdAt),
      truncate(invocation.error ?? '', 30),
    ]),
    { maxWidth: [30, 18, 12, 10, 12, 12, 30] },
  );
}

async function listApprovals(ctx: CommandContext): Promise<void> {
  const approvals = await ctx.client.request<ApprovalView[]>('GET', '/approvals', {
    query: {
      status: flagString(ctx.flags, 'status') ?? 'pending',
      limit: flagNumber(ctx.flags, 'limit') ?? 50,
    },
  });
  if (ctx.runtime.json) {
    printJson(approvals);
    return;
  }
  printTable(
    ['ID', 'TOOL', 'STATUS', 'AGENT', 'CREATED', 'ARGS'],
    approvals.map((approval) => [
      approval.id,
      approval.tool,
      statusColor(approval.status),
      approval.agentKey ?? '—',
      timeAgo(approval.createdAt),
      truncate(approval.argsPreview, 46),
    ]),
    { maxWidth: [30, 18, 10, 12, 12, 46] },
  );
}

async function decideApproval(ctx: CommandContext, approve: boolean): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const reason = flagString(ctx.flags, 'reason');
  const result = await ctx.client.request('POST', `/approvals/${id}/decide`, {
    body: { decision: approve ? 'approved' : 'denied', ...(reason ? { reason } : {}) },
  });
  if (ctx.runtime.json) printJson(result);
  else line(`${approve ? 'Approved' : 'Denied'} ${id}`);
}

async function toggleTool(ctx: CommandContext, enabled: boolean): Promise<void> {
  const slug = ctx.positionals[1] ?? requireFlag(ctx.flags, 'slug');
  const tool = await ctx.client.request<ToolView>('PATCH', `/tools/${slug}`, { body: { enabled } });
  if (ctx.runtime.json) printJson(tool);
  else line(`${enabled ? 'Enabled' : 'Disabled'} ${tool.name} (${tool.slug})`);
}
