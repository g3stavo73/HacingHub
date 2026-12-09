import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Ban,
  Boxes,
  CheckCircle2,
  GitBranch,
  Layers,
  MessageCircle,
  Network,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  Workflow,
  XCircle,
} from 'lucide-react';
import type {
  AgentSpec,
  OrchestrationRunView,
  OrchestrationStrategy,
} from '@hacinghub/shared';
import { api, streamSse } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { AgentEditor, makeAgent } from '../components/AgentEditor';
import { Badge, EmptyState, ErrorBanner, Field, PageHead, Spinner, StatusBadge } from '../components/ui';
import { ServerRequired } from '../components/ServerRequired';
import { Markdown } from '../components/Markdown';
import { ProviderLogo } from '../components/ProviderLogo';
import { formatCost, formatMs, formatNumber, timeAgo } from '../lib/format';

const STRATEGIES: Array<{
  value: OrchestrationStrategy;
  label: string;
  description: string;
  icon: typeof Workflow;
}> = [
  {
    value: 'sequential',
    label: 'Sequential',
    description: 'Each agent receives the previous result and builds on it in order.',
    icon: ArrowRight,
  },
  {
    value: 'parallel',
    label: 'Parallel',
    description: 'Every agent works on the objective at the same time; results are merged.',
    icon: Layers,
  },
  {
    value: 'coordinator',
    label: 'Coordinator',
    description: 'The first agent decomposes the objective, assigns work and consolidates.',
    icon: Network,
  },
  {
    value: 'collaborative',
    label: 'Collaborative',
    description: 'Agents share a discussion transcript and contribute from multiple perspectives.',
    icon: Users,
  },
  {
    value: 'review',
    label: 'Review',
    description: 'Producers draft, a designated reviewer validates, then results are consolidated.',
    icon: ShieldCheck,
  },
];

interface LaunchForm {
  objective: string;
  strategy: OrchestrationStrategy;
  agents: AgentSpec[];
  reviewAgentKey: string;
  maxSteps: string;
  maxTokens: string;
  timeoutMs: string;
  retries: string;
}

function initialForm(): LaunchForm {
  return {
    objective: '',
    strategy: 'sequential',
    agents: [makeAgent(1), makeAgent(2)],
    reviewAgentKey: '',
    maxSteps: '24',
    maxTokens: '400000',
    timeoutMs: '600000',
    retries: '1',
  };
}

