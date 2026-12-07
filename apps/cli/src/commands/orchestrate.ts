import type { AgentSpec, OrchestrationRunView, OrchestrationStrategy } from '@hacinghub/shared';
import { flagFalse, flagList, flagNumber, flagString, requireFlag } from '../args.js';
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
import { agentKey, isTerminalStatus, resolveModel, waitFor } from '../util.js';
import type { CommandContext } from './context.js';

const STRATEGIES: Record<OrchestrationStrategy, string> = {
  sequential: 'Each agent receives the previous result and builds on it in order.',
  parallel: 'Every agent works on the objective at the same time; results are merged.',
  coordinator: 'The first agent decomposes the objective, assigns work and consolidates.',
  collaborative: 'Agents share a transcript and contribute from multiple perspectives.',
  review: 'Producers draft, a reviewer validates, then results are consolidated.',
};

function strategyOf(value: string | undefined): OrchestrationStrategy {
  const strategy = (value ?? 'sequential') as OrchestrationStrategy;
  if (!(strategy in STRATEGIES)) {
    throw new Error(`Unknown strategy: ${strategy}. Use one of: ${Object.keys(STRATEGIES).join(', ')}`);
  }
  return strategy;
}

async function buildAgents(ctx: CommandContext): Promise<AgentSpec[]> {
  const specs = [...flagList(ctx.flags, 'agents'), ...flagList(ctx.flags, 'agent')];
  if (!specs.length) throw new Error('--agents is required, e.g. --agents "Planner=gpt-5,Reviewer=claude"');
  const sharedTools = flagList(ctx.flags, 'tools');
  const sharedInstructions = flagString(ctx.flags, 'instructions') ?? '';
  const permissionMode = (flagString(ctx.flags, 'permission-mode') ?? 'user_defined') as AgentSpec['permissionMode'];
  const agents: AgentSpec[] = [];
  const keys = new Set<string>();
  for (let index = 0; index < specs.length; index += 1) {
    const spec = specs[index]!;
    const equals = spec.indexOf('=');
    const namePart = equals > 0 ? spec.slice(0, equals).trim() : '';
    const modelPart = equals > 0 ? spec.slice(equals + 1).trim() : spec;
    const model = await resolveModel(ctx.client, modelPart);
    const name = namePart || model.displayName;
    let key = agentKey(name, index);
    while (keys.has(key)) key = `${key}-${index + 1}`;
    keys.add(key);
    agents.push({
      key,
      name,
      role: flagString(ctx.flags, 'role') ?? '',
      instructions: sharedInstructions,
      modelRecordId: model.id,
      tools: sharedTools,
      permissionMode,
      deniedTools: [],
      preApprovedTools: [],
      maxToolCalls: flagNumber(ctx.flags, 'max-tool-calls') ?? 8,
    });
  }
  return agents;
}

function limitsFrom(ctx: CommandContext) {
  return {
    ...(flagNumber(ctx.flags, 'max-steps') !== undefined ? { maxSteps: flagNumber(ctx.flags, 'max-steps') } : {}),
    ...(flagNumber(ctx.flags, 'max-tokens') !== undefined ? { maxTokens: flagNumber(ctx.flags, 'max-tokens') } : {}),
    ...(flagNumber(ctx.flags, 'timeout') !== undefined ? { timeoutMs: flagNumber(ctx.flags, 'timeout') } : {}),
    ...(flagNumber(ctx.flags, 'max-tool-calls') !== undefined
      ? { maxToolCalls: flagNumber(ctx.flags, 'max-tool-calls') }
      : {}),
    ...(flagNumber(ctx.flags, 'retries') !== undefined ? { retries: flagNumber(ctx.flags, 'retries') } : {}),
  };
}

export async function orchestrateCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action === 'run' || action === 'create') return runOrchestration(ctx);
  if (action === 'list') return listRuns(ctx);
  if (action === 'show') return showRun(ctx);
  if (action === 'wait') return waitRun(ctx);
  if (action === 'cancel') return cancelRun(ctx);
  if (action === 'delete' || action === 'rm') return deleteRun(ctx);
  if (action === 'rerun') return rerun(ctx);
  if (action === 'strategies') return listStrategies(ctx);
  throw new Error(`Unknown orchestrate action: ${action}`);
}

async function listStrategies(ctx: CommandContext): Promise<void> {
  if (ctx.runtime.json) printJson(STRATEGIES);
  else {
    for (const [name, description] of Object.entries(STRATEGIES)) {
      line(`${color.bold(name.padEnd(14))} ${description}`);
    }
  }
}

