import type { UsagePoint, UsageSummary } from '@hacinghub/shared';
import { flagNumber, flagString } from '../args.js';
import {
  color,
  formatCost,
  formatNumber,
  line,
  printJson,
  printKeyValues,
  printTable,
  statusColor,
  timeAgo,
} from '../format.js';
import type { CommandContext } from './context.js';

export interface ServiceHealth {
  ok: boolean;
  detail: string;
  role?: string;
}

export interface PlatformServices {
  version: string;
  services: Record<string, ServiceHealth>;
  time: string;
}

export interface PlatformStats {
  counts: Record<string, number>;
  today: { tokens: number; cost: number; requests: number };
  recentConversations: Array<{ id: string; title: string; updated_at: string }>;
}

export async function servicesCommand(ctx: CommandContext): Promise<void> {
  const services = await ctx.client.request<PlatformServices>('GET', '/platform/services');
  if (ctx.runtime.json) {
    printJson(services);
    return;
  }
  line(color.bold(`HacingHub ${services.version}`));
  for (const [name, service] of Object.entries(services.services)) {
    line(
      `${service.ok ? color.green('●') : color.red('○')} ${name.padEnd(14)} ${statusColor(service.ok ? 'ok' : 'failed')}  ${color.dim(service.detail)}`,
    );
  }
}

export async function statsCommand(ctx: CommandContext): Promise<void> {
  const stats = await ctx.client.request<PlatformStats>('GET', '/platform/stats');
  if (ctx.runtime.json) {
    printJson(stats);
    return;
  }
  line(color.bold('Workspace stats'));
  printKeyValues([
    ['conversations', String(stats.counts.conversations ?? 0)],
    ['messages', String(stats.counts.messages ?? 0)],
    ['providers', String(stats.counts.providers ?? 0)],
    ['models', String(stats.counts.models ?? 0)],
    ['comparisons', String(stats.counts.comparisons ?? 0)],
    ['orchestrations', String(stats.counts.orchestrations ?? 0)],
    ['agent systems', String(stats.counts.agent_systems ?? 0)],
    ['tool calls', String(stats.counts.tools_calls ?? 0)],
    ['pending approvals', String(stats.counts.pending_approvals ?? 0)],
    ['today tokens', formatNumber(stats.today.tokens)],
    ['today cost', formatCost(stats.today.cost)],
  ]);
}

export async function usageCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'summary';
  const from = flagString(ctx.flags, 'from');
  const to = flagString(ctx.flags, 'to');
  if (action === 'summary') {
    const summary = await ctx.client.request<UsageSummary>('GET', '/usage/summary', {
      query: { from, to },
    });
    if (ctx.runtime.json) {
      printJson(summary);
      return;
    }
    printKeyValues([
      ['requests', formatNumber(summary.requests)],
      ['input tokens', formatNumber(summary.inputTokens)],
      ['output tokens', formatNumber(summary.outputTokens)],
      ['total tokens', formatNumber(summary.totalTokens)],
      ['cost', formatCost(summary.costUsd)],
    ]);
    if (summary.byModel.length) {
      line();
      printTable(
        ['MODEL', 'PROVIDER', 'REQUESTS', 'TOKENS', 'COST'],
        summary.byModel.map((row) => [
          row.model,
          row.provider,
          formatNumber(row.requests),
          formatNumber(row.tokens),
          formatCost(row.costUsd),
        ]),
        { align: ['left', 'left', 'right', 'right', 'right'] },
      );
    }
    return;
  }
  if (action === 'timeseries' || action === 'series') {
    const points = await ctx.client.request<UsagePoint[]>('GET', '/usage/timeseries', {
      query: { from, to, bucket: flagString(ctx.flags, 'bucket') ?? 'day' },
    });
    if (ctx.runtime.json) {
      printJson(points);
      return;
    }
    printTable(
      ['BUCKET', 'REQUESTS', 'TOKENS', 'COST'],
      points.map((point) => [
        point.bucket,
        formatNumber(point.requests),
        formatNumber(point.tokens),
        formatCost(point.costUsd),
      ]),
      { align: ['left', 'right', 'right', 'right'] },
    );
    return;
  }
  if (action === 'records') {
    const records = await ctx.client.request<Array<Record<string, unknown>>>('GET', '/usage/records', {
      query: { limit: flagNumber(ctx.flags, 'limit') ?? 100 },
    });
    if (ctx.runtime.json) {
      printJson(records);
      return;
    }
    printTable(
      ['CREATED', 'SOURCE', 'PROVIDER', 'MODEL', 'TOKENS', 'COST'],
      records.map((record) => [
        String(record.createdAt ?? record.created_at ?? ''),
        String(record.source ?? ''),
        String(record.providerName ?? record.provider_name ?? ''),
        String(record.modelName ?? record.model_name ?? ''),
        formatNumber(Number(record.totalTokens ?? record.total_tokens ?? 0)),
        formatCost(Number(record.costUsd ?? record.cost_usd ?? 0)),
      ]),
      { maxWidth: [22, 12, 18, 28, 8, 12] },
    );
    return;
  }
  throw new Error(`Unknown usage action: ${action}`);
}

export async function doctorCommand(ctx: CommandContext): Promise<void> {
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  try {
    const health = await ctx.client.request<{ ok: boolean; version: string }>('GET', '/healthz');
    checks.push({ name: 'api', ok: health.ok, detail: `HacingHub ${health.version}` });
  } catch (error) {
    checks.push({ name: 'api', ok: false, detail: (error as Error).message });
  }
  let user = 'not authenticated';
  try {
    const me = await ctx.client.request<{ email: string; role: string }>('GET', '/auth/me');
    user = `${me.email} (${me.role})`;
    checks.push({ name: 'auth', ok: true, detail: user });
  } catch (error) {
    checks.push({ name: 'auth', ok: false, detail: (error as Error).message });
  }
  try {
    const services = await ctx.client.request<PlatformServices>('GET', '/platform/services');
    for (const [name, service] of Object.entries(services.services)) {
      checks.push({ name, ok: service.ok, detail: service.detail });
    }
  } catch (error) {
    checks.push({ name: 'services', ok: false, detail: (error as Error).message });
  }
  try {
    const stats = await ctx.client.request<PlatformStats>('GET', '/platform/stats');
    checks.push({
      name: 'workspace',
      ok: true,
      detail: `${stats.counts.providers ?? 0} providers, ${stats.counts.models ?? 0} models, ${stats.counts.conversations ?? 0} conversations`,
    });
  } catch (error) {
    checks.push({ name: 'workspace', ok: false, detail: (error as Error).message });
  }
  if (ctx.runtime.json) {
    printJson({ url: ctx.runtime.url, checks });
    return;
  }
  line(color.bold(`HacingHub doctor · ${ctx.runtime.url}`));
  for (const check of checks) {
    line(
      `${check.ok ? color.green('✔') : color.red('✖')} ${check.name.padEnd(14)} ${check.detail}`,
    );
  }
  if (checks.some((check) => !check.ok)) process.exitCode = 1;
}
