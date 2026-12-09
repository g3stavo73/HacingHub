import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Check,
  Columns3,
  FlaskConical,
  Gauge,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import type { ComparisonView } from '@hacinghub/shared';
import { api, streamSse } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, Field, PageHead, Spinner, StatusBadge } from '../components/ui';
import { ServerRequired } from '../components/ServerRequired';
import { Markdown } from '../components/Markdown';
import { ProviderLogo } from '../components/ProviderLogo';
import { formatCost, formatMs, formatNumber, timeAgo } from '../lib/format';

interface ComposeState {
  prompt: string;
  systemPrompt: string;
  temperature: string;
  modelIds: string[];
}

const EMPTY_COMPOSE: ComposeState = { prompt: '', systemPrompt: '', temperature: '0.7', modelIds: [] };

export function Comparison() {
  const { models, refreshModels } = usePlatform();
  const { serverConnected } = useAuth();
  const { push } = useToast();
  const [history, setHistory] = useState<ComparisonView[]>([]);
  const [active, setActive] = useState<ComparisonView | null>(null);
  const [compose, setCompose] = useState<ComposeState>(EMPTY_COMPOSE);
  const [composerOpen, setComposerOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const streamRef = useRef<AbortController | null>(null);

  const enabledModels = useMemo(() => models.filter((model) => model.enabled), [models]);

  const loadHistory = useCallback(async () => {
    if (!serverConnected) return [];
    try {
      const list = await api<ComparisonView[]>('/comparisons?limit=50');
      setHistory(list);
      return list;
    } catch (caught) {
      setError(caught);
      return [];
    }
  }, [serverConnected]);

  const loadComparison = useCallback(async (id: string) => {
    if (!serverConnected) return null;
    try {
      const view = await api<ComparisonView>(`/comparisons/${id}`);
      setActive(view);
      return view;
    } catch (caught) {
      setError(caught);
      return null;
    }
  }, [serverConnected]);

  useEffect(() => {
    if (!serverConnected) return;
    void loadHistory();
  }, [loadHistory, serverConnected]);

  useEffect(() => {
    const selected = active;
    if (!selected || (selected.status !== 'running' && selected.status !== 'pending')) return;
    const controller = new AbortController();
    streamRef.current = controller;
    let debounce: number | undefined;
    const refetch = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        void loadComparison(selected.id).then((view) => {
          if (view && (view.status === 'completed' || view.status === 'failed')) void loadHistory();
        });
      }, 250);
    };
    void streamSse(`/comparisons/${selected.id}/events`, { signal: controller.signal }, {
      onEvent: () => refetch(),
    }).catch(() => undefined);

    const fallback = window.setInterval(refetch, 2500);
    return () => {
      controller.abort();
      window.clearInterval(fallback);
      window.clearTimeout(debounce);
    };
  }, [active?.id, active?.status, loadComparison, loadHistory]);

  const start = async () => {
    if (!compose.prompt.trim() || compose.modelIds.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api<ComparisonView>('/comparisons', {
        method: 'POST',
        body: {
          prompt: compose.prompt.trim(),
          systemPrompt: compose.systemPrompt.trim() || undefined,
          modelRecordIds: compose.modelIds,
          params: { temperature: Number(compose.temperature) || 0.7 },
        },
      });
      setActive(created);
      setCompose((current) => ({ ...current, prompt: '', systemPrompt: '' }));
      setComposerOpen(false);
      await loadHistory();
      push('success', 'Comparison started', `${compose.modelIds.length} models running`);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  const rerun = async () => {
    if (!active) return;
    try {
      const view = await api<ComparisonView>(`/comparisons/${active.id}/run`, { method: 'POST' });
      setActive(view);
      await loadHistory();
      push('info', 'Comparison re-running');
    } catch (caught) {
      setError(caught);
    }
  };

  const remove = async () => {
    if (!active) return;
    if (!window.confirm('Delete this comparison and its responses?')) return;
    try {
      await api(`/comparisons/${active.id}`, { method: 'DELETE' });
      setActive(null);
      await loadHistory();
      push('success', 'Comparison deleted');
    } catch (caught) {
      setError(caught);
    }
  };

  const evaluate = async () => {
    if (!active) return;
    setEvaluating(true);
    try {
      const result = await api<{ view: ComparisonView }>(`/comparisons/${active.id}/evaluate`, {
        method: 'POST',
      });
      setActive(result.view);
      await loadHistory();
      push('success', 'Responses evaluated', 'Metrics computed by the Python worker');
    } catch (caught) {
      setError(caught);
    } finally {
      setEvaluating(false);
    }
  };

  const rate = async (responseId: string, rating: number) => {
    if (!active) return;
    try {
      await api(`/comparisons/${active.id}/responses/${responseId}/rating`, {
        method: 'POST',
        body: { rating },
      });
      setActive((current) =>
        current
          ? {
              ...current,
              responses: current.responses.map((response) =>
                response.id === responseId ? { ...response, rating } : response,
              ),
            }
          : current,
      );
    } catch (caught) {
      setError(caught);
    }
  };

  const toggleModel = (id: string) => {
    setCompose((current) => ({
      ...current,
      modelIds: current.modelIds.includes(id)
        ? current.modelIds.filter((modelId) => modelId !== id)
        : [...current.modelIds, id],
    }));
  };

  const completed = active?.responses.filter((response) => response.status === 'succeeded').length ?? 0;

  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Arena · Model comparison"
          title="Arena"
          description="Compare models side by side once a server is connected."
        />
        <ServerRequired
          page="Arena"
          description="Model comparison calls real providers, so it needs a HacingHub server. The dashboard demo still works in your browser."
        />
      </>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="Arena · Model comparison"
        title="Arena"
        description="Send one prompt to several models at once and compare their answers side by side. Latency, token counts and cost below are recorded from the actual provider call — nothing is estimated unless marked."
        actions={
          <>
            <Link className="btn" to="/providers">
              <Zap /> Manage providers
            </Link>
            <button className="btn" onClick={() => setComposerOpen((open) => !open)}>
              <Columns3 /> New comparison
            </button>
          </>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void loadHistory()} />
        </div>
      )}

      <div className="run-layout">
        <aside className="col" style={{ gap: 10 }}>
          <div className="row-between">
            <div className="section-title" style={{ margin: 0 }}>
              History
            </div>
            <Badge>{history.length}</Badge>
          </div>
          <div className="run-list">
            {history.length ? (
              history.map((comparison) => (
                <div
                  key={comparison.id}
                  className={`run-item ${active?.id === comparison.id ? 'active' : ''}`}
                  onClick={() => { setComposerOpen(false); void loadComparison(comparison.id); }}
                >
                  <div className="row-between" style={{ gap: 8 }}>
                    <span className="small truncate" style={{ fontWeight: 620 }}>
                      {comparison.title}
                    </span>
                    <StatusBadge status={comparison.status} />
                  </div>
                  <div className="tiny dim truncate">{comparison.prompt}</div>
                  <div className="row-between">
                    <span className="tiny dim">{comparison.responses.length} models</span>
                    <span className="tiny dim">{timeAgo(comparison.createdAt)}</span>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState
                icon={<Columns3 />}
                title="No comparisons yet"
                description="Run your first comparison to see it here."
              />
            )}
          </div>
        </aside>

        <section className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <h3>
                <FlaskConical size={14} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--blue)' }} />
                Comparison composer
              </h3>
              <button className="btn btn-sm btn-ghost" onClick={() => setComposerOpen((open) => !open)}>
                {composerOpen ? 'Hide composer' : 'Show composer'}
              </button>
            </div>
            {composerOpen && (
              <div className="card-body col" style={{ gap: 14 }}>
                <Field label="Prompt" hint="sent verbatim to every selected model">
                  <textarea
                    className="textarea"
                    value={compose.prompt}
                    onChange={(event) => setCompose((current) => ({ ...current, prompt: event.target.value }))}
                    placeholder="Ask a question, give a task, or paste content to evaluate…"
                    maxLength={100_000}
                    style={{ minHeight: 110 }}
                  />
                </Field>
                <div className="form-grid">
                  <Field label="System prompt" hint="optional">
                    <input
                      className="input"
                      value={compose.systemPrompt}
                      onChange={(event) =>
                        setCompose((current) => ({ ...current, systemPrompt: event.target.value }))
                      }
                      placeholder="Shared system instruction"
                    />
                  </Field>
                  <Field label="Temperature" hint="0 – 2">
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="2"
                      step="0.1"
                      value={compose.temperature}
                      onChange={(event) =>
                        setCompose((current) => ({ ...current, temperature: event.target.value }))
                      }
                    />
                  </Field>
                </div>
                <div>
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <span className="small" style={{ fontWeight: 620 }}>
                      Models
                    </span>
                    <span className="tiny dim">{compose.modelIds.length} selected</span>
                  </div>
                  {enabledModels.length ? (
                    <div className="grid grid-auto" style={{ gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
                      {enabledModels.map((model) => {
                        const selected = compose.modelIds.includes(model.id);
                        return (
                          <button
                            key={model.id}
                            type="button"
                            className={`agent-chip ${selected ? 'active' : ''}`}
                            onClick={() => toggleModel(model.id)}
                            style={{ textAlign: 'left' }}
                          >
                            <span className="agent-avatar" style={{ background: 'transparent' }}>
                              <ProviderLogo
                                kind={model.providerKind}
                                modelId={model.modelId}
                                displayName={model.displayName}
                                size={24}
                              />
                              {selected && (
                                <span className="model-pick-check">
                                  <Check size={10} />
                                </span>
                              )}
                            </span>
                            <span className="grow" style={{ minWidth: 0 }}>
                              <span className="small truncate" style={{ display: 'block', fontWeight: 600 }}>
                                {model.displayName}
                              </span>
                              <span className="tiny dim truncate" style={{ display: 'block' }}>
                                {model.providerName} · {model.modelId}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="muted small">
                      No enabled models. <Link to="/providers">Connect a provider →</Link>
                    </div>
                  )}
                </div>
                <div className="row-between">
                  <span className="tiny dim">
                    {compose.modelIds.length
                      ? `Each model receives an independent request. Responses stream into cards below.`
                      : 'Select at least one model to compare.'}
                  </span>
                  <button
                    className="btn btn-primary"
                    onClick={() => void start()}
                    disabled={busy || !compose.prompt.trim() || compose.modelIds.length === 0}
                  >
                    {busy ? <span className="spinner" /> : <Play size={14} />} Run comparison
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
                    <div className="row" style={{ gap: 8 }}>
                      <h3 className="truncate">{active.title}</h3>
                      <StatusBadge status={active.status} />
                    </div>
                    <div className="tiny dim">
                      {completed}/{active.responses.length} responses · {timeAgo(active.createdAt)}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn btn-sm" onClick={() => void evaluate()} disabled={evaluating || completed === 0}>
                      {evaluating ? <span className="spinner" /> : <BarChart3 size={13} />} Evaluate
                    </button>
                    <button className="btn btn-sm" onClick={() => void rerun()} disabled={active.status === 'running'}>
                      <RotateCcw size={13} /> Re-run
                    </button>
                    <button className="icon-btn" onClick={() => void remove()} title="Delete comparison">
                      <Trash2 />
                    </button>
                  </div>
                </div>
                <div className="card-body">
                  <div className="tiny dim" style={{ marginBottom: 5 }}>
                    Prompt
                  </div>
                  <div className="small" style={{ whiteSpace: 'pre-wrap', maxHeight: 150, overflowY: 'auto' }}>
                    {active.prompt}
                  </div>
                  {active.systemPrompt && (
                    <>
                      <div className="tiny dim mt-12" style={{ marginBottom: 5 }}>
                        System prompt
                      </div>
                      <div className="tiny muted" style={{ whiteSpace: 'pre-wrap' }}>
                        {active.systemPrompt}
                      </div>
                    </>
                  )}
                  <div className="divider" />
                  <div className="grid grid-4">
                    <div>
                      <div className="stat-label">Temperature</div>
                      <div className="mono small">{active.params.temperature ?? 'model default'}</div>
                    </div>
                    <div>
                      <div className="stat-label">Total tokens</div>
                      <div className="mono small">
                        {active.responses.some((response) => response.usage)
                          ? formatNumber(
                              active.responses.reduce(
                                (sum, response) => sum + (response.usage?.totalTokens ?? 0),
                                0,
                              ),
                            )
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="stat-label">Total cost</div>
                      <div className="mono small">
                        {active.responses.some((response) => response.costUsd !== null)
                          ? formatCost(
                              active.responses.reduce((sum, response) => sum + (response.costUsd ?? 0), 0),
                            )
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="stat-label">Fastest</div>
                      <div className="mono small">
                        {(() => {
                          const latencies = active.responses
                            .map((response) => response.latencyMs)
                            .filter((value): value is number => value !== null);
                          return latencies.length ? formatMs(Math.min(...latencies)) : '—';
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="compare-grid" data-cols={Math.min(active.responses.length, 4)}>
                {active.responses.map((response) => (
                  <div className="compare-card reveal" key={response.id}>
                    <div className="compare-head">
                      <div className="row" style={{ gap: 8, minWidth: 0 }}>
                        <ProviderLogo
                          kind={response.providerKind}
                          modelId={response.modelName}
                          displayName={response.modelName}
                          size={24}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div className="small truncate" style={{ fontWeight: 650 }}>
                            {response.modelName}
                          </div>
                          <div className="tiny dim truncate">
                            {response.providerName} · {response.providerKind}
                          </div>
                        </div>
                      </div>
                      <StatusBadge status={response.status} />
                    </div>
                    <div className="compare-body">
                      {response.error ? (
                        <div className="error-text" style={{ display: 'flex', gap: 6 }}>
                          <TriangleAlert size={14} style={{ flex: 'none', marginTop: 2 }} />
                          <span>{response.error}</span>
                        </div>
                      ) : response.content ? (
                        <Markdown content={response.content} />
                      ) : response.status === 'running' || response.status === 'pending' ? (
                        <Spinner label="Waiting for response" />
                      ) : (
                        <span className="dim small">No content returned.</span>
                      )}
                      {response.evaluation && (
                        <div className="card card-pad mt-12" style={{ background: 'var(--bg-soft)' }}>
                          <div className="row-between" style={{ marginBottom: 6 }}>
                            <span className="tiny" style={{ fontWeight: 650 }}>
                              Evaluation
                            </span>
                            <Badge tone="violet">{response.evaluation.evaluator}</Badge>
                          </div>
                          <div className="metrics-row">
                            {response.evaluation.metrics.map((metric) => (
                              <Badge key={metric.key} tone="blue">
                                {metric.label}: {metric.value}
                                {metric.unit}
                              </Badge>
                            ))}
                          </div>
                          {response.evaluation.summary && (
                            <p className="tiny muted mt-8">{response.evaluation.summary}</p>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="compare-foot">
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        {response.latencyMs !== null && (
                          <span className="tiny dim">
                            <Gauge size={11} style={{ verticalAlign: -1 }} /> {formatMs(response.latencyMs)}
                          </span>
                        )}
                        {response.ttftMs !== null && (
                          <span className="tiny dim">TTFT {formatMs(response.ttftMs)}</span>
                        )}
                        {response.usage && (
                          <span className="tiny dim">
                            {formatNumber(response.usage.totalTokens)} tok
                            {response.usageEstimated ? ' est.' : ''}
                          </span>
                        )}
                        {response.costUsd !== null && (
                          <span className="tiny dim">{formatCost(response.costUsd)}</span>
                        )}
                        {response.latencyMs === null && !response.usage && response.costUsd === null && (
                          <span className="tiny dim">No metrics reported</span>
                        )}
                      </div>
                      <div className="row" style={{ gap: 1 }}>
                        {[1, 2, 3, 4, 5].map((value) => (
                          <button
                            key={value}
                            className="icon-btn"
                            style={{ width: 22, height: 22 }}
                            title={`Rate ${value}/5`}
                            onClick={() => void rate(response.id, value)}
                          >
                            <Star
                              size={12}
                              style={{
                                color: (response.rating ?? 0) >= value ? 'var(--warn)' : 'var(--dim)',
                                fill: (response.rating ?? 0) >= value ? 'var(--warn)' : 'none',
                              }}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : !composerOpen ? (
            <div className="card">
              <EmptyState
                icon={<Columns3 />}
                title="No comparison selected"
                description="Choose a run from history or compose a new one. Results include measured latency, token usage and cost per model."
                action={
                  <button className="btn btn-primary" onClick={() => setComposerOpen(true)}>
                    <Sparkles /> Compose comparison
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