async function runOrchestration(ctx: CommandContext): Promise<void> {
  const objective = flagString(ctx.flags, 'objective') ?? ctx.positionals.slice(1).join(' ').trim();
  if (!objective) throw new Error('An objective is required');
  const strategy = strategyOf(flagString(ctx.flags, 'strategy'));
  const agents = await buildAgents(ctx);
  const reviewAgent = flagString(ctx.flags, 'review-agent');
  const created = await ctx.client.request<OrchestrationRunView>('POST', '/orchestrations', {
    body: {
      objective,
      strategy,
      agents,
      limits: limitsFrom(ctx),
      ...(reviewAgent
        ? {
            reviewAgentKey:
              agents.find((agent) => agent.key === reviewAgent || agent.name.toLowerCase() === reviewAgent.toLowerCase())
                ?.key ?? reviewAgent,
          }
        : {}),
    },
  });
  if (flagFalse(ctx.flags, 'wait')) {
    if (ctx.runtime.json) printJson(created);
    else line(`Orchestration ${created.id} started. Poll with: hacinghub orchestrate show ${created.id}`);
    return;
  }
  const view = await waitFor(
    () => ctx.client.request<OrchestrationRunView>('GET', `/orchestrations/${created.id}`),
    (value) => isTerminalStatus(value.status),
    { label: 'orchestration', timeoutMs: 600_000, intervalMs: 1000 },
  );
  renderRun(ctx, view);
}

async function waitRun(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const view = await waitFor(
    () => ctx.client.request<OrchestrationRunView>('GET', `/orchestrations/${id}`),
    (value) => isTerminalStatus(value.status),
    { label: 'orchestration', timeoutMs: 600_000, intervalMs: 1000 },
  );
  renderRun(ctx, view);
}

async function showRun(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const view = await ctx.client.request<OrchestrationRunView>('GET', `/orchestrations/${id}`);
  renderRun(ctx, view);
}

function renderRun(ctx: CommandContext, view: OrchestrationRunView): void {
  if (ctx.runtime.json) {
    printJson(view);
    return;
  }
  line(color.bold(truncate(view.objective, 100)));
  line(
    color.dim(
      `${view.id} · ${view.strategy} · ${statusColor(view.status)} · ${view.tasks.length} tasks · ${formatNumber(view.usage.totalTokens)} tok · ${formatCost(view.costUsd)}`,
    ),
  );
  line();
  printTable(
    ['#', 'AGENT', 'TASK', 'STATUS', 'TOKENS', 'ERROR'],
    view.tasks.map((task, index) => [
      String(index + 1),
      task.agentName,
      truncate(task.title, 36),
      statusColor(task.status),
      task.usage ? formatNumber(task.usage.totalTokens) : '—',
      truncate(task.error ?? '', 30),
    ]),
    { align: ['right', 'left', 'left', 'left', 'right', 'left'], maxWidth: [3, 18, 36, 12, 8, 30] },
  );
  line();
  if (view.result) {
    line(color.bold('Consolidated result'));
    line(view.result);
  } else if (view.error) {
    line(color.red(view.error));
  } else {
    line(color.dim('No consolidated result yet.'));
  }
}

async function listRuns(ctx: CommandContext): Promise<void> {
  const runs = await ctx.client.request<OrchestrationRunView[]>('GET', '/orchestrations', {
    query: { limit: flagNumber(ctx.flags, 'limit') ?? 50 },
  });
  if (ctx.runtime.json) {
    printJson(runs);
    return;
  }
  if (!runs.length) {
    line(color.dim('No orchestration runs yet.'));
    return;
  }
  printTable(
    ['ID', 'OBJECTIVE', 'STRATEGY', 'STATUS', 'AGENTS', 'CREATED'],
    runs.map((run) => [
      run.id,
      truncate(run.objective, 36),
      run.strategy,
      statusColor(run.status),
      String(run.agents.length),
      timeAgo(run.createdAt),
    ]),
    { maxWidth: [30, 36, 13, 12, 7, 12] },
  );
}

async function cancelRun(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const result = await ctx.client.request<{ cancelled: boolean }>('POST', `/orchestrations/${id}/cancel`);
  if (ctx.runtime.json) printJson(result);
  else line(result.cancelled ? `Cancelled ${id}` : `Run ${id} was not running`);
}

async function deleteRun(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  await ctx.client.request<void>('DELETE', `/orchestrations/${id}`);
  if (ctx.runtime.json) printJson({ ok: true, id });
  else line(`Deleted orchestration ${id}`);
}

async function rerun(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const started = await ctx.client.request<OrchestrationRunView>('POST', `/orchestrations/${id}/start`);
  if (ctx.runtime.json) printJson(started);
  else line(`Re-run started: ${started.id}`);
}
