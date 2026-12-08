import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Coins, Download, Gauge, RefreshCw, Sigma } from 'lucide-react';
import type { UsagePoint, UsageSummary } from '@hacinghub/shared';
import { api } from '../api';
import { useAuth, useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, PageHead, Spinner } from '../components/ui';
import { ServerRequired } from '../components/ServerRequired';
import { clockTime, formatCost, formatNumber, sentenceCase } from '../lib/format';

interface UsageRecord {
  id: string;
  source: string;
  source_id: string | null;
  provider_name: string | null;
  model_name: string | null;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  cost_usd: number | null;
  latency_ms: number | null;
  created_at: string;
}

const RANGES = [7, 30, 90];

export function Usage() {
  const { push } = useToast();
  const { serverConnected } = useAuth();
  const [days, setDays] = useState(30);
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [series, setSeries] = useState<UsagePoint[]>([]);
  const [records, setRecords] = useState<UsageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!serverConnected) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const to = new Date().toISOString();
      const from = new Date(Date.now() - days * 86_400_000).toISOString();
      const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const [summaryData, seriesData, recordData] = await Promise.all([
        api<UsageSummary>(`/usage/summary?${query}`),
        api<UsagePoint[]>(`/usage/timeseries?${query}&bucket=day`),
        api<UsageRecord[]>('/usage/records?limit=120'),
      ]);
      setSummary(summaryData);
      setSeries(seriesData);
      setRecords(recordData);
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  }, [days, serverConnected]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxTokens = useMemo(() => Math.max(1, ...series.map((point) => point.tokens)), [series]);
  const avgCost = summary && summary.requests > 0 ? summary.costUsd / summary.requests : 0;
  const maxSourceTokens = useMemo(
    () => Math.max(1, ...(summary?.bySource.map((source) => source.tokens) ?? [])),
    [summary],
  );

  /** Provider totals aggregated from the real per-model summary — no new data invented. */
  const byProvider = useMemo(() => {
    const map = new Map<string, { provider: string; requests: number; tokens: number; costUsd: number; models: number }>();
    for (const model of summary?.byModel ?? []) {
      const entry = map.get(model.provider) ?? { provider: model.provider, requests: 0, tokens: 0, costUsd: 0, models: 0 };
      entry.requests += model.requests;
      entry.tokens += model.tokens;
      entry.costUsd += model.costUsd;
      entry.models += 1;
      map.set(model.provider, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.tokens - a.tokens);
  }, [summary]);

  const maxProviderTokens = useMemo(() => Math.max(1, ...byProvider.map((entry) => entry.tokens)), [byProvider]);

  const exportCsv = () => {
    const header = 'created_at,source,provider,model,input_tokens,output_tokens,total_tokens,cost_usd,latency_ms\n';
    const rows = records
      .map((record) =>
        [
          record.created_at,
          record.source,
          record.provider_name ?? '',
          record.model_name ?? '',
          record.input_tokens,
          record.output_tokens,
          record.total_tokens,
          // A null cost means "not reported" — export it blank, never as $0.
          record.cost_usd === null ? '' : record.cost_usd,
          record.latency_ms ?? '',
        ]
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(','),
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `hacinghub-usage-${days}d.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    push('success', 'Usage CSV exported');
  };

  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Observability · Usage"
          title="Usage and cost"
          description="Token and cost accounting is recorded by a HacingHub server."
        />
        <ServerRequired
          page="Usage"
          description="Usage and cost are recorded from real provider calls on a HacingHub server. The dashboard demo still works in your browser."
        />
      </>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="Management · Usage"
        title="Usage and cost"
        description="Token counts and cost come from provider usage when available and are marked estimated when the provider does not report them. Execution records are linked to their source: chat, comparison, orchestration, custom run or tool."
        actions={
          <>
            <div className="segmented">
              {RANGES.map((range) => (
                <button key={range} className={days === range ? 'active' : ''} onClick={() => setDays(range)}>
                  {range} days
                </button>
              ))}
            </div>
            <button className="btn" onClick={() => void load()}>
              <RefreshCw size={13} /> Refresh
            </button>
            <button className="btn" onClick={exportCsv} disabled={records.length === 0}>
              <Download size={13} /> Export CSV
            </button>
          </>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void load()} />
        </div>
      )}

      {/* Data-quality legend: measured vs estimated vs unavailable. */}
      <div className="infra-usage-legend" aria-label="How to read these numbers">
        <span>
          <span className="infra-legend-dot measured" /> Measured — reported by the provider
        </span>
        <span>
          <span className="infra-legend-dot estimated" /> Estimated — derived from configured model pricing when the provider reports no usage
        </span>
        <span>
          <span className="infra-legend-dot unavailable" /> unavailable — the provider reported no value; never treated as zero
        </span>
      </div>

      {loading && !summary ? (
        <div className="card card-pad">
          <Spinner label="Loading usage" />
        </div>
      ) : (
        <>
          <div className="grid grid-4">
            <div className="stat">
              <span className="stat-label">
                <Sigma size={11} style={{ verticalAlign: -1 }} /> Requests
              </span>
              <span className="stat-value">{formatNumber(summary?.requests ?? 0)}</span>
              <span className="stat-sub">last {days} days</span>
            </div>
            <div className="stat">
              <span className="stat-label">Total tokens</span>
              <span className="stat-value">{formatNumber(summary?.totalTokens ?? 0)}</span>
              <span className="stat-sub">
                {formatNumber(summary?.inputTokens ?? 0)} in · {formatNumber(summary?.outputTokens ?? 0)} out
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">
                <Coins size={11} style={{ verticalAlign: -1 }} /> Cost
              </span>
              <span className="stat-value">{formatCost(summary?.costUsd ?? 0)}</span>
              <span className="stat-sub">from provider pricing</span>
            </div>
            <div className="stat">
              <span className="stat-label">
                <Gauge size={11} style={{ verticalAlign: -1 }} /> Avg cost / request
              </span>
              <span className="stat-value">{formatCost(avgCost)}</span>
              <span className="stat-sub">across recorded requests</span>
            </div>
          </div>

          <div className="grid grid-2 mt-16">
            <div className="card">
              <div className="card-head">
                <h3>
                  <BarChart3 size={14} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--accent)' }} />
                  Daily tokens
                </h3>
                <Badge tone="accent">{series.length} buckets</Badge>
              </div>
              <div className="card-body">
                {series.length ? (
                  <>
                    <div className="bars">
                      {series.map((point) => (
                        <div
                          key={point.bucket}
                          className="bar"
                          style={{ height: `${Math.max(2, (point.tokens / maxTokens) * 100)}%` }}
                          data-label={`${point.bucket} · ${formatNumber(point.tokens)} tok · ${formatCost(point.costUsd)}`}
                        />
                      ))}
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      {series.map((point, index) => (
                        <div className="bar-label grow" key={point.bucket}>
                          {index % Math.max(1, Math.floor(series.length / 7)) === 0
                            ? point.bucket.slice(5)
                            : ''}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <EmptyState icon={<BarChart3 />} title="No usage in this range" description="Run a chat, comparison or agent task to populate the chart." />
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h3>By source</h3>
                <Badge>{summary?.bySource.length ?? 0} sources</Badge>
              </div>
              <div className="card-body col" style={{ gap: 12 }}>
                {summary?.bySource.length ? (
                  summary.bySource.map((source) => (
                    <div key={source.source}>
                      <div className="row-between" style={{ marginBottom: 4 }}>
                        <span className="small" style={{ fontWeight: 600 }}>
                          {sentenceCase(source.source)}
                        </span>
                        <span className="tiny dim">
                          {formatNumber(source.tokens)} tok · {formatCost(source.costUsd)} · {source.requests} req
                        </span>
                      </div>
                      <div style={{ height: 7, borderRadius: 6, background: 'var(--line-soft)', overflow: 'hidden' }}>
                        <div
                          style={{
                            height: '100%',
                            width: `${(source.tokens / maxSourceTokens) * 100}%`,
                            background: 'linear-gradient(90deg, var(--accent), var(--blue))',
                            borderRadius: 6,
                          }}
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState icon={<BarChart3 />} title="No source activity" description="The source breakdown appears after requests are recorded." />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-2 mt-16">
            <div className="card">
              <div className="card-head">
                <h3>By provider</h3>
                <Badge>{byProvider.length} providers</Badge>
              </div>
              <div className="card-body col" style={{ gap: 12 }}>
                {byProvider.length ? (
                  byProvider.map((entry) => (
                    <div key={entry.provider}>
                      <div className="row-between" style={{ marginBottom: 4 }}>
                        <span className="small" style={{ fontWeight: 600 }}>
                          {entry.provider}
                          <span className="dim"> · {entry.models} model{entry.models === 1 ? '' : 's'}</span>
                        </span>
                        <span className="tiny dim">
                          {formatNumber(entry.tokens)} tok · {formatCost(entry.costUsd)} · {entry.requests} req
                        </span>
                      </div>
                      <div style={{ height: 7, borderRadius: 6, background: 'var(--line-soft)', overflow: 'hidden' }}>
                        <div
                          style={{
                            height: '100%',
                            width: `${(entry.tokens / maxProviderTokens) * 100}%`,
                            background: 'var(--accent)',
                            borderRadius: 6,
                          }}
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState icon={<BarChart3 />} title="No provider usage" description="Provider totals appear after requests are recorded." />
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h3>By model</h3>
                <Badge>{summary?.byModel.length ?? 0}</Badge>
              </div>
              <div className="table-wrap">
                {summary?.byModel.length ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Model</th>
                        <th>Provider</th>
                        <th>Requests</th>
                        <th>Tokens</th>
                        <th>Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.byModel.map((model) => (
                        <tr key={`${model.provider}-${model.model}`}>
                          <td className="small" style={{ fontWeight: 600 }}>
                            {model.model}
                          </td>
                          <td className="small muted">{model.provider}</td>
                          <td className="num">{formatNumber(model.requests)}</td>
                          <td className="num">{formatNumber(model.tokens)}</td>
                          <td className="num">{formatCost(model.costUsd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <EmptyState icon={<BarChart3 />} title="No model usage" description="Model-level usage appears after requests are recorded." />
                )}
              </div>
            </div>
          </div>

          <div className="card mt-16">
            <div className="card-head">
              <h3>Recent usage records</h3>
              <Badge>{records.length}</Badge>
            </div>
            <div className="table-wrap">
              {records.length ? (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Source</th>
                      <th>Provider / model</th>
                      <th>Input</th>
                      <th>Output</th>
                      <th>Total</th>
                      <th>Cost</th>
                      <th>Latency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((record) => (
                      <tr key={record.id}>
                        <td className="num nowrap">{clockTime(record.created_at)}</td>
                        <td>
                          <Badge tone="blue">{record.source}</Badge>
                        </td>
                        <td className="small">
                          {record.provider_name ?? '—'} <span className="dim">/</span> {record.model_name ?? '—'}
                        </td>
                        <td className="num">{formatNumber(record.input_tokens)}</td>
                        <td className="num">{formatNumber(record.output_tokens)}</td>
                        <td className="num">{formatNumber(record.total_tokens)}</td>
                        <td className="num">{formatCost(record.cost_usd)}</td>
                        <td className="num">{record.latency_ms === null ? '—' : `${record.latency_ms} ms`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState icon={<BarChart3 />} title="No records" description="Usage records appear after the first model request." />
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
