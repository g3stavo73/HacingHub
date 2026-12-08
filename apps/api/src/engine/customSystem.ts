import {
  emptyAgentSystemConfig,
  type AgentMessageView,
  type AgentSpec,
  type AgentStepView,
  type AgentSystemConfig,
  type AgentSystemRunView,
  type RunLimits,
  type RunStatus,
  type Usage,
} from '@hacinghub/shared';
import { addUsage } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import { parseJson } from '../db/database.js';
import type { AgentStepRow, AgentSystemRunRow } from '../db/rows.js';
import { newId, now, truncate } from '../lib/util.js';
import { notFound } from '../http/errors.js';
import {
  assertBudget,
  createBudget,
  runAgent,
  type Budget,
} from './agentExecutor.js';
import { listTeamBoardEntries } from '../services/teamBoard.js';
import { metrics } from '../metrics.js';

const DEFAULT_LIMITS: RunLimits = {
  maxSteps: 24,
  maxTokens: 400_000,
  timeoutMs: 600_000,
  maxToolCalls: 60,
  retries: 1,
};

const controllers = new Map<string, AbortController>();

function toStepView(row: AgentStepRow): AgentStepView {
  return {
    id: row.id,
    agentKey: row.agent_key,
    agentName: row.agent_name,
    hop: row.hop,
    status: row.status,
    input: row.input,
    output: row.output,
    usage: parseJson<Usage | null>(row.usage, null),
    toolCalls: parseJson<string[]>(row.tool_calls, []),
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export function agentSystemRunView(
  ctx: AppContext,
  userId: string,
  runId: string,
): AgentSystemRunView {
  const run = ctx.db.get<AgentSystemRunRow>(
    'SELECT * FROM agent_system_runs WHERE id = ? AND user_id = ?',
    runId,
    userId,
  );
  if (!run) throw notFound('Agent system run not found');
  const steps = ctx.db.all<AgentStepRow>(
    'SELECT * FROM agent_steps WHERE run_id = ? ORDER BY position ASC',
    runId,
  );
  const messages = ctx.db.all<{
    id: string;
    from_agent: string;
    to_agent: string | null;
    kind: string;
    content: string;
    created_at: string;
  }>('SELECT * FROM agent_run_messages WHERE run_id = ? ORDER BY created_at ASC', runId);
  const usage = parseJson<Usage>(run.usage, { inputTokens: 0, outputTokens: 0, totalTokens: 0 });
  return {
    id: run.id,
    systemId: run.system_id,
    systemName: run.system_name,
    objective: run.objective,
    status: run.status as RunStatus,
    config: parseJson<AgentSystemConfig>(run.config, emptyAgentSystemConfig()),
    steps: steps.map(toStepView),
    messages: messages.map<AgentMessageView>((m) => ({
      id: m.id,
      fromAgent: m.from_agent,
      toAgent: m.to_agent,
      kind: m.kind,
      content: m.content,
      createdAt: m.created_at,
    })),
    board: listTeamBoardEntries(ctx, userId, 'agent_system', runId, 100),
    result: run.result,
    error: run.error,
    usage,
    costUsd: run.cost_usd,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    createdAt: run.created_at,
  };
}

class StepRecorder {
  private position = 0;

  constructor(
    private readonly ctx: AppContext,
    private readonly runId: string,
  ) {
    const row = ctx.db.get<{ position: number | null }>(
      'SELECT MAX(position) AS position FROM agent_steps WHERE run_id = ?',
      runId,
    );
    this.position = (row?.position ?? -1) + 1;
  }

  emit(type: string, payload: Record<string, unknown>): void {
    this.ctx.bus.publish(`agentrun:${this.runId}`, { event: type, data: payload });
  }

  createStep(agent: AgentSpec, hop: number, input: string): AgentStepRow {
    const id = newId('stp');
    const position = this.position;
    this.position += 1;
    this.ctx.db.run(
      `INSERT INTO agent_steps
        (id, run_id, agent_key, agent_name, hop, status, input, tool_calls, position)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, '[]', ?)`,
      id,
      this.runId,
      agent.key,
      agent.name,
      hop,
      truncate(input, 20_000),
      position,
    );
    const row = this.ctx.db.get<AgentStepRow>('SELECT * FROM agent_steps WHERE id = ?', id);
    if (!row) throw new Error('Failed to create step');
    this.emit('step_created', { step: toStepView(row) });
    return row;
  }

  updateStep(
    id: string,
    fields: {
      status?: string;
      output?: string | null;
      usage?: Usage | null;
      toolCalls?: string[];
      startedAt?: string | null;
      finishedAt?: string | null;
    },
  ): void {
    const current = this.ctx.db.get<AgentStepRow>('SELECT * FROM agent_steps WHERE id = ?', id);
    if (!current) return;
    this.ctx.db.run(
      `UPDATE agent_steps SET status = ?, output = ?, usage = ?, tool_calls = ?, started_at = ?, finished_at = ?
       WHERE id = ?`,
      fields.status ?? current.status,
      fields.output === undefined ? current.output : fields.output,
      fields.usage === undefined
        ? current.usage
        : fields.usage
          ? JSON.stringify(fields.usage)
          : null,
      fields.toolCalls ? JSON.stringify(fields.toolCalls) : current.tool_calls,
      fields.startedAt === undefined ? current.started_at : fields.startedAt,
      fields.finishedAt === undefined ? current.finished_at : fields.finishedAt,
      id,
    );
    const updated = this.ctx.db.get<AgentStepRow>('SELECT * FROM agent_steps WHERE id = ?', id);
    if (updated) this.emit('step_updated', { step: toStepView(updated) });
  }

  message(fromAgent: string, toAgent: string | null, kind: string, content: string): void {
    const id = newId('ams');
    const createdAt = now();
    this.ctx.db.run(
      `INSERT INTO agent_run_messages (id, run_id, from_agent, to_agent, kind, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      this.runId,
      fromAgent,
      toAgent,
      kind,
      truncate(content, 20_000),
      createdAt,
    );
    this.emit('agent_message', { id, fromAgent, toAgent, kind, content: truncate(content, 2000) });
  }
}

interface QueueItem {
  agentKey: string;
  task: string;
  incoming: string;
  hop: number;
}

export async function executeAgentSystem(
  ctx: AppContext,
  userId: string,
  runId: string,
  signal: AbortSignal,
): Promise<void> {
  const run = ctx.db.get<AgentSystemRunRow>(
    'SELECT * FROM agent_system_runs WHERE id = ? AND user_id = ?',
    runId,
    userId,
  );
  if (!run) throw notFound('Agent system run not found');
  const config = parseJson<AgentSystemConfig>(run.config, emptyAgentSystemConfig());
  const limits = { ...DEFAULT_LIMITS, ...config.limits };
  const budget = createBudget(limits);
  const recorder = new StepRecorder(ctx, runId);
  const agents = config.agents;
  const byKey = new Map(agents.map((a) => [a.key, a]));
  const availableAgents = agents.map((a) => ({ key: a.key, name: a.name, role: a.role }));

  const setStatus = (status: RunStatus, result?: string | null, error?: string | null) => {
    ctx.db.run(
      'UPDATE agent_system_runs SET status = ?, result = ?, error = ?, finished_at = ? WHERE id = ?',
      status,
      result === undefined ? run.result : result,
      error === undefined ? run.error : error,
      status === 'running' || status === 'queued' ? null : now(),
      runId,
    );
  };

  setStatus('running');
  recorder.emit('run_started', { runId, topology: config.topology, objective: run.objective });
  metrics.inc('hacinghub_agent_system_runs_total', { topology: config.topology });

  const queue: QueueItem[] = [
    {
      agentKey: config.entryAgentKey,
      task: run.objective,
      incoming: '',
      hop: 0,
    },
  ];
  const executed = new Set<string>();
  const outputs: string[] = [];
  let lastOutput = '';

  const executeStep = async (item: QueueItem): Promise<boolean> => {
    const agent = byKey.get(item.agentKey);
    if (!agent) return false;
    assertBudget(budget, signal);
    const context = outputs.join('\n\n');
    const instruction = [
      item.task,
      config.completionCondition ? `Completion condition: ${config.completionCondition}` : '',
      item.incoming ? `Input from the previous agent:\n${item.incoming}` : '',
      'When finished, either delegate to another agent or provide your final contribution.',
    ]
      .filter(Boolean)
      .join('\n\n');
    const step = recorder.createStep(agent, item.hop, instruction);
    recorder.updateStep(step.id, { status: 'running', startedAt: now() });
    let attempts = 0;
    const maxAttempts = config.failurePolicy === 'retry' ? limits.retries + 1 : 1;
    let lastError: unknown;
    while (attempts < maxAttempts) {
      attempts += 1;
      try {
        const result = await runAgent({
          ctx,
          userId,
          runId,
          source: 'agent_system',
          agent,
          objective: run.objective,
          task: instruction,
          context,
          budget,
          signal,
          allowDelegation: true,
          availableAgents: availableAgents.filter((a) => a.key !== agent.key),
        });
        recorder.updateStep(step.id, {
          status: 'succeeded',
          output: result.output,
          usage: result.usage,
          toolCalls: result.toolCalls,
          finishedAt: now(),
        });
        recorder.message(agent.key, null, 'output', result.output);
        lastOutput = result.output;
        outputs.push(`[${agent.name}]\n${result.output}`);
        executed.add(agent.key);

        for (const delegation of result.delegations) {
          const target = byKey.get(delegation.to);
          if (!target || item.hop + 1 > config.maxHops) continue;
          recorder.message(agent.key, target.key, 'delegate', delegation.task);
          queue.push({
            agentKey: target.key,
            task: delegation.task || `Continue the work from ${agent.name}.`,
            incoming: result.output,
            hop: item.hop + 1,
          });
        }
        if (result.delegations.length === 0 && item.hop < config.maxHops) {
          const outgoing = config.edges.filter(
            (edge) => edge.from === agent.key && edge.kind !== 'inform',
          );
          for (const edge of outgoing) {
            if (executed.has(edge.to)) continue;
            if (queue.some((q) => q.agentKey === edge.to)) continue;
            const target = byKey.get(edge.to);
            if (!target) continue;
            recorder.message(agent.key, target.key, edge.kind, result.output);
            queue.push({
              agentKey: target.key,
              task: `${edge.kind === 'review' ? 'Review and improve' : 'Build on'} the work produced by ${agent.name}.`,
              incoming: result.output,
              hop: item.hop + 1,
            });
          }
        }
        return true;
      } catch (error) {
        lastError = error;
        if (signal.aborted || attempts >= maxAttempts) break;
        recorder.emit('step_retry', { stepId: step.id, attempt: attempts });
      }
    }
    const message = lastError instanceof Error ? lastError.message : String(lastError);
    recorder.updateStep(step.id, { status: 'failed', output: message, finishedAt: now() });
    recorder.message(agent.key, null, 'error', message);
    if (config.failurePolicy === 'continue') {
      return false;
    }
    throw lastError instanceof Error ? lastError : new Error(message);
  };

  try {
    let guard = 0;
    while (queue.length > 0 && guard < limits.maxSteps * 2) {
      guard += 1;
      const item = queue.shift()!;
      if (item.hop > config.maxHops) continue;
      if (budget.steps >= limits.maxSteps) break;
      await executeStep(item);
    }

    if (config.review.enabled) {
      const reviewer =
        byKey.get(config.review.reviewerKey ?? '') ??
        byKey.get(config.entryAgentKey) ??
        agents[agents.length - 1];
      if (reviewer) {
        for (let round = 1; round <= Math.max(1, config.review.maxRounds); round += 1) {
          assertBudget(budget, signal);
          const reviewInput = [
            `Objective: ${run.objective}`,
            `Review round ${round}. Critique the collected outputs, correct mistakes, and produce the consolidated result.`,
            outputs.join('\n\n'),
          ].join('\n\n');
          const step = recorder.createStep(reviewer, config.maxHops + round, reviewInput);
          recorder.updateStep(step.id, { status: 'running', startedAt: now() });
          const result = await runAgent({
            ctx,
            userId,
            runId,
            source: 'agent_system',
            agent: reviewer,
            objective: run.objective,
            task: reviewInput,
            context: outputs.join('\n\n'),
            budget,
            signal,
            allowDelegation: false,
            availableAgents,
          });
          recorder.updateStep(step.id, {
            status: 'succeeded',
            output: result.output,
            usage: result.usage,
            toolCalls: result.toolCalls,
            finishedAt: now(),
          });
          recorder.message(reviewer.key, null, 'review', result.output);
          lastOutput = result.output;
          outputs.push(`[Review by ${reviewer.name}]\n${result.output}`);
        }
      }
    }

    setStatus('succeeded', lastOutput, null);
    ctx.db.run(
      'UPDATE agent_system_runs SET usage = ?, cost_usd = ? WHERE id = ?',
      JSON.stringify(budget.usage),
      budget.costUsd,
      runId,
    );
    recorder.emit('run_finished', {
      status: 'succeeded',
      usage: budget.usage,
      costUsd: budget.costUsd,
      result: truncate(lastOutput, 4000),
    });
    metrics.inc('hacinghub_agent_system_completed_total', { status: 'succeeded' });
  } catch (error) {
    const aborted = signal.aborted;
    const message = error instanceof Error ? error.message : String(error);
    const status: RunStatus = aborted ? 'cancelled' : 'failed';
    setStatus(status, lastOutput || null, aborted ? 'Run cancelled' : message);
    ctx.db.run(
      'UPDATE agent_system_runs SET usage = ?, cost_usd = ? WHERE id = ?',
      JSON.stringify(budget.usage),
      budget.costUsd,
      runId,
    );
    recorder.emit('run_finished', {
      status,
      error: aborted ? 'Run cancelled' : message,
      usage: budget.usage,
      costUsd: budget.costUsd,
    });
    metrics.inc('hacinghub_agent_system_completed_total', { status });
  } finally {
    controllers.delete(runId);
  }
}

export function startAgentSystemRun(ctx: AppContext, userId: string, runId: string): void {
  const controller = new AbortController();
  controllers.set(runId, controller);
  setImmediate(() => {
    executeAgentSystem(ctx, userId, runId, controller.signal).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      ctx.db.run(
        "UPDATE agent_system_runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?",
        message,
        now(),
        runId,
      );
      ctx.bus.publish(`agentrun:${runId}`, {
        event: 'run_finished',
        data: { status: 'failed', error: message },
      });
    });
  });
}

export function cancelAgentSystemRun(ctx: AppContext, userId: string, runId: string): boolean {
  const run = ctx.db.get<AgentSystemRunRow>(
    'SELECT * FROM agent_system_runs WHERE id = ? AND user_id = ?',
    runId,
    userId,
  );
  if (!run) throw notFound('Agent system run not found');
  const controller = controllers.get(runId);
  if (controller) {
    controller.abort();
    return true;
  }
  if (run.status === 'queued' || run.status === 'running') {
    ctx.db.run(
      "UPDATE agent_system_runs SET status = 'cancelled', error = 'Run cancelled', finished_at = ? WHERE id = ?",
      now(),
      runId,
    );
    ctx.bus.publish(`agentrun:${runId}`, { event: 'run_finished', data: { status: 'cancelled' } });
    return true;
  }
  return false;
}

export { addUsage, DEFAULT_LIMITS };
