import fs from 'node:fs';
import type { AgentSystemRunView, AgentSystemView } from '@hacinghub/shared';
import { flagFalse, flagNumber, flagString, requireFlag } from '../args.js';
import {
  color,
  formatCost,
  formatNumber,
  line,
  printJson,
  printTable,
  statusColor,
  timeAgo,
  truncate,
} from '../format.js';
import { isTerminalStatus, parseJsonInput, waitFor } from '../util.js';
import type { CommandContext } from './context.js';

export async function systemsCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action === 'list') return listSystems(ctx);
  if (action === 'show') return showSystem(ctx);
  if (action === 'run') return runSystem(ctx);
  if (action === 'runs') return listRuns(ctx);
  if (action === 'run-show') return showRun(ctx);
  if (action === 'export') return exportSystem(ctx);
  if (action === 'import' || action === 'create') return importSystem(ctx);
  if (action === 'duplicate') return duplicateSystem(ctx);
  if (action === 'delete' || action === 'rm') return deleteSystem(ctx);
  throw new Error(`Unknown systems action: ${action}`);
}

async function listSystems(ctx: CommandContext): Promise<void> {
  const systems = await ctx.client.request<AgentSystemView[]>('GET', '/agent-systems');
  if (ctx.runtime.json) {
    printJson(systems);
    return;
  }
  if (!systems.length) {
    line(color.dim('No custom agent systems. Import one with: hacinghub systems import <file.json>'));
    return;
  }
  printTable(
    ['ID', 'NAME', 'TOPOLOGY', 'AGENTS', 'VERSION', 'UPDATED'],
    systems.map((system) => [
      system.id,
      truncate(system.name, 32),
      system.config.topology,
      String(system.config.agents.length),
      String(system.version),
      timeAgo(system.updatedAt),
    ]),
    { maxWidth: [30, 32, 14, 7, 8, 12] },
  );
}

async function showSystem(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const detail = await ctx.client.request<AgentSystemView & { runs: AgentSystemRunView[] }>(
    'GET',
    `/agent-systems/${id}`,
  );
  if (ctx.runtime.json) {
    printJson(detail);
    return;
  }
  line(color.bold(detail.name));
  line(color.dim(detail.description || 'No description'));
  line();
  printTable(
    ['KEY', 'AGENT', 'MODEL', 'TOOLS', 'PERMISSION'],
    detail.config.agents.map((agent) => [
      agent.key,
      agent.name,
      agent.modelRecordId,
      agent.tools.length ? truncate(agent.tools.join(','), 30) : '—',
      agent.permissionMode,
    ]),
  );
  line();
  line(color.dim(`entry=${detail.config.entryAgentKey} · edges=${detail.config.edges.length} · maxHops=${detail.config.maxHops}`));
  if (detail.runs.length) {
    line();
    printTable(
      ['RUN', 'STATUS', 'OBJECTIVE', 'TOKENS', 'CREATED'],
      detail.runs.map((run) => [
        run.id,
        statusColor(run.status),
        truncate(run.objective, 36),
        formatNumber(run.usage.totalTokens),
        timeAgo(run.createdAt),
      ]),
      { maxWidth: [30, 12, 36, 8, 12] },
    );
  }
}

async function runSystem(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const objective = flagString(ctx.flags, 'objective') ?? ctx.positionals.slice(2).join(' ').trim();
  if (!objective) throw new Error('An objective is required');
  const created = await ctx.client.request<AgentSystemRunView>('POST', `/agent-systems/${id}/runs`, {
    body: { objective },
  });
  if (flagFalse(ctx.flags, 'wait')) {
    if (ctx.runtime.json) printJson(created);
    else line(`Agent system run ${created.id} started. Poll with: hacinghub systems run-show ${created.id}`);
    return;
  }
  const view = await waitFor(
    () => ctx.client.request<AgentSystemRunView>('GET', `/agent-runs/${created.id}`),
    (value) => isTerminalStatus(value.status),
    { label: 'agent system run', timeoutMs: 600_000, intervalMs: 1000 },
  );
  renderRun(ctx, view);
}

async function listRuns(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const runs = await ctx.client.request<AgentSystemRunView[]>('GET', `/agent-systems/${id}/runs`);
  if (ctx.runtime.json) {
    printJson(runs);
    return;
  }
  printTable(
    ['RUN', 'STATUS', 'OBJECTIVE', 'STEPS', 'TOKENS', 'CREATED'],
    runs.map((run) => [
      run.id,
      statusColor(run.status),
      truncate(run.objective, 36),
      String(run.steps.length),
      formatNumber(run.usage.totalTokens),
      timeAgo(run.createdAt),
    ]),
    { maxWidth: [30, 12, 36, 6, 8, 12] },
  );
}

async function showRun(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const view = await ctx.client.request<AgentSystemRunView>('GET', `/agent-runs/${id}`);
  renderRun(ctx, view);
}

function renderRun(ctx: CommandContext, view: AgentSystemRunView): void {
  if (ctx.runtime.json) {
    printJson(view);
    return;
  }
  line(color.bold(truncate(view.objective, 100)));
  line(
    color.dim(
      `${view.id} · ${view.systemName} · ${statusColor(view.status)} · ${formatNumber(view.usage.totalTokens)} tok · ${formatCost(view.costUsd)}`,
    ),
  );
  line();
  printTable(
    ['#', 'AGENT', 'HOP', 'STATUS', 'TOOLS', 'OUTPUT'],
    view.steps.map((step, index) => [
      String(index + 1),
      step.agentName,
      String(step.hop),
      statusColor(step.status),
      step.toolCalls.length ? truncate(step.toolCalls.join(','), 24) : '—',
      truncate(step.output ?? '', 42),
    ]),
    { align: ['right', 'left', 'right', 'left', 'left', 'left'], maxWidth: [3, 18, 4, 12, 24, 42] },
  );
  line();
  if (view.result) {
    line(color.bold('Result'));
    line(view.result);
  } else if (view.error) {
    line(color.red(view.error));
  } else {
    line(color.dim('No result yet.'));
  }
}

async function exportSystem(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const exported = await ctx.client.request<Record<string, unknown>>('GET', `/agent-systems/${id}/export`);
  const out = flagString(ctx.flags, 'out');
  if (!out) {
    printJson(exported);
    return;
  }
  fs.writeFileSync(out, `${JSON.stringify(exported, null, 2)}\n`, 'utf8');
  if (ctx.runtime.json) printJson({ ok: true, out });
  else line(`Exported agent system ${id} to ${out}`);
}

async function importSystem(ctx: CommandContext): Promise<void> {
  const file = ctx.positionals[1] ?? requireFlag(ctx.flags, 'file');
  const raw = fs.readFileSync(file, 'utf8');
  const parsed = parseJsonInput(raw, file);
  const created = await ctx.client.request<AgentSystemView>('POST', '/agent-systems/import', {
    body: {
      name: flagString(ctx.flags, 'name') ?? parsed.name ?? 'Imported agent system',
      description: parsed.description ?? '',
      config: parsed.config,
    },
  });
  if (ctx.runtime.json) printJson(created);
  else line(`Imported ${created.name} (${created.id})`);
}

async function duplicateSystem(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const copy = await ctx.client.request<AgentSystemView>('POST', `/agent-systems/${id}/duplicate`);
  if (ctx.runtime.json) printJson(copy);
  else line(`Duplicated as ${copy.name} (${copy.id})`);
}

async function deleteSystem(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  await ctx.client.request<void>('DELETE', `/agent-systems/${id}`);
  if (ctx.runtime.json) printJson({ ok: true, id });
  else line(`Deleted agent system ${id}`);
}
