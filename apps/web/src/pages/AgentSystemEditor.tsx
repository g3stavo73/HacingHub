import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Boxes,
  CheckCircle2,
  Download,
  GitBranch,
  Network,
  Play,
  Plus,
  Save,
  Sparkles,
  Star,
  Trash2,
  Users,
  Workflow,
  XCircle,
} from 'lucide-react';
import type {
  AgentEdge,
  AgentSpec,
  AgentSystemConfig,
  AgentSystemRunView,
  AgentSystemView,
} from '@hacinghub/shared';
import { api, downloadFile, streamSse } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { ProviderLogo } from '../components/ProviderLogo';
import { AgentEditor, makeAgent } from '../components/AgentEditor';
import { Badge, EmptyState, ErrorBanner, Field, Modal, PageHead, Spinner, StatusBadge } from '../components/ui';
import { ServerRequired } from '../components/ServerRequired';
import { Markdown } from '../components/Markdown';
import { formatCost, formatMs, formatNumber, timeAgo } from '../lib/format';

type AgentSystemDetail = AgentSystemView & { runs?: AgentSystemRunView[] };

const NODE_W = 150;
const NODE_H = 58;

function defaultConfig(modelRecordId: string): AgentSystemConfig {
  return {
    topology: 'custom',
    entryAgentKey: 'agent-1',
    agents: [makeAgent(1, modelRecordId), makeAgent(2, modelRecordId)],
    edges: [{ from: 'agent-1', to: 'agent-2', kind: 'delegate' as const }],
    limits: { maxSteps: 24, maxTokens: 400_000, timeoutMs: 600_000, maxToolCalls: 60, retries: 1 },
    maxHops: 12,
    completionCondition: '',
    failurePolicy: 'abort',
    review: { enabled: false, maxRounds: 1 },
  };
}

interface LayoutNode {
  agent: AgentSpec;
  x: number;
  y: number;
  layer: number;
}

function computeLayout(agents: AgentSpec[], edges: AgentEdge[], entryKey: string) {
  const byKey = new Map(agents.map((agent) => [agent.key, agent]));
  const depth = new Map<string, number>();
  if (byKey.has(entryKey)) depth.set(entryKey, 0);
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.from) ?? [];
    list.push(edge.to);
    adjacency.set(edge.from, list);
  }
  const queue = entryKey && byKey.has(entryKey) ? [entryKey] : agents.slice(0, 1).map((agent) => agent.key);
  for (const key of queue) depth.set(key, 0);
  let guard = 0;
  while (queue.length && guard < agents.length * agents.length + 10) {
    guard += 1;
    const key = queue.shift();
    if (!key) break;
    const current = depth.get(key) ?? 0;
    for (const next of adjacency.get(key) ?? []) {
      if (!byKey.has(next)) continue;
      const proposed = current + 1;
      if ((depth.get(next) ?? -1) < proposed && proposed < agents.length + 1) {
        depth.set(next, proposed);
        queue.push(next);
      }
    }
  }
  let fallback = 0;
  for (const agent of agents) if (!depth.has(agent.key)) fallback = Math.max(fallback, 0);
  const layers = new Map<number, AgentSpec[]>();
  for (const agent of agents) {
    const layer = depth.get(agent.key) ?? fallback;
    const list = layers.get(layer) ?? [];
    list.push(agent);
    layers.set(layer, list);
  }
  const nodes: LayoutNode[] = [];
  const maxLayer = Math.max(0, ...Array.from(layers.keys()));
  for (const [layer, list] of Array.from(layers.entries()).sort((a, b) => a[0] - b[0])) {
    list.forEach((agent, index) => {
      const totalWidth = list.length * NODE_W + (list.length - 1) * 24;
      const startX = (820 - totalWidth) / 2;
      nodes.push({
        agent,
        x: startX + index * (NODE_W + 24),
        y: 46 + layer * 100,
        layer,
      });
    });
  }
  return { nodes, height: Math.max(300, 46 + maxLayer * 100 + NODE_H + 60) };
}

