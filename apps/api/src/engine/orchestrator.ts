import type {
  AgentSpec,
  OrchestrationRunView,
  OrchestrationStrategy,
  RunLimits,
  RunStatus,
  TaskView,
  Usage,
} from '@hacinghub/shared';
import { addUsage } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import { parseJson } from '../db/database.js';
import type {
  OrchestrationRunRow,
  OrchestrationTaskRow,
} from '../db/rows.js';
import { clip, newId, now, truncate } from '../lib/util.js';
import { notFound } from '../http/errors.js';
import {
  agentByName,
  assertBudget,
  BudgetExceededError,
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

class Recorder {
  private seq: number;
  private position = 0;

  constructor(
    private readonly ctx: AppContext,
    private readonly runId: string,
  ) {
    const row = ctx.db.get<{ seq: number | null }>(
      'SELECT MAX(seq) AS seq FROM orchestration_events WHERE run_id = ?',
      runId,
    );
    this.seq = row?.seq ?? 0;
    const taskRow = ctx.db.get<{ position: number | null }>(
      'SELECT MAX(position) AS position FROM orchestration_tasks WHERE run_id = ?',
      runId,
    );
    this.position = (taskRow?.position ?? -1) + 1;
  }

  emit(type: string, payload: Record<string, unknown>): void {
    this.seq += 1;
    const createdAt = now();
    this.ctx.db.run(
      'INSERT INTO orchestration_events (run_id, seq, type, payload, created_at) VALUES (?, ?, ?, ?, ?)',
      this.runId,
      this.seq,
      type,
      JSON.stringify(payload),
      createdAt,
    );
    this.ctx.bus.publish(`orchestration:${this.runId}`, { event: type, data: payload });
  }

  message(fromAgent: string, toAgent: string | null, kind: string, content: string): void {
    const id = newId('oms');
    const createdAt = now();
    this.ctx.db.run(
      `INSERT INTO orchestration_messages (id, run_id, from_agent, to_agent, kind, content, created_at)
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

  createTask(
    agent: AgentSpec,
    title: string,
    instruction: string,
    dependsOn: string[] = [],
  ): OrchestrationTaskRow {
    const id = newId('tsk');
    const position = this.position;
    this.position += 1;
    this.ctx.db.run(
      `INSERT INTO orchestration_tasks
        (id, run_id, agent_key, agent_name, title, instruction, status, attempts, depends_on, position)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
      id,
      this.runId,
      agent.key,
      agent.name,
      clip(title, 200),
      instruction,
      JSON.stringify(dependsOn),
      position,
    );
    const row = this.ctx.db.get<OrchestrationTaskRow>('SELECT * FROM orchestration_tasks WHERE id = ?', id);
    if (!row) throw new Error('Failed to create task');
    this.emit('task_created', { task: toTaskView(row) });
    return row;
  }

  async executeTask(
    task: OrchestrationTaskRow,
    agent: AgentSpec,
    context: string,
    budget: Budget,
    signal: AbortSignal,
    allowDelegation = false,
    availableAgents?: Array<{ key: string; name: string; role: string }>,
  ): Promise<{ output: string; usage: Usage; costUsd: number; toolCalls: string[] }> {
    const startedAt = now();
    this.ctx.db.run(
      "UPDATE orchestration_tasks SET status = 'running', attempts = attempts + 1, started_at = ? WHERE id = ?",
      startedAt,
      task.id,
    );
    this.emit('task_started', { taskId: task.id, agentKey: agent.key, title: task.title });
    try {
      const result = await runAgent({
        ctx: this.ctx,
        userId: this.runUserId(),
        runId: this.runId,
        source: 'orchestration',
        agent,
        objective: this.runObjective(),
        task: task.instruction,
        context,
        budget,
        signal,
        allowDelegation,
        availableAgents,
      });
      const finishedAt = now();
      this.ctx.db.run(
        `UPDATE orchestration_tasks SET status = 'succeeded', output = ?, usage = ?, finished_at = ?
         WHERE id = ?`,
        result.output,
        JSON.stringify(result.usage),
        finishedAt,
        task.id,
      );
      this.emit('task_finished', {
        taskId: task.id,
        agentKey: agent.key,
        status: 'succeeded',
        usage: result.usage,
        costUsd: result.costUsd,
        output: truncate(result.output, 2000),
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.ctx.db.run(
        "UPDATE orchestration_tasks SET status = 'failed', error = ?, finished_at = ? WHERE id = ?",
        truncate(message, 2000),
        now(),
        task.id,
      );
      this.emit('task_finished', {
        taskId: task.id,
        agentKey: agent.key,
        status: 'failed',
        error: message,
      });
      throw error;
    }
  }

  private runCache: { userId: string; objective: string } | null = null;

  setRun(userId: string, objective: string): void {
    this.runCache = { userId, objective };
  }

  private runUserId(): string {
    return this.runCache?.userId ?? '';
  }

  private runObjective(): string {
    return this.runCache?.objective ?? '';
  }
}

function toTaskView(row: OrchestrationTaskRow): TaskView {
  return {
    id: row.id,
    agentKey: row.agent_key,
    agentName: row.agent_name,
    title: row.title,
    instruction: row.instruction,
    status: row.status as TaskView['status'],
    attempts: row.attempts,
    output: row.output,
    error: row.error,
    usage: parseJson<Usage | null>(row.usage, null),
    dependsOn: parseJson<string[]>(row.depends_on, []),
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export function orchestrationRunView(
  ctx: AppContext,
  userId: string,
  runId: string,
): OrchestrationRunView {
  const run = ctx.db.get<OrchestrationRunRow>(
    'SELECT * FROM orchestration_runs WHERE id = ? AND user_id = ?',
    runId,
    userId,
  );
  if (!run) throw notFound('Orchestration run not found');
  const tasks = ctx.db.all<OrchestrationTaskRow>(
    'SELECT * FROM orchestration_tasks WHERE run_id = ? ORDER BY position ASC',
    runId,
  );
  const messages = ctx.db.all<{
    id: string;
    from_agent: string;
    to_agent: string | null;
    kind: string;
    content: string;
    created_at: string;
  }>('SELECT * FROM orchestration_messages WHERE run_id = ? ORDER BY created_at ASC', runId);
  const usage = parseJson<Usage>(run.usage, { inputTokens: 0, outputTokens: 0, totalTokens: 0 });
  return {
    id: run.id,
    objective: run.objective,
    strategy: run.strategy as OrchestrationStrategy,
    status: run.status as RunStatus,
    agents: parseJson<AgentSpec[]>(run.agents, []),
    limits: parseJson<RunLimits>(run.limits, DEFAULT_LIMITS),
    tasks: tasks.map(toTaskView),
    messages: messages.map((m) => ({
      id: m.id,
      fromAgent: m.from_agent,
      toAgent: m.to_agent,
      kind: m.kind,
      content: m.content,
      createdAt: m.created_at,
    })),
    board: listTeamBoardEntries(ctx, userId, 'orchestration', runId, 100),
    result: run.result,
    error: run.error,
    usage,
    costUsd: run.cost_usd,
    startedAt: run.started_at,
    finishedAt: run.finished_at,
    createdAt: run.created_at,
  };
}

function extractPlan(text: string, agentKeys: Set<string>): Array<{ agent: string; title: string; task: string }> {
  const candidates: string[] = [];
  const objectMatch = /\{[\s\S]*\}/.exec(text);
  if (objectMatch) candidates.push(objectMatch[0]);
  const arrayMatch = /\[[\s\S]*\]/.exec(text);
  if (arrayMatch) candidates.push(arrayMatch[0]);
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : (parsed as { subtasks?: unknown[] }).subtasks ?? [];
      if (!Array.isArray(list)) continue;
      const items = list
        .map((item) => {
          const record = item as Record<string, unknown>;
          const agent = String(record.agent ?? record.agentKey ?? '');
          if (!agentKeys.has(agent)) return null;
          return {
            agent,
            title: String(record.title ?? 'Subtask').slice(0, 120),
            task: String(record.task ?? record.instruction ?? ''),
          };
        })
        .filter((item): item is { agent: string; title: string; task: string } => Boolean(item && item.task));
      if (items.length > 0) return items;
    } catch {
      /* try next candidate */
    }
  }
  return [];
}

export async function executeOrchestration(
  ctx: AppContext,
  userId: string,
  runId: string,
  signal: AbortSignal,
): Promise<void> {
  const run = ctx.db.get<OrchestrationRunRow>(
    'SELECT * FROM orchestration_runs WHERE id = ? AND user_id = ?',
    runId,
    userId,
  );
  if (!run) throw notFound('Orchestration run not found');
  const agents = parseJson<AgentSpec[]>(run.agents, []);
  const limits = parseJson<RunLimits>(run.limits, DEFAULT_LIMITS);
  const budget = createBudget(limits);
  const recorder = new Recorder(ctx, runId);
  recorder.setRun(userId, run.objective);
  const strategy = run.strategy as OrchestrationStrategy;

  const setRun = (fields: {
    status?: RunStatus;
    result?: string | null;
    error?: string | null;
    startedAt?: string | null;
    finishedAt?: string | null;
  }) => {
    const current = ctx.db.get<OrchestrationRunRow>('SELECT * FROM orchestration_runs WHERE id = ?', runId);
    if (!current) return;
    ctx.db.run(
      'UPDATE orchestration_runs SET status = ?, result = ?, error = ?, started_at = ?, finished_at = ? WHERE id = ?',
      fields.status ?? current.status,
      fields.result === undefined ? current.result : fields.result,
      fields.error === undefined ? current.error : fields.error,
      fields.startedAt === undefined ? current.started_at : fields.startedAt,
      fields.finishedAt === undefined ? current.finished_at : fields.finishedAt,
      runId,
    );
  };

  setRun({ status: 'running', startedAt: now() });
  recorder.emit('run_started', { runId, strategy, objective: run.objective });
  metrics.inc('hacinghub_orchestration_runs_total', { strategy });

  const availableAgents = agents.map((a) => ({ key: a.key, name: a.name, role: a.role }));
  let finalResult = '';

  try {
    if (strategy === 'sequential') {
      let context = '';
      for (const agent of agents) {
        assertBudget(budget, signal);
        const instruction = [
          `Objective: ${run.objective}`,
          agent.role ? `Your role: ${agent.role}` : '',
          context ? `Previous agent output:\n${context}` : 'You are the first agent in the sequence.',
          'Complete your part of the objective.',
        ]
          .filter(Boolean)
          .join('\n\n');
        const task = recorder.createTask(agent, `${agent.name} — sequential step`, instruction);
        const result = await recorder.executeTask(task, agent, context, budget, signal, false, availableAgents);
        recorder.message(agent.key, null, 'result', result.output);
        context = context ? `${context}\n\n[${agent.name}]\n${result.output}` : `[${agent.name}]\n${result.output}`;
        finalResult = result.output;
      }
    } else if (strategy === 'parallel') {
      const tasks = agents.map((agent) => {
        const instruction = [
          `Objective: ${run.objective}`,
          agent.role ? `Your role: ${agent.role}` : '',
          'Work independently on the objective from your perspective.',
        ]
          .filter(Boolean)
          .join('\n\n');
        return { agent, task: recorder.createTask(agent, `${agent.name} — parallel task`, instruction) };
      });
      const results = await Promise.allSettled(
        tasks.map(({ agent, task }) => recorder.executeTask(task, agent, '', budget, signal, false, availableAgents)),
      );
      const outputs: string[] = [];
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          const agent = tasks[index]!.agent;
          recorder.message(agent.key, null, 'result', result.value.output);
          outputs.push(`[${agent.name}]\n${result.value.output}`);
        }
      });
      if (outputs.length === 0) throw new Error('All parallel tasks failed');
      if (agents.length === 1) {
        finalResult = outputs[0] ?? '';
      } else {
        const synthesizer = agents[0]!;
        const instruction = [
          `Objective: ${run.objective}`,
          'Synthesize these independent contributions into one coherent answer. Resolve disagreements explicitly.',
          outputs.join('\n\n'),
        ].join('\n\n');
        const task = recorder.createTask(synthesizer, 'Synthesis', instruction);
        const result = await recorder.executeTask(task, synthesizer, outputs.join('\n\n'), budget, signal, false, availableAgents);
        recorder.message(synthesizer.key, null, 'synthesis', result.output);
        finalResult = result.output;
      }
    } else if (strategy === 'coordinator') {
      const coordinator = agents[0]!;
      const workers = agents.slice(1);
      const planInstruction = [
        `Objective: ${run.objective}`,
        'You are the coordinator. Decompose the objective into concrete subtasks.',
        workers.length
          ? `Assign them to these agents:\n${workers.map((a) => `- ${a.key}: ${a.name} (${a.role || 'agent'})`).join('\n')}`
          : 'There are no worker agents; produce the plan for yourself.',
        'Respond with only JSON of the form:',
        '{"subtasks":[{"agent":"agentKey","title":"short title","task":"detailed instruction"}]}',
      ].join('\n\n');
      const planTask = recorder.createTask(coordinator, 'Planning', planInstruction);
      const planResult = await recorder.executeTask(planTask, coordinator, '', budget, signal, false, availableAgents);
      recorder.message(coordinator.key, null, 'plan', planResult.output);
      const validKeys = new Set(agents.map((a) => a.key));
      let plan = extractPlan(planResult.output, validKeys);
      if (plan.length === 0) {
        plan = (workers.length ? workers : [coordinator]).map((agent) => ({
          agent: agent.key,
          title: `${agent.name} — assigned subtask`,
          task: `${run.objective}\n\nContribute from the perspective of ${agent.role || agent.name}.`,
        }));
      }
      const outputs: string[] = [`[Plan]\n${planResult.output}`];
      for (const item of plan) {
        assertBudget(budget, signal);
        const agent = agentByName(agents, item.agent);
        if (!agent) continue;
        const task = recorder.createTask(agent, item.title, `${item.task}\n\nOverall objective: ${run.objective}`);
        const result = await recorder.executeTask(task, agent, outputs.join('\n\n'), budget, signal, false, availableAgents);
        recorder.message(agent.key, coordinator.key, 'result', result.output);
        outputs.push(`[${agent.name}]\n${result.output}`);
      }
      const synthesisInstruction = [
        `Objective: ${run.objective}`,
        'You are the coordinator. Consolidate the worker results into the final deliverable.',
        outputs.join('\n\n'),
      ].join('\n\n');
      const synthesisTask = recorder.createTask(coordinator, 'Consolidation', synthesisInstruction);
      const synthesis = await recorder.executeTask(synthesisTask, coordinator, outputs.join('\n\n'), budget, signal, false, availableAgents);
      recorder.message(coordinator.key, null, 'final', synthesis.output);
      finalResult = synthesis.output;
    } else if (strategy === 'collaborative') {
      const rounds = 2;
      let shared = '';
      for (let round = 1; round <= rounds; round += 1) {
        for (const agent of agents) {
          assertBudget(budget, signal);
          const instruction = [
            `Objective: ${run.objective}`,
            `Collaborative round ${round} of ${rounds}.`,
            agent.role ? `Your role: ${agent.role}` : '',
            shared ? `Shared discussion so far:\n${shared}` : 'You are opening the discussion.',
            'Add new value, correct mistakes, and avoid repeating what is already covered.',
          ]
            .filter(Boolean)
            .join('\n\n');
          const task = recorder.createTask(agent, `${agent.name} — round ${round}`, instruction);
          const result = await recorder.executeTask(task, agent, shared, budget, signal, false, availableAgents);
          recorder.message(agent.key, null, 'contribution', result.output);
          shared = shared ? `${shared}\n\n[${agent.name}]\n${result.output}` : `[${agent.name}]\n${result.output}`;
        }
      }
      const synthesizer = agents[0]!;
      const instruction = [
        `Objective: ${run.objective}`,
        'Consolidate the collaborative discussion into a final answer. Attribute key points where useful.',
        shared,
      ].join('\n\n');
      const task = recorder.createTask(synthesizer, 'Collaborative synthesis', instruction);
      const result = await recorder.executeTask(task, synthesizer, shared, budget, signal, false, availableAgents);
      finalResult = result.output;
    } else if (strategy === 'review') {
      const reviewer =
        agentByName(agents, run.review_agent_key ?? '') ?? agents[agents.length - 1]!;
      const producers = agents.filter((a) => a.key !== reviewer.key);
      const actualProducers = producers.length ? producers : [reviewer];
      const tasks = actualProducers.map((agent) => {
        const instruction = [
          `Objective: ${run.objective}`,
          agent.role ? `Your role: ${agent.role}` : '',
          'Produce a complete draft. It will be reviewed and consolidated.',
        ]
          .filter(Boolean)
          .join('\n\n');
        return { agent, task: recorder.createTask(agent, `${agent.name} — draft`, instruction) };
      });
      const results = await Promise.allSettled(
        tasks.map(({ agent, task }) => recorder.executeTask(task, agent, '', budget, signal, false, availableAgents)),
      );
      const drafts: string[] = [];
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          const agent = tasks[index]!.agent;
          recorder.message(agent.key, reviewer.key, 'draft', result.value.output);
          drafts.push(`[${agent.name}]\n${result.value.output}`);
        }
      });
      if (drafts.length === 0) throw new Error('All draft tasks failed');
      const reviewInstruction = [
        `Objective: ${run.objective}`,
        'You are the reviewer. Critique the drafts, correct errors, and produce the final consolidated answer.',
        drafts.join('\n\n'),
      ].join('\n\n');
      const reviewTask = recorder.createTask(reviewer, 'Review and consolidate', reviewInstruction);
      const review = await recorder.executeTask(reviewTask, reviewer, drafts.join('\n\n'), budget, signal, false, availableAgents);
      recorder.message(reviewer.key, null, 'final', review.output);
      finalResult = review.output;
    } else {
      throw new Error(`Unsupported strategy: ${strategy}`);
    }

    const usage = budget.usage;
    setRun({ status: 'succeeded', result: finalResult, error: null, finishedAt: now() });
    ctx.db.run(
      'UPDATE orchestration_runs SET usage = ?, cost_usd = ? WHERE id = ?',
      JSON.stringify(usage),
      budget.costUsd,
      runId,
    );
    recorder.emit('run_finished', {
      status: 'succeeded',
      usage,
      costUsd: budget.costUsd,
      result: truncate(finalResult, 4000),
    });
    metrics.inc('hacinghub_orchestration_completed_total', { status: 'succeeded' });
  } catch (error) {
    const aborted = signal.aborted;
    const message = error instanceof Error ? error.message : String(error);
    const status: RunStatus = aborted ? 'cancelled' : 'failed';
    const usage = budget.usage;
    setRun({
      status,
      error: aborted ? 'Run cancelled' : message,
      finishedAt: now(),
    });
    ctx.db.run(
      'UPDATE orchestration_runs SET usage = ?, cost_usd = ? WHERE id = ?',
      JSON.stringify(usage),
      budget.costUsd,
      runId,
    );
    recorder.emit('run_finished', {
      status,
      error: aborted ? 'Run cancelled' : message,
      usage,
      costUsd: budget.costUsd,
    });
    metrics.inc('hacinghub_orchestration_completed_total', { status });
    if (error instanceof BudgetExceededError) {
      recorder.emit('budget_exceeded', { message });
    }
  } finally {
    controllers.delete(runId);
  }
}