export function Orchestration() {
  const { models } = usePlatform();
  const { serverConnected } = useAuth();
  const { push } = useToast();
  const [runs, setRuns] = useState<OrchestrationRunView[]>([]);
  const [active, setActive] = useState<OrchestrationRunView | null>(null);
  const [form, setForm] = useState<LaunchForm>(initialForm);
  const [composerOpen, setComposerOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [tab, setTab] = useState<'tasks' | 'messages' | 'board'>('tasks');
  const pollRef = useRef<number | undefined>(undefined);

  const enabledModels = useMemo(() => models.filter((model) => model.enabled), [models]);
  const modelById = useMemo(() => new Map(models.map((model) => [model.id, model])), [models]);
  const activeAgentByKey = useMemo(
    () => new Map((active?.agents ?? []).map((agent) => [agent.key, agent])),
    [active],
  );

  useEffect(() => {
    if (!enabledModels.length) return;
    setForm((current) => {
      let changed = false;
      const agents = current.agents.map((agent) => {
        if (agent.modelRecordId) return agent;
        changed = true;
        return { ...agent, modelRecordId: enabledModels[0]?.id ?? '' };
      });
      return changed ? { ...current, agents } : current;
    });
  }, [enabledModels]);

  const loadRuns = useCallback(async () => {
    if (!serverConnected) return [];
    try {
      const list = await api<OrchestrationRunView[]>('/orchestrations?limit=50');
      setRuns(list);
      return list;
    } catch (caught) {
      setError(caught);
      return [];
    }
  }, [serverConnected]);

  const loadRun = useCallback(async (id: string) => {
    if (!serverConnected) return null;
    try {
      const run = await api<OrchestrationRunView>(`/orchestrations/${id}`);
      setActive(run);
      return run;
    } catch (caught) {
      setError(caught);
      return null;
    }
  }, [serverConnected]);

  useEffect(() => {
    if (!serverConnected) return;
    void loadRuns();
    return () => window.clearInterval(pollRef.current);
  }, [loadRuns, serverConnected]);

  useEffect(() => {
    const run = active;
    if (!run || !['queued', 'running'].includes(run.status)) return;
    const controller = new AbortController();
    let debounce: number | undefined;
    const refetch = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        void loadRun(run.id).then((next) => {
          if (next && !['queued', 'running'].includes(next.status)) void loadRuns();
        });
      }, 220);
    };
    void streamSse(`/orchestrations/${run.id}/events`, { signal: controller.signal }, {
      onEvent: () => refetch(),
    }).catch(() => undefined);
    pollRef.current = window.setInterval(refetch, 2500);
    return () => {
      controller.abort();
      window.clearInterval(pollRef.current);
      window.clearTimeout(debounce);
    };
  }, [active?.id, active?.status, loadRun, loadRuns]);

  const launch = async () => {
    setError(null);
    if (!form.objective.trim()) {
      setError(new Error('An objective is required'));
      return;
    }
    if (form.agents.length === 0) {
      setError(new Error('Add at least one agent'));
      return;
    }
    for (const agent of form.agents) {
      if (!agent.modelRecordId) {
        setError(new Error(`Agent ${agent.name || agent.key} has no model`));
        return;
      }
    }
    const keys = new Set<string>();
    for (const agent of form.agents) {
      if (keys.has(agent.key)) {
        setError(new Error(`Duplicate agent key: ${agent.key}`));
        return;
      }
      keys.add(agent.key);
    }
    if (form.strategy === 'review' && !keys.has(form.reviewAgentKey)) {
      setError(new Error('Select a reviewer agent for the review strategy'));
      return;
    }
    setBusy(true);
    try {
      const run = await api<OrchestrationRunView>('/orchestrations', {
        method: 'POST',
        body: {
          objective: form.objective.trim(),
          strategy: form.strategy,
          agents: form.agents,
          reviewAgentKey: form.strategy === 'review' ? form.reviewAgentKey : undefined,
          limits: {
            maxSteps: Number(form.maxSteps) || 24,
            maxTokens: Number(form.maxTokens) || 400_000,
            timeoutMs: Number(form.timeoutMs) || 600_000,
            maxToolCalls: 60,
            retries: Number(form.retries) || 0,
          },
        },
      });
      setActive(run);
      setComposerOpen(false);
      await loadRuns();
      push('success', 'Orchestration launched', `${run.agents.length} agents · ${run.strategy}`);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!active) return;
    try {
      await api(`/orchestrations/${active.id}/cancel`, { method: 'POST' });
      await loadRun(active.id);
      await loadRuns();
      push('info', 'Cancellation requested');
    } catch (caught) {
      setError(caught);
    }
  };

  const restart = async () => {
    if (!active) return;
    try {
      const run = await api<OrchestrationRunView>(`/orchestrations/${active.id}/start`, { method: 'POST' });
      setActive(run);
      await loadRuns();
      push('info', 'Run restarted');
    } catch (caught) {
      setError(caught);
    }
  };

  const remove = async () => {
    if (!active) return;
    if (!window.confirm('Delete this orchestration run and its tasks?')) return;
    try {
      await api(`/orchestrations/${active.id}`, { method: 'DELETE' });
      setActive(null);
      await loadRuns();
      push('success', 'Run deleted');
    } catch (caught) {
      setError(caught);
    }
  };

  const updateForm = (patch: Partial<LaunchForm>) => setForm((current) => ({ ...current, ...patch }));

  const duration = (run: OrchestrationRunView) => {
    if (!run.startedAt) return '—';
    const end = run.finishedAt ? new Date(run.finishedAt).getTime() : Date.now();
    const ms = Math.max(0, end - new Date(run.startedAt).getTime());
    return formatMs(ms);
  };

  const completedTasks = active?.tasks.filter((task) => task.status === 'succeeded').length ?? 0;
  const runningTasks = active?.tasks.filter((task) => task.status === 'running').length ?? 0;

  const agentTaskStatus = (agentKey: string): 'done' | 'running' | 'failed' | 'idle' => {
    const tasks = active?.tasks.filter((task) => task.agentKey === agentKey) ?? [];
    if (tasks.some((task) => task.status === 'running')) return 'running';
    if (tasks.some((task) => task.status === 'failed')) return 'failed';
    if (tasks.length > 0 && tasks.every((task) => task.status === 'succeeded')) return 'done';
    return 'idle';
  };

  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Workspace · Orchestra"
          title="Multi-agent collaboration"
          description="Launch a team of agents once a server is connected."
        />
        <ServerRequired
          page="Orchestration"
          description="Agent teams run on a HacingHub server. The dashboard demo still works in your browser."
        />
      </>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="Workspace · Orchestra"
        title="Multi-agent collaboration"
        description="Give HacingHub an objective and a collaboration strategy. The runtime assigns tasks, shares context, records every agent message and consolidates the result."
        actions={
          <>
            <Link className="btn" to="/systems">
              <Boxes /> Custom systems
            </Link>
            <button className="btn" onClick={() => setComposerOpen((open) => !open)}>
              <Workflow /> New orchestration
            </button>
          </>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void loadRuns()} />
        </div>
      )}

      <div className="run-layout">
        <aside className="col" style={{ gap: 10 }}>
          <div className="row-between">
            <div className="section-title" style={{ margin: 0 }}>
              Run history
            </div>
            <Badge>{runs.length}</Badge>
          </div>
          <div className="run-list">
            {runs.length ? (
              runs.map((run) => (
                <div
                  key={run.id}
                  className={`run-item ${active?.id === run.id ? 'active' : ''}`}
                  onClick={() => { setComposerOpen(false); void loadRun(run.id); }}
                >
                  <div className="row-between" style={{ gap: 7 }}>
                    <span className="small truncate" style={{ fontWeight: 620 }}>
                      {run.objective}
                    </span>
                    <StatusBadge status={run.status} />
                  </div>
                  <div className="row-between">
                    <span className="tiny dim">
                      {run.strategy} · {run.agents.length} agents · {run.tasks.length} tasks
                    </span>
                    <span className="tiny dim">{timeAgo(run.createdAt)}</span>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState
                icon={<Workflow />}
                title="No orchestration runs yet"
                description="Launch your first team to see it here."
              />
            )}
          </div>
        </aside>

        <section className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <h3>
                <GitBranch size={14} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--accent-2)' }} />
                Orchestration composer
              </h3>
              <button className="btn btn-sm btn-ghost" onClick={() => setComposerOpen((open) => !open)}>
                {composerOpen ? 'Hide composer' : 'Show composer'}
              </button>
            </div>
            {composerOpen && (
              <div className="card-body col" style={{ gap: 15 }}>
                <Field label="Objective" hint="what the team must accomplish">
                  <textarea
                    className="textarea"
                    value={form.objective}
                    onChange={(event) => updateForm({ objective: event.target.value })}
                    placeholder="e.g. Research the trade-offs of three database options and produce a decision memo"
                    maxLength={100_000}
                    style={{ minHeight: 92 }}
                  />
                </Field>

                <div>
                  <div className="small" style={{ fontWeight: 620, marginBottom: 8 }}>
                    Collaboration strategy
                  </div>
                  <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
                    {STRATEGIES.map((strategy) => {
                      const Icon = strategy.icon;
                      const selected = form.strategy === strategy.value;
                      return (
                        <button
                          key={strategy.value}
                          type="button"
                          className={`card card-pad ws-strategy-card ${selected ? 'selected' : ''}`}
                          onClick={() => updateForm({ strategy: strategy.value })}
                          aria-pressed={selected}
                        >
                          <div className="row-between">
                            <Icon size={15} style={{ color: selected ? 'var(--accent)' : 'var(--muted)' }} />
                            {selected && <Badge tone="accent">selected</Badge>}
                          </div>
                          <div className="small mt-8" style={{ fontWeight: 650 }}>
                            {strategy.label}
                          </div>
                          <div className="tiny dim mt-8">{strategy.description}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {form.strategy === 'review' && (
                  <Field label="Reviewer agent" hint="must be one of the agent keys below">
                    <select
                      className="select"
                      value={form.reviewAgentKey}
                      onChange={(event) => updateForm({ reviewAgentKey: event.target.value })}
                    >
                      <option value="">Select reviewer</option>
                      {form.agents.map((agent) => (
                        <option key={agent.key} value={agent.key}>
                          {agent.name} ({agent.key})
                        </option>
                      ))}
                    </select>
                  </Field>
                )}

                <div>
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <span className="small" style={{ fontWeight: 620 }}>
                      Agents
                    </span>
                    <span className="tiny dim">
                      {form.strategy === 'coordinator' ? 'First agent coordinates the team' : 'Each agent runs with its own model and tools'}
                    </span>
                  </div>
                  <AgentEditor agents={form.agents} onChange={(agents) => updateForm({ agents })} />
                </div>

                <details className="card card-pad" style={{ background: 'var(--bg-soft)' }}>
                  <summary className="small" style={{ cursor: 'pointer', fontWeight: 620 }}>
                    Execution limits
                  </summary>
                  <div className="form-grid mt-12">
                    <Field label="Max steps">
                      <input
                        className="input"
                        type="number"
                        min={1}
                        value={form.maxSteps}
                        onChange={(event) => updateForm({ maxSteps: event.target.value })}
                      />
                    </Field>
                    <Field label="Max tokens">
                      <input
                        className="input"
                        type="number"
                        min={0}
                        value={form.maxTokens}
                        onChange={(event) => updateForm({ maxTokens: event.target.value })}
                      />
                    </Field>
                    <Field label="Timeout (ms)">
                      <input
                        className="input"
                        type="number"
                        min={1000}
                        value={form.timeoutMs}
                        onChange={(event) => updateForm({ timeoutMs: event.target.value })}
                      />
                    </Field>
                    <Field label="Retries per task">
                      <input
                        className="input"
                        type="number"
                        min={0}
                        max={5}
                        value={form.retries}
                        onChange={(event) => updateForm({ retries: event.target.value })}
                      />
                    </Field>
                  </div>
                </details>

                <div className="row-between">
                  <span className="tiny dim">
                    {enabledModels.length
                      ? 'Runs are recorded with per-task output, usage, cost and agent messages.'
                      : 'Add a provider and model before launching an orchestration.'}
                  </span>
                  <button className="btn btn-primary" onClick={() => void launch()} disabled={busy}>
                    {busy ? <span className="spinner" /> : <Play size={14} />} Launch orchestration
                  </button>
                </div>
              </div>
            )}
          </div>

          {active ? (
            <>
              <div className="card">
                <div className="card-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <StatusBadge status={active.status} />
                      <Badge tone="violet">{active.strategy}</Badge>
                      <span className="tiny dim">
                        {completedTasks}/{active.tasks.length} tasks · {formatNumber(active.usage.totalTokens)} tokens ·{' '}
                        {formatCost(active.costUsd)} · {duration(active)}
                      </span>
                    </div>
                    <h3 className="mt-8" style={{ fontSize: 15 }}>
                      {active.objective}
                    </h3>
                    <div className="tiny dim mt-8">
                      Started {active.startedAt ? timeAgo(active.startedAt) : '—'} ·{' '}
                      {active.agents.length} agents
                    </div>
                  </div>
                  <div className="row" style={{ gap: 5 }}>
                    {['queued', 'running'].includes(active.status) ? (
                      <button className="btn btn-sm btn-danger" onClick={() => void cancel()}>
                        <Ban size={13} /> Cancel
                      </button>
                    ) : (
                      <button className="btn btn-sm" onClick={() => void restart()}>
                        <RefreshCw size={13} /> Re-run
                      </button>
                    )}
                    <button className="icon-btn" onClick={() => void remove()} title="Delete run">
                      <Trash2 />
                    </button>
                  </div>
                </div>
                <div className="card-body">
                  <div className="agent-ensemble">
                    {active.agents.map((agent) => {
                      const model = modelById.get(agent.modelRecordId);
                      return (
                        <div className="agent-chip" key={agent.key}>
                          <ProviderLogo
                            kind={model?.providerKind}
                            modelId={model?.modelId}
                            displayName={model?.displayName}
                            size={22}
                          />
                          <span className="truncate">{agent.name}</span>
                          <span className="tiny dim truncate">{model?.displayName ?? 'no model'}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="ws-progress" style={{ marginTop: 12 }}>
                    <span className="tiny dim" style={{ whiteSpace: 'nowrap' }}>
                      {completedTasks}/{active.tasks.length} tasks
                      {runningTasks > 0 ? ` · ${runningTasks} running` : ''}
                    </span>
                    <div
                      className="ws-progress-track"
                      role="progressbar"
                      aria-valuenow={active.tasks.length ? Math.round((completedTasks / active.tasks.length) * 100) : 0}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="ws-progress-fill"
                        style={{
                          width: active.tasks.length ? `${(completedTasks / active.tasks.length) * 100}%` : '0%',
                        }}
                      />
                    </div>
                  </div>
                  <div className="ws-flow" style={{ marginTop: 12 }} aria-label="Execution flow">
                    {active.agents.map((agent, index) => {
                      const status = agentTaskStatus(agent.key);
                      const isCoordinator = active.strategy === 'coordinator' && index === 0;
                      return (
                        <span key={agent.key} style={{ display: 'flex', alignItems: 'center' }}>
                          {index > 0 && active.strategy === 'sequential' && (
                            <span className="ws-flow-arrow">
                              <ArrowRight size={13} />
                            </span>
                          )}
                          <span
                            className={`ws-flow-step ${status === 'running' ? 'is-running' : status === 'done' ? 'is-done' : status === 'failed' ? 'is-failed' : ''}`}
                          >
                            <span className="dot" />
                            <span className="truncate">{agent.name}</span>
                            {isCoordinator && <span className="ws-flow-role">Coordinator</span>}
                            {active.strategy === 'parallel' && <span className="tiny dim">parallel</span>}
                          </span>
                        </span>
                      );
                    })}
                    {active.strategy === 'collaborative' && (
                      <span className="tiny dim" style={{ alignSelf: 'center', marginLeft: 8 }}>
                        Agents share one discussion transcript
                      </span>
                    )}
                    {active.strategy === 'review' && (
                      <span className="tiny dim" style={{ alignSelf: 'center', marginLeft: 8 }}>
                        Producers draft, the reviewer validates
                      </span>
                    )}
                  </div>
                  {active.result ? (
                    <>
                      <div className="section-title">
                        <CheckCircle2 size={13} style={{ color: 'var(--ok)' }} /> Consolidated result
                      </div>
                      <div
                        className="card card-pad"
                        style={{ background: 'var(--bg-soft)', maxHeight: 420, overflowY: 'auto' }}
                      >
                        <Markdown content={active.result} />
                      </div>
                    </>
                  ) : active.error ? (
                    <div className="card card-pad" style={{ borderColor: 'rgba(251,113,133,0.35)' }}>
                      <div className="row" style={{ gap: 7, color: 'var(--danger)' }}>
                        <XCircle size={15} />
                        <span className="small" style={{ fontWeight: 620 }}>
                          Run failed
                        </span>
                      </div>
                      <p className="tiny mono mt-8" style={{ whiteSpace: 'pre-wrap' }}>
                        {active.error}
                      </p>
                    </div>
                  ) : ['queued', 'running'].includes(active.status) ? (
                    <div className="row" style={{ gap: 10 }}>
                      <Spinner />
                      <span className="small muted">
                        The team is executing. Tasks and messages update live via SSE.
                      </span>
                    </div>
                  ) : (
                    <span className="small muted">No result was produced.</span>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div className="tabs" style={{ margin: 0, borderBottom: 0 }}>
                    <button className={`tab ${tab === 'tasks' ? 'active' : ''}`} onClick={() => setTab('tasks')}>
                      Tasks ({active.tasks.length})
                    </button>
                    <button
                      className={`tab ${tab === 'messages' ? 'active' : ''}`}
                      onClick={() => setTab('messages')}
                    >
                      Agent messages ({active.messages.length})
                    </button>
                    <button
                      className={`tab ${tab === 'board' ? 'active' : ''}`}
                      onClick={() => setTab('board')}
                    >
                      Team board ({active.board.length})
                    </button>
                  </div>
                  <Badge tone={active.status === 'running' ? 'accent' : 'neutral'} dot>
                    {active.status === 'running' ? 'live' : 'recorded'}
                  </Badge>
                </div>
                <div className="card-body">
                  {tab === 'tasks' ? (
                    active.tasks.length ? (
                      <div className="timeline">
                        {active.tasks.map((task, index) => (
                          <div
                            className={`tl-item ${
                              task.status === 'succeeded'
                                ? 'ok'
                                : task.status === 'failed'
                                  ? 'fail'
                                  : task.status === 'running'
                                    ? 'run'
                                    : ''
                            }`}
                            key={task.id}
                          >
                            <div className="tl-marker">{index + 1}</div>
                            <div className="tl-card">
                              <div className="tl-head">
                                <div className="row" style={{ gap: 8, minWidth: 0 }}>
                                  {(() => {
                                    const agent = activeAgentByKey.get(task.agentKey);
                                    const model = modelById.get(agent?.modelRecordId ?? '');
                                    return (
                                      <ProviderLogo
                                        kind={model?.providerKind}
                                        modelId={model?.modelId}
                                        displayName={model?.displayName}
                                        size={24}
                                      />
                                    );
                                  })()}
                                  <div style={{ minWidth: 0 }}>
                                    <div className="tl-title truncate">{task.title}</div>
                                    <div className="tiny dim">
                                      {task.agentName} ({task.agentKey}) · attempt {task.attempts || 1}
                                      {task.usage ? ` · ${formatNumber(task.usage.totalTokens)} tokens` : ''}
                                    </div>
                                  </div>
                                </div>
                                <StatusBadge status={task.status} />
                              </div>
                              {task.error && <div className="error-text mt-8">{task.error}</div>}
                              {task.output && (
                                <div className="tl-body">
                                  <Markdown content={task.output} />
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState icon={<Activity />} title="No tasks yet" description="Tasks appear as the orchestrator plans work." />
                    )
                  ) : tab === 'messages' ? (
                    active.messages.length ? (
                      <div className="message-feed">
                        {active.messages.map((message) => (
                          <div className="feed-msg" key={message.id}>
                            <div className="feed-msg-head">
                              {(() => {
                                const agent = activeAgentByKey.get(message.fromAgent);
                                const model = modelById.get(agent?.modelRecordId ?? '');
                                return (
                                  <ProviderLogo
                                    kind={model?.providerKind}
                                    modelId={model?.modelId}
                                    displayName={model?.displayName}
                                    size={18}
                                  />
                                );
                              })()}
                              <strong>{message.fromAgent}</strong>
                              {message.toAgent && (
                                <>
                                  <ArrowRight size={11} /> <strong>{message.toAgent}</strong>
                                </>
                              )}
                              <Badge tone="blue">{message.kind}</Badge>
                            </div>
                            <div className="feed-msg-body">{message.content}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState
                        icon={<MessageCircle />}
                        title="No agent messages"
                        description="Inter-agent communication is recorded here when agents delegate or share context."
                      />
                    )
                  ) : active.board.length ? (
                    <div className="message-feed">
                      {active.board.map((entry) => (
                        <div className="feed-msg" key={entry.id}>
                          <div className="feed-msg-head">
                            <strong>{entry.agentKey}</strong>
                            <Badge tone="violet">{entry.kind}</Badge>
                            <span className="tiny dim">{timeAgo(entry.createdAt)}</span>
                          </div>
                          {entry.subject && (
                            <div className="tiny" style={{ fontWeight: 620, marginBottom: 4 }}>
                              {entry.subject}
                            </div>
                          )}
                          <div className="feed-msg-body">{entry.content}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<Users />}
                      title="Team board is empty"
                      description="Agents publish status, findings, questions and claims here with team_post. The board is refreshed before every agent step."
                    />
                  )}
                </div>
              </div>
            </>
          ) : !composerOpen ? (
            <div className="card">
              <EmptyState
                icon={<Workflow />}
                title="No orchestration selected"
                description="Launch a team or pick a previous run. Every strategy reports per-task status, usage and the consolidated result."
                action={
                  <button className="btn btn-primary" onClick={() => setComposerOpen(true)}>
                    <Workflow /> New orchestration
                  </button>
                }
              />
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