function edgeEndpoints(from: LayoutNode, to: LayoutNode) {
  const dx = to.x + NODE_W / 2 - (from.x + NODE_W / 2);
  const dy = to.y + NODE_H / 2 - (from.y + NODE_H / 2);
  const length = Math.max(1, Math.hypot(dx, dy));
  const ux = dx / length;
  const uy = dy / length;
  const sourcePad = Math.min(NODE_W / 2 / Math.max(0.001, Math.abs(ux)), NODE_H / 2 / Math.max(0.001, Math.abs(uy)));
  const targetPad = sourcePad;
  return {
    x1: from.x + NODE_W / 2 + ux * (sourcePad + 5),
    y1: from.y + NODE_H / 2 + uy * (sourcePad + 5),
    x2: to.x + NODE_W / 2 - ux * (targetPad + 9),
    y2: to.y + NODE_H / 2 - uy * (targetPad + 9),
  };
}

export function AgentSystemEditor() {
  const { id = 'new' } = useParams();
  const { models } = usePlatform();
  const { serverConnected } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [config, setConfig] = useState<AgentSystemConfig | null>(null);
  const [version, setVersion] = useState(0);
  const [runs, setRuns] = useState<AgentSystemRunView[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [loading, setLoading] = useState(id !== 'new');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [objective, setObjective] = useState('');
  const [run, setRun] = useState<AgentSystemRunView | null>(null);
  const [runOpen, setRunOpen] = useState(false);
  const initialized = useRef(false);

  const enabledModels = useMemo(() => models.filter((model) => model.enabled), [models]);
  const modelById = useMemo(() => new Map(models.map((model) => [model.id, model])), [models]);
  const runAgentByKey = useMemo(
    () => new Map((run?.config.agents ?? []).map((agent) => [agent.key, agent])),
    [run],
  );

  useEffect(() => {
    if (!serverConnected) {
      setLoading(false);
      return;
    }
    if (id === 'new') {
      if (initialized.current) return;
      initialized.current = true;
      const initial = defaultConfig(enabledModels[0]?.id ?? '');
      setConfig(initial);
      setSelectedAgent(initial.agents[0]?.key ?? null);
      setName('Untitled agent system');
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void api<AgentSystemDetail>(`/agent-systems/${id}`)
      .then((system) => {
        if (cancelled) return;
        setName(system.name);
        setDescription(system.description);
        setConfig(system.config);
        setVersion(system.version);
        setRuns(system.runs ?? []);
        setSelectedAgent(system.config.agents[0]?.key ?? null);
        setDirty(false);
        setError(null);
      })
      .catch((caught) => !cancelled && setError(caught))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id, enabledModels, serverConnected]);

  useEffect(() => {
    if (!config || !enabledModels.length) return;
    const fallback = enabledModels[0]?.id;
    if (!fallback || !config.agents.some((agent) => !agent.modelRecordId)) return;
    setConfig({
      ...config,
      agents: config.agents.map((agent) =>
        agent.modelRecordId ? agent : { ...agent, modelRecordId: fallback },
      ),
    });
  }, [config, enabledModels]);

  useEffect(() => {
    if (!config) return;
    const keys = new Set(config.agents.map((agent) => agent.key));
    const nextEdges = config.edges.filter((edge) => keys.has(edge.from) && keys.has(edge.to));
    const nextEntry = keys.has(config.entryAgentKey) ? config.entryAgentKey : config.agents[0]?.key ?? '';
    if (nextEdges.length !== config.edges.length || nextEntry !== config.entryAgentKey) {
      setConfig({ ...config, edges: nextEdges, entryAgentKey: nextEntry });
    }
  }, [config]);

  const patchConfig = (patch: Partial<AgentSystemConfig>) => {
    setConfig((current) => (current ? { ...current, ...patch } : current));
    setDirty(true);
  };

  const layout = useMemo(
    () => (config ? computeLayout(config.agents, config.edges, config.entryAgentKey) : { nodes: [], height: 300 }),
    [config],
  );

  const nodeMap = useMemo(() => new Map(layout.nodes.map((node) => [node.agent.key, node])), [layout]);

  const validate = (): string | null => {
    if (!config) return 'Configuration is not loaded';
    if (!name.trim()) return 'Name is required';
    if (!config.agents.length) return 'Add at least one agent';
    const keys = new Set<string>();
    for (const agent of config.agents) {
      if (!agent.key.trim()) return 'Every agent needs a key';
      if (keys.has(agent.key)) return `Duplicate agent key: ${agent.key}`;
      keys.add(agent.key);
      if (!agent.name.trim()) return `Agent ${agent.key} needs a name`;
      if (!agent.modelRecordId) return `Agent ${agent.key} needs a model`;
    }
    if (!keys.has(config.entryAgentKey)) return 'Entry agent must exist';
    for (const edge of config.edges) {
      if (!keys.has(edge.from) || !keys.has(edge.to)) return 'Every edge must connect existing agents';
      if (edge.from === edge.to) return 'Self edges are not allowed';
    }
    if (config.review.enabled && config.review.reviewerKey && !keys.has(config.review.reviewerKey)) {
      return 'Reviewer must be an existing agent';
    }
    return null;
  };

  const save = async () => {
    const problem = validate();
    if (problem) {
      setError(new Error(problem));
      return;
    }
    if (!config) return;
    setSaving(true);
    setError(null);
    try {
      if (id === 'new') {
        const created = await api<AgentSystemView>('/agent-systems', {
          method: 'POST',
          body: { name: name.trim(), description, config },
        });
        push('success', 'Agent system created', `${created.config.agents.length} agents`);
        navigate(`/systems/${created.id}`, { replace: true });
      } else {
        const updated = await api<AgentSystemView>(`/agent-systems/${id}`, {
          method: 'PATCH',
          body: { name: name.trim(), description, config },
        });
        setVersion(updated.version);
        setDirty(false);
        push('success', 'Agent system saved', `version ${updated.version}`);
      }
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (id === 'new') return;
    if (!window.confirm(`Delete “${name}”?`)) return;
    try {
      await api(`/agent-systems/${id}`, { method: 'DELETE' });
      push('success', 'Agent system deleted');
      navigate('/systems');
    } catch (caught) {
      setError(caught);
    }
  };

  const exportSystem = async () => {
    if (id === 'new') return;
    try {
      await downloadFile(`/agent-systems/${id}/export`, `${name.replace(/\s+/g, '-').toLowerCase()}.json`);
    } catch (caught) {
      setError(caught);
    }
  };

  const applyPreset = (preset: 'centralized' | 'hierarchical' | 'decentralized') => {
    if (!config || config.agents.length < 2) return;
    const agents = config.agents.map((agent) => agent.key);
    const entry = config.entryAgentKey;
    const others = agents.filter((key) => key !== entry);
    let edges: AgentEdge[] = [];
    if (preset === 'centralized') {
      edges = [
        ...others.map((key) => ({ from: entry, to: key, kind: 'delegate' as const })),
        ...others.map((key) => ({ from: key, to: entry, kind: 'inform' as const })),
      ];
    } else if (preset === 'hierarchical') {
      edges = agents.slice(0, -1).map((key, index) => ({
        from: key,
        to: agents[index + 1] ?? key,
        kind: 'delegate' as const,
      }));
    } else {
      edges = agents.map((key, index) => ({
        from: key,
        to: agents[(index + 1) % agents.length] ?? key,
        kind: 'inform' as const,
      }));
    }
    patchConfig({ edges, topology: preset });
  };

  const loadRun = useCallback(async (runId: string) => {
    try {
      return await api<AgentSystemRunView>(`/agent-runs/${runId}`);
    } catch (caught) {
      setError(caught);
      return null;
    }
  }, []);

  useEffect(() => {
    if (!run || !['queued', 'running'].includes(run.status)) return;
    const controller = new AbortController();
    let debounce: number | undefined;
    const refetch = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        void loadRun(run.id).then((next) => {
          if (!next) return;
          setRun(next);
          if (!['queued', 'running'].includes(next.status)) {
            if (id !== 'new') {
              void api<AgentSystemDetail>(`/agent-systems/${id}`).then((system) => setRuns(system.runs ?? []));
            }
          }
        });
      }, 220);
    };
    void streamSse(`/agent-runs/${run.id}/events`, { signal: controller.signal }, { onEvent: refetch }).catch(
      () => undefined,
    );
    const interval = window.setInterval(refetch, 2500);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.clearTimeout(debounce);
    };
  }, [run?.id, run?.status, loadRun, id]);

  const startRun = async () => {
    if (id === 'new') {
      setError(new Error('Save the system before running it'));
      return;
    }
    if (dirty) {
      setError(new Error('Save your changes before running — runs use the persisted configuration'));
      return;
    }
    if (!objective.trim()) {
      setError(new Error('Enter an objective for the run'));
      return;
    }
    try {
      const created = await api<AgentSystemRunView>(`/agent-systems/${id}/runs`, {
        method: 'POST',
        body: { objective: objective.trim() },
      });
      setRun(created);
      setRunOpen(true);
      push('info', 'Agent system run started');
      const detail = await api<AgentSystemDetail>(`/agent-systems/${id}`);
      setRuns(detail.runs ?? []);
    } catch (caught) {
      setError(caught);
    }
  };

  const cancelRun = async () => {
    if (!run) return;
    try {
      await api(`/agent-runs/${run.id}/cancel`, { method: 'POST' });
      const next = await loadRun(run.id);
      if (next) setRun(next);
    } catch (caught) {
      setError(caught);
    }
  };

  const reviewOptions = config?.agents ?? [];
  const topology = config?.topology ?? 'custom';

  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Build · Agent systems"
          title="Agent system"
          description="Agent systems are stored and executed on a HacingHub server."
        />
        <ServerRequired page="Agent systems" />
      </>
    );
  }

  if (loading || !config) {
    return (
      <div className="card card-pad">
        <Spinner label="Loading agent system" />
      </div>
    );
  }

  return (
    <>
      <div className="row-between" style={{ marginBottom: 16 }}>
        <div className="row" style={{ gap: 10 }}>
          <Link className="btn btn-sm btn-ghost" to="/systems">
            <ArrowLeft size={14} /> Systems
          </Link>
          <div className="crumbs">
            <span>Agent Systems</span>
            <span>/</span>
            <strong>{id === 'new' ? 'New system' : name}</strong>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {version > 0 && <Badge tone="violet">v{version}</Badge>}
          {dirty && <Badge tone="warn">unsaved</Badge>}
          <button className="btn" onClick={() => void exportSystem()} disabled={id === 'new'}>
            <Download size={13} /> Export
          </button>
          {id !== 'new' && (
            <button className="btn btn-danger" onClick={() => void remove()}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? <span className="spinner" /> : <Save size={14} />} Save
          </button>
        </div>
      </div>

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner
            error={error}
            onRetry={() => {
              setError(null);
              void save();
            }}
          />
        </div>
      )}

      <div className="builder-layout">
        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <h3>
                <GitBranch size={14} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--accent)' }} />
                Topology
              </h3>
              <div className="row" style={{ gap: 5 }}>
                <Badge tone="accent">{config.agents.length} agents</Badge>
                <Badge>{config.edges.length} edges</Badge>
                <Badge tone="blue">{topology}</Badge>
              </div>
            </div>
            <div className="graph-card">
              <svg
                className="graph-canvas"
                viewBox={`0 0 820 ${layout.height}`}
                style={{ height: Math.min(540, Math.max(300, layout.height)) }}
                role="img"
                aria-label="Agent topology graph"
              >
                <defs>
                  <marker id="arrow-delegate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(94,234,212,0.7)" />
                  </marker>
                  <marker id="arrow-review" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(129,140,248,0.8)" />
                  </marker>
                  <marker id="arrow-inform" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(251,191,36,0.7)" />
                  </marker>
                </defs>
                {config.edges.map((edge, index) => {
                  const from = nodeMap.get(edge.from);
                  const to = nodeMap.get(edge.to);
                  if (!from || !to) return null;
                  const points = edgeEndpoints(from, to);
                  const midX = (points.x1 + points.x2) / 2;
                  const midY = (points.y1 + points.y2) / 2;
                  return (
                    <g key={`${edge.from}-${edge.to}-${index}`}>
                      <line
                        className={`graph-edge ${edge.kind}`}
                        x1={points.x1}
                        y1={points.y1}
                        x2={points.x2}
                        y2={points.y2}
                        markerEnd={`url(#arrow-${edge.kind})`}
                      />
                      <text className="graph-edge-label" x={midX} y={midY - 4} textAnchor="middle">
                        {edge.kind}
                      </text>
                    </g>
                  );
                })}
                {layout.nodes.map((node) => {
                  const agent = node.agent;
                  const isEntry = agent.key === config.entryAgentKey;
                  const model = modelById.get(agent.modelRecordId);
                  return (
                    <g
                      key={agent.key}
                      className={`graph-node ${selectedAgent === agent.key ? 'selected' : ''} ${
                        isEntry ? 'entry' : ''
                      }`}
                      onClick={() => setSelectedAgent(agent.key)}
                    >
                      <rect x={node.x} y={node.y} width={NODE_W} height={NODE_H} rx={11} />
                      {isEntry && (
                        <text x={node.x + NODE_W - 9} y={node.y + 13} textAnchor="end" style={{ fill: 'var(--accent-2)', fontSize: 7.5 }}>
                          ENTRY
                        </text>
                      )}
                      <foreignObject x={node.x + 8} y={node.y + 8} width={22} height={22}>
                        <ProviderLogo
                          kind={model?.providerKind}
                          modelId={model?.modelId}
                          displayName={model?.displayName}
                          size={20}
                        />
                      </foreignObject>
                      <text x={node.x + 36} y={node.y + 22}>
                        {agent.name.length > 16 ? `${agent.name.slice(0, 15)}…` : agent.name}
                      </text>
                      <text className="node-role" x={node.x + 36} y={node.y + 38}>
                        {agent.key} · {model?.displayName ?? 'no model'}
                      </text>
                    </g>
                  );
                })}
                {layout.nodes.length === 0 && (
                  <text x={410} y={150} textAnchor="middle" style={{ fill: 'var(--dim)', fontSize: 12 }}>
                    Add agents to see the topology
                  </text>
                )}
              </svg>
            </div>
            <div className="card-body" style={{ paddingTop: 10 }}>
              <p className="ws-flow-summary">
                {config.edges.length ? (
                  <>
                    Flow:{' '}
                    {config.edges.map((edge, edgeIndex) => {
                      const from = config.agents.find((agent) => agent.key === edge.from);
                      const to = config.agents.find((agent) => agent.key === edge.to);
                      return (
                        <span key={`${edge.from}-${edge.to}-${edgeIndex}`}>
                          {edgeIndex > 0 ? ' · ' : ''}
                          <strong>{from?.name ?? edge.from}</strong>{' '}
                          {edge.kind === 'delegate'
                            ? 'delegates to'
                            : edge.kind === 'review'
                              ? 'is reviewed by'
                              : 'informs'}{' '}
                          <strong>{to?.name ?? edge.to}</strong>
                        </span>
                      );
                    })}
                    {'. Entry agent: '}
                    <strong>
                      {config.agents.find((agent) => agent.key === config.entryAgentKey)?.name ??
                        config.entryAgentKey}
                    </strong>
                    .
                  </>
                ) : (
                  <>
                    No edges — agents run as independent roots. Entry agent:{' '}
                    <strong>
                      {config.agents.find((agent) => agent.key === config.entryAgentKey)?.name ??
                        config.entryAgentKey}
                    </strong>
                    .
                  </>
                )}
              </p>
              {selectedAgent &&
                (() => {
                  const agent = config.agents.find((entry) => entry.key === selectedAgent);
                  if (!agent) return null;
                  const model = modelById.get(agent.modelRecordId);
                  return (
                    <div className="ws-selected-agent" style={{ marginTop: 10 }}>
                      <ProviderLogo
                        kind={model?.providerKind}
                        modelId={model?.modelId}
                        displayName={model?.displayName}
                        size={22}
                      />
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="small truncate" style={{ display: 'block', fontWeight: 640 }}>
                          {agent.name}
                        </span>
                        <span className="tiny dim truncate" style={{ display: 'block' }}>
                          {agent.key} · {model?.displayName ?? 'no model'} · {agent.tools.length} tools ·{' '}
                          {agent.permissionMode.replace('_', ' ')}
                        </span>
                      </span>
                      <span className="tiny dim">Selected — edit below</span>
                    </div>
                  );
                })()}
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                <span className="tiny dim">Presets:</span>
                <button className="btn btn-sm" onClick={() => applyPreset('centralized')}>
                  <Network size={12} /> Centralized
                </button>
                <button className="btn btn-sm" onClick={() => applyPreset('hierarchical')}>
                  <Workflow size={12} /> Hierarchy
                </button>
                <button className="btn btn-sm" onClick={() => applyPreset('decentralized')}>
                  <Users size={12} /> Ring
                </button>
                <span className="tiny dim" style={{ marginLeft: 'auto' }}>
                  Click a node to select it
                </span>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Agents</h3>
              <Badge>{config.agents.length}</Badge>
            </div>
            <div className="card-body">
              <AgentEditor
                agents={config.agents}
                onChange={(agents) => {
                  patchConfig({ agents });
                  if (!agents.some((agent) => agent.key === selectedAgent)) {
                    setSelectedAgent(agents[0]?.key ?? null);
                  }
                }}
                max={16}
              />
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <Play size={14} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--accent)' }} />
                Run this system
              </h3>
              <Badge tone={dirty ? 'warn' : 'ok'}>{dirty ? 'save required' : 'ready'}</Badge>
            </div>
            <div className="card-body col" style={{ gap: 10 }}>
              <Field label="Objective" hint="the system starts at the entry agent">
                <textarea
                  className="textarea"
                  value={objective}
                  onChange={(event) => setObjective(event.target.value)}
                  placeholder="What should this agent organization accomplish?"
                  style={{ minHeight: 74 }}
                />
              </Field>
              <div className="row-between">
                <span className="tiny dim">
                  {config.agents.length} agents · max {config.maxHops} hops · {config.failurePolicy} on failure
                </span>
                <button className="btn btn-primary" onClick={() => void startRun()} disabled={id === 'new' || dirty}>
                  <Play size={14} /> Start run
                </button>
              </div>
              {runs.length > 0 && (
                <>
                  <div className="divider" />
                  <div className="section-title" style={{ marginBottom: 4 }}>
                    Recent runs
                  </div>
                  <div className="col" style={{ gap: 6 }}>
                    {runs.slice(0, 5).map((previous) => (
                      <button
                        key={previous.id}
                        className="run-item"
                        style={{ width: '100%', textAlign: 'left', color: 'inherit' }}
                        onClick={() => {
                          setRun(previous);
                          setRunOpen(true);
                        }}
                      >
                        <div className="row-between">
                          <span className="small truncate">{previous.objective}</span>
                          <StatusBadge status={previous.status} />
                        </div>
                        <div className="row-between">
                          <span className="tiny dim">
                            {previous.steps.length} steps · {formatNumber(previous.usage.totalTokens)} tokens
                          </span>
                          <span className="tiny dim">{timeAgo(previous.createdAt)}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <aside className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <h3>System settings</h3>
              <Badge tone="violet">builder</Badge>
            </div>
            <div className="card-body col" style={{ gap: 13 }}>
              <Field label="Name">
                <input
                  className="input"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setDirty(true);
                  }}
                  maxLength={120}
                />
              </Field>
              <Field label="Description" hint="optional">
                <textarea
                  className="textarea"
                  style={{ minHeight: 64 }}
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value);
                    setDirty(true);
                  }}
                  maxLength={2000}
                />
              </Field>
              <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <Field label="Topology">
                  <select
                    className="select"
                    value={config.topology}
                    onChange={(event) =>
                      patchConfig({ topology: event.target.value as AgentSystemConfig['topology'] })
                    }
                  >
                    <option value="custom">Custom</option>
                    <option value="centralized">Centralized</option>
                    <option value="decentralized">Decentralized</option>
                    <option value="hierarchical">Hierarchical</option>
                  </select>
                </Field>
                <Field label="Entry agent">
                  <select
                    className="select"
                    value={config.entryAgentKey}
                    onChange={(event) => patchConfig({ entryAgentKey: event.target.value })}
                  >
                    {config.agents.map((agent) => (
                      <option key={agent.key} value={agent.key}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Max hops">
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={50}
                    value={config.maxHops}
                    onChange={(event) => patchConfig({ maxHops: Number(event.target.value) || 1 })}
                  />
                </Field>
                <Field label="Failure policy">
                  <select
                    className="select"
                    value={config.failurePolicy}
                    onChange={(event) =>
                      patchConfig({ failurePolicy: event.target.value as AgentSystemConfig['failurePolicy'] })
                    }
                  >
                    <option value="abort">Abort</option>
                    <option value="continue">Continue</option>
                    <option value="retry">Retry</option>
                  </select>
                </Field>
              </div>
              <Field label="Completion condition" hint="optional natural-language stop rule">
                <textarea
                  className="textarea"
                  style={{ minHeight: 56 }}
                  value={config.completionCondition}
                  onChange={(event) => patchConfig({ completionCondition: event.target.value })}
                  maxLength={2000}
                />
              </Field>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={config.review.enabled}
                  onChange={(event) =>
                    patchConfig({
                      review: {
                        ...config.review,
                        enabled: event.target.checked,
                        reviewerKey: event.target.checked
                          ? config.review.reviewerKey ?? config.agents[config.agents.length - 1]?.key
                          : config.review.reviewerKey,
                      },
                    })
                  }
                />
                Enable a review loop before completion
              </label>
              {config.review.enabled && (
                <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <Field label="Reviewer">
                    <select
                      className="select"
                      value={config.review.reviewerKey ?? ''}
                      onChange={(event) =>
                        patchConfig({ review: { ...config.review, reviewerKey: event.target.value } })
                      }
                    >
                      <option value="">Select</option>
                      {reviewOptions.map((agent) => (
                        <option key={agent.key} value={agent.key}>
                          {agent.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Rounds">
                    <input
                      className="input"
                      type="number"
                      min={1}
                      max={5}
                      value={config.review.maxRounds}
                      onChange={(event) =>
                        patchConfig({
                          review: { ...config.review, maxRounds: Math.max(1, Number(event.target.value) || 1) },
                        })
                      }
                    />
                  </Field>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Communication edges</h3>
              <button
                className="btn btn-sm"
                onClick={() => {
                  const from = config.agents[0]?.key;
                  const to = config.agents[1]?.key;
                  if (!from || !to) return;
                  patchConfig({ edges: [...config.edges, { from, to, kind: 'delegate' }] });
                }}
              >
                <Plus size={12} /> Add edge
              </button>
            </div>
            <div className="card-body col" style={{ gap: 7 }}>
              {config.edges.length === 0 && <span className="tiny dim">No edges. Agents run as independent roots.</span>}
              {config.edges.map((edge, index) => (
                <div className="row" style={{ gap: 5 }} key={`${edge.from}-${edge.to}-${index}`}>
                  <select
                    className="select"
                    style={{ fontSize: 11, padding: '6px 24px 6px 7px' }}
                    value={edge.from}
                    onChange={(event) =>
                      patchConfig({
                        edges: config.edges.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, from: event.target.value } : item,
                        ),
                      })
                    }
                  >
                    {config.agents.map((agent) => (
                      <option key={agent.key} value={agent.key}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                  <ArrowRight size={12} style={{ color: 'var(--dim)', flex: 'none' }} />
                  <select
                    className="select"
                    style={{ fontSize: 11, padding: '6px 24px 6px 7px' }}
                    value={edge.to}
                    onChange={(event) =>
                      patchConfig({
                        edges: config.edges.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, to: event.target.value } : item,
                        ),
                      })
                    }
                  >
                    {config.agents.map((agent) => (
                      <option key={agent.key} value={agent.key}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select"
                    style={{ fontSize: 11, padding: '6px 22px 6px 7px', width: 88 }}
                    value={edge.kind}
                    onChange={(event) =>
                      patchConfig({
                        edges: config.edges.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, kind: event.target.value as AgentEdge['kind'] }
                            : item,
                        ),
                      })
                    }
                  >
                    <option value="delegate">delegate</option>
                    <option value="review">review</option>
                    <option value="inform">inform</option>
                  </select>
                  <button
                    className="icon-btn"
                    title="Remove edge"
                    onClick={() => patchConfig({ edges: config.edges.filter((_, itemIndex) => itemIndex !== index) })}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Execution limits</h3>
              <Badge tone="blue">guardrails</Badge>
            </div>
            <div className="card-body">
              <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <Field label="Max steps">
                  <input
                    className="input"
                    type="number"
                    min={1}
                    value={config.limits.maxSteps}
                    onChange={(event) =>
                      patchConfig({ limits: { ...config.limits, maxSteps: Number(event.target.value) || 1 } })
                    }
                  />
                </Field>
                <Field label="Max tokens">
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={config.limits.maxTokens}
                    onChange={(event) =>
                      patchConfig({ limits: { ...config.limits, maxTokens: Number(event.target.value) || 0 } })
                    }
                  />
                </Field>
                <Field label="Timeout (ms)">
                  <input
                    className="input"
                    type="number"
                    min={1000}
                    value={config.limits.timeoutMs}
                    onChange={(event) =>
                      patchConfig({ limits: { ...config.limits, timeoutMs: Number(event.target.value) || 1000 } })
                    }
                  />
                </Field>
                <Field label="Retries">
                  <input
                    className="input"
                    type="number"
                    min={0}
                    max={5}
                    value={config.limits.retries}
                    onChange={(event) =>
                      patchConfig({ limits: { ...config.limits, retries: Number(event.target.value) || 0 } })
                    }
                  />
                </Field>
              </div>
            </div>
          </div>

          <div className="card card-pad" style={{ background: 'var(--bg-soft)' }}>
            <div className="row" style={{ gap: 7 }}>
              <Boxes size={15} style={{ color: 'var(--accent-2)' }} />
              <span className="small" style={{ fontWeight: 650 }}>
                Design freedom
              </span>
            </div>
            <p className="tiny muted mt-8">
              Topology, entry point, edges and review rules are yours to choose. The platform validates the
              graph through the .NET policy engine, then executes each step with its own model, tools and
              budget.
            </p>
          </div>
        </aside>
      </div>

      <Modal
        open={runOpen}
        onClose={() => setRunOpen(false)}
        title={run ? `Run · ${run.status}` : 'Run'}
        wide
        footer={
          <>
            {run && ['queued', 'running'].includes(run.status) && (
              <button className="btn btn-danger" onClick={() => void cancelRun()}>
                <Ban size={13} /> Cancel run
              </button>
            )}
            <button className="btn" onClick={() => setRunOpen(false)}>
              Close
            </button>
          </>
        }
      >
        {run && (
          <div className="col" style={{ gap: 14 }}>
            <div className="row-between">
              <div className="row" style={{ gap: 7 }}>
                <StatusBadge status={run.status} />
                <Badge tone="violet">{run.systemName}</Badge>
                <span className="tiny dim">
                  {formatNumber(run.usage.totalTokens)} tokens · {formatCost(run.costUsd)} ·{' '}
                  {run.steps.length} steps
                </span>
              </div>
              {['queued', 'running'].includes(run.status) && <Spinner />}
            </div>
            <div className="small" style={{ fontWeight: 600 }}>
              {run.objective}
            </div>
            {run.error && (
              <div className="error-text" style={{ display: 'flex', gap: 6 }}>
                <XCircle size={14} /> {run.error}
              </div>
            )}
            {run.result && (
              <div className="card card-pad" style={{ background: 'var(--bg-soft)', maxHeight: 300, overflowY: 'auto' }}>
                <div className="row" style={{ gap: 6, marginBottom: 6 }}>
                  <CheckCircle2 size={13} style={{ color: 'var(--ok)' }} />
                  <span className="tiny" style={{ fontWeight: 650 }}>
                    Final result
                  </span>
                </div>
                <Markdown content={run.result} />
              </div>
            )}
            <div>
              <div className="section-title">Steps</div>
              <div className="timeline">
                {run.steps.map((step, index) => (
                  <div
                    className={`tl-item ${step.status === 'succeeded' ? 'ok' : step.status === 'failed' ? 'fail' : 'run'}`}
                    key={step.id}
                  >
                    <div className="tl-marker">{index + 1}</div>
                    <div className="tl-card">
                      <div className="tl-head">
                        <div className="row" style={{ gap: 8, minWidth: 0 }}>
                          {(() => {
                            const agent = runAgentByKey.get(step.agentKey);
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
                            <div className="tl-title">
                              {step.agentName} <span className="dim tiny">hop {step.hop}</span>
                            </div>
                            <div className="tiny dim">
                              {step.toolCalls.length} tool calls
                              {step.usage ? ` · ${formatNumber(step.usage.totalTokens)} tokens` : ''}
                            </div>
                          </div>
                        </div>
                        <StatusBadge status={step.status} />
                      </div>
                      {step.output && (
                        <div className="tl-body">
                          <Markdown content={step.output} />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {run.steps.length === 0 && <span className="small muted">Waiting for the first step…</span>}
              </div>
            </div>
            {run.messages.length > 0 && (
              <div>
                <div className="section-title">Agent messages</div>
                <div className="message-feed">
                  {run.messages.map((message) => (
                    <div className="feed-msg" key={message.id}>
                      <div className="feed-msg-head">
                        {(() => {
                          const agent = runAgentByKey.get(message.fromAgent);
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
              </div>
            )}
            <div>
              <div className="section-title">Team board</div>
              {run.board.length > 0 ? (
                <div className="message-feed">
                  {run.board.map((entry) => (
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
                <span className="small muted">
                  No team board entries yet. Agents post status, findings and claims with team_post.
                </span>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