export function startOrchestration(
  ctx: AppContext,
  userId: string,
  runId: string,
): void {
  const controller = new AbortController();
  controllers.set(runId, controller);
  setImmediate(() => {
    executeOrchestration(ctx, userId, runId, controller.signal).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      ctx.db.run(
        "UPDATE orchestration_runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?",
        message,
        now(),
        runId,
      );
      ctx.bus.publish(`orchestration:${runId}`, {
        event: 'run_finished',
        data: { status: 'failed', error: message },
      });
    });
  });
}

export function cancelOrchestration(ctx: AppContext, userId: string, runId: string): boolean {
  const run = ctx.db.get<OrchestrationRunRow>(
    'SELECT * FROM orchestration_runs WHERE id = ? AND user_id = ?',
    runId,
    userId,
  );
  if (!run) throw notFound('Orchestration run not found');
  const controller = controllers.get(runId);
  if (controller) {
    controller.abort();
    return true;
  }
  if (run.status === 'queued' || run.status === 'running' || run.status === 'paused') {
    ctx.db.run(
      "UPDATE orchestration_runs SET status = 'cancelled', error = 'Run cancelled', finished_at = ? WHERE id = ?",
      now(),
      runId,
    );
    ctx.bus.publish(`orchestration:${runId}`, { event: 'run_finished', data: { status: 'cancelled' } });
    return true;
  }
  return false;
}

export { DEFAULT_LIMITS, addUsage };
