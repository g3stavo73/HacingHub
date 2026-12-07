import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  Blocks,
  Bot,
  Braces,
  CheckCircle2,
  CloudCog,
  Command,
  KeyRound,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ServerCog,
  Sparkles,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  CliToolView,
  IntegrationInput,
  IntegrationKind,
  IntegrationOperation,
  IntegrationRunView,
  IntegrationView,
} from '@hacinghub/shared';
import { api } from '../api';
import { useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, Field, Modal, PageHead, StatusBadge } from '../components/ui';
import { formatMs, timeAgo } from '../lib/format';

const KIND_META: Record<IntegrationKind, { label: string; icon: typeof Blocks; tone: string; hint: string }> = {
  http: { label: 'HTTP API', icon: CloudCog, tone: 'blue', hint: 'Request/response service' },
  mcp: { label: 'MCP server', icon: ServerCog, tone: 'violet', hint: 'Streamable HTTP MCP tools' },
  cli: { label: 'CLI tool', icon: Terminal, tone: 'warn', hint: 'Installed executable' },
  agent: { label: 'External agent', icon: Bot, tone: 'accent', hint: 'Agent-shaped HTTP service' },
  gateway: { label: 'Model gateway', icon: Braces, tone: 'ok', hint: 'Routing or proxy layer' },
};

interface IntegrationForm {
  name: string;
  kind: IntegrationKind;
  category: string;
  description: string;
  baseUrl: string;
  authType: 'none' | 'bearer' | 'api_key' | 'basic';
  authHeader: string;
  apiKey: string;
  username: string;
  password: string;
  operationsText: string;
  command: string;
}

const EMPTY_FORM: IntegrationForm = {
  name: '',
  kind: 'http',
  category: 'custom',
  description: '',
  baseUrl: '',
  authType: 'none',
  authHeader: 'x-api-key',
  apiKey: '',
  username: '',
  password: '',
  operationsText: '[\n  { "name": "ping", "method": "GET", "path": "/health" }\n]',
  command: '',
};

export function Integrations() {
  const { push } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [integrations, setIntegrations] = useState<IntegrationView[]>([]);
  const [runs, setRuns] = useState<IntegrationRunView[]>([]);
  const [cliTools, setCliTools] = useState<CliToolView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [addOpen, setAddOpen] = useState(searchParams.get('new') === '1');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [clearCredential, setClearCredential] = useState(false);
  const [form, setForm] = useState<IntegrationForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [executeTarget, setExecuteTarget] = useState<IntegrationView | null>(null);
  const [executeOperation, setExecuteOperation] = useState('');
  const [executeArgs, setExecuteArgs] = useState('{}');
  const [executeResult, setExecuteResult] = useState<IntegrationRunView | null>(null);
  const [executing, setExecuting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [integrationList, runList, cliList] = await Promise.all([
        api<IntegrationView[]>('/integrations'),
        api<IntegrationRunView[]>('/integration-runs?limit=20'),
        api<CliToolView[]>('/integrations/cli/discover'),
      ]);
      setIntegrations(integrationList);
      setRuns(runList);
      setCliTools(cliList);
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setAddOpen(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const stats = useMemo(() => {
    const enabled = integrations.filter((integration) => integration.enabled).length;
    const available = cliTools.filter((tool) => tool.available).length;
    return { enabled, available, runs: runs.length };
  }, [integrations, cliTools, runs]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setClearCredential(false);
    setAddOpen(true);
  };

  const openEdit = (integration: IntegrationView) => {
    setEditingId(integration.id);
    setClearCredential(false);
    setForm({
      name: integration.name,
      kind: integration.kind,
      category: integration.category,
      description: integration.description,
      baseUrl: integration.baseUrl ?? '',
      authType: integration.authType,
      authHeader: integration.authHeader ?? 'x-api-key',
      apiKey: '',
      username: '',
      password: '',
      operationsText: JSON.stringify(integration.operations, null, 2),
      command: String(integration.config.command ?? ''),
    });
    setAddOpen(true);
  };

  const openExecute = (integration: IntegrationView) => {
    setExecuteTarget(integration);
    setExecuteOperation(integration.operations[0]?.name ?? '');
    setExecuteArgs('{}');
    setExecuteResult(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      let operations: IntegrationOperation[] = [];
      try {
        operations = JSON.parse(form.operationsText) as IntegrationOperation[];
        if (!Array.isArray(operations)) throw new Error('Operations must be a JSON array');
      } catch (caught) {
        throw new Error(`Operations JSON is invalid: ${caught instanceof Error ? caught.message : String(caught)}`);
      }
      const body: IntegrationInput = {
        name: form.name.trim(),
        kind: form.kind,
        category: form.category.trim() || 'custom',
        description: form.description.trim(),
        baseUrl: form.baseUrl.trim() || undefined,
        authType: form.authType,
        authHeader: form.authType === 'api_key' ? form.authHeader.trim() || 'x-api-key' : undefined,
        apiKey: form.authType === 'bearer' || form.authType === 'api_key' ? form.apiKey.trim() || undefined : undefined,
        username: form.authType === 'basic' ? form.username.trim() || undefined : undefined,
        password: form.authType === 'basic' ? form.password || undefined : undefined,
        operations,
        config: form.kind === 'cli' ? { command: form.command.trim() } : {},
      };
      if (editingId) {
        if (clearCredential || form.authType === 'none') body.apiKey = '';
        const updated = await api<IntegrationView>(`/integrations/${editingId}`, { method: 'PATCH', body });
        push('success', 'Integration updated', updated.name);
      } else {
        const created = await api<IntegrationView>('/integrations', { method: 'POST', body });
        push('success', 'Integration added', created.name);
      }
      setAddOpen(false);
      setEditingId(null);
      setClearCredential(false);
      setForm(EMPTY_FORM);
      await load();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  };

  const applyTemplate = (template: Record<string, unknown>) => {
    setForm((current) => ({
      ...current,
      name: String(template.name ?? current.name),
      kind: (template.kind as IntegrationKind) ?? current.kind,
      category: String(template.category ?? current.category),
      description: String(template.description ?? current.description),
      baseUrl: String(template.baseUrl ?? ''),
      authType: (template.authType as IntegrationForm['authType']) ?? 'none',
      authHeader: 'x-api-key',
      apiKey: '',
      username: '',
      password: '',
      operationsText: JSON.stringify(template.operations ?? [], null, 2),
      command: String((template.config as Record<string, unknown> | undefined)?.command ?? ''),
    }));
  };

  const test = async (integration: IntegrationView) => {
    setTestingId(integration.id);
    try {
      const result = await api<{ ok: boolean; detail: string; latencyMs: number }>(
        `/integrations/${integration.id}/test`,
        { method: 'POST' },
      );
      await load();
      push(result.ok ? 'success' : 'error', result.ok ? 'Integration reachable' : 'Integration test failed', result.detail);
    } catch (caught) {
      setError(caught);
    } finally {
      setTestingId(null);
    }
  };

  const toggle = async (integration: IntegrationView) => {
    try {
      await api(`/integrations/${integration.id}`, {
        method: 'PATCH',
        body: { enabled: !integration.enabled },
      });
      await load();
    } catch (caught) {
      setError(caught);
    }
  };

  const remove = async (integration: IntegrationView) => {
    if (!window.confirm(`Delete integration “${integration.name}”?`)) return;
    try {
      await api(`/integrations/${integration.id}`, { method: 'DELETE' });
      await load();
      push('success', 'Integration deleted');
    } catch (caught) {
      setError(caught);
    }
  };

  const execute = async () => {
    if (!executeTarget || !executeOperation) return;
    setExecuting(true);
    try {
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(executeArgs) as Record<string, unknown>;
      } catch {
        throw new Error('Arguments must be valid JSON');
      }
      const result = await api<IntegrationRunView>(`/integrations/${executeTarget.id}/execute`, {
        method: 'POST',
        body: { operation: executeOperation, args },
      });
      setExecuteResult(result);
      await load();
      push(result.status === 'ok' ? 'success' : 'error', `Operation ${result.status}`, `${result.durationMs} ms`);
    } catch (caught) {
      setError(caught);
    } finally {
      setExecuting(false);
    }
  };

  return (
    <>
      <PageHead
        eyebrow="Connect · AI integrations"
        title="External capability layer"
        description="Register HTTP services, MCP servers, CLI agents and gateways. Credentials stay encrypted and agents only reach integrations you authorize."
        actions={
          <>
            <button className="btn" onClick={() => void load()}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button className="btn btn-primary" onClick={openCreate}>
              <Plus size={14} /> Add integration
            </button>
          </>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void load()} />
        </div>
      )}

      <div className="metric-strip">
        <div className="metric-strip-item">
          <span className="metric-label">Integrations</span>
          <span className="metric-value">{integrations.length}</span>
          <span className="metric-hint">{stats.enabled} enabled</span>
        </div>
        <div className="metric-strip-item">
          <span className="metric-label">Runs</span>
          <span className="metric-value">{stats.runs}</span>
          <span className="metric-hint">recent activity</span>
        </div>
        <div className="metric-strip-item">
          <span className="metric-label">CLI tools</span>
          <span className="metric-value">{stats.available}</span>
          <span className="metric-hint">detected on host</span>
        </div>
        <div className="metric-strip-item">
          <span className="metric-label">Credential boundary</span>
          <span className="metric-value" style={{ fontSize: 18 }}>
            encrypted
          </span>
          <span className="metric-hint">never returned to clients</span>
        </div>
      </div>

      <div className="integration-layout">
        <section className="col" style={{ gap: 12 }}>
          <div className="section-title" style={{ margin: 0 }}>
            Connected services <Badge>{integrations.length}</Badge>
          </div>
          {loading ? (
            <div className="grid grid-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="skeleton" style={{ height: 170 }} />
              ))}
            </div>
          ) : integrations.length ? (
            <div className="grid grid-2">
              {integrations.map((integration) => {
                const meta = KIND_META[integration.kind];
                const Icon = meta.icon;
                return (
                  <article className="integration-card" key={integration.id}>
                    <div className="row-between" style={{ alignItems: 'flex-start' }}>
                      <div className="row" style={{ gap: 10 }}>
                        <div className={`integration-icon tone-${meta.tone}`}>
                          <Icon size={17} />
                        </div>
                        <div>
                          <div className="strong">{integration.name}</div>
                          <div className="tiny dim">{meta.label} · {integration.category}</div>
                        </div>
                      </div>
                      <Badge tone={integration.enabled ? 'ok' : 'neutral'} dot>
                        {integration.enabled ? 'enabled' : 'off'}
                      </Badge>
                    </div>
                    <p className="tiny muted integration-desc">
                      {integration.description || meta.hint}
                    </p>
                    <div className="chip-list">
                      <Badge tone="blue">{integration.operations.length} operations</Badge>
                      <Badge tone={integration.hasCredential ? 'ok' : 'warn'}>
                        <KeyRound size={10} /> {integration.hasCredential ? integration.credentialHint : integration.authType}
                      </Badge>
                      {integration.lastStatus && (
                        <Badge tone={integration.lastStatus === 'ok' ? 'ok' : 'danger'}>{integration.lastStatus}</Badge>
                      )}
                    </div>
                    <div className="row-between integration-foot">
                      <span className="tiny dim">
                        {integration.lastCheckedAt ? `checked ${timeAgo(integration.lastCheckedAt)}` : 'never checked'}
                      </span>
                      <div className="row" style={{ gap: 4 }}>
                        <button className="btn btn-sm" onClick={() => void test(integration)} disabled={testingId === integration.id}>
                          {testingId === integration.id ? <Loader2 size={12} className="spin" /> : <Activity size={12} />} Test
                        </button>
                        <button className="btn btn-sm" onClick={() => openExecute(integration)}>
                          <Play size={12} /> Run
                        </button>
                        <button className="icon-btn" title="Edit" onClick={() => openEdit(integration)}>
                          <Pencil />
                        </button>
                        <button className="icon-btn" title="Enable or disable" onClick={() => void toggle(integration)}>
                          {integration.enabled ? <CheckCircle2 /> : <XCircle />}
                        </button>
                        <button className="icon-btn" title="Delete" onClick={() => void remove(integration)}>
                          <Trash2 />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="card">
              <EmptyState
                icon={<Blocks />}
                title="No integrations yet"
                description="Connect an MCP server, an external agent, a model gateway or an installed CLI. Start from a template to see the expected shape."
                action={
                  <button className="btn btn-primary btn-sm" onClick={openCreate}>
                    <Plus size={12} /> Add integration
                  </button>
                }
              />
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <h3>Recent runs</h3>
              <Badge>{runs.length}</Badge>
            </div>
            <div className="table-wrap">
              {runs.length ? (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Integration</th>
                      <th>Operation</th>
                      <th>Status</th>
                      <th>Duration</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.slice(0, 10).map((run) => (
                      <tr key={run.id}>
                        <td>{run.integrationName}</td>
                        <td className="mono tiny">{run.operation}</td>
                        <td><StatusBadge status={run.status} /></td>
                        <td className="num">{formatMs(run.durationMs)}</td>
                        <td className="tiny dim">{timeAgo(run.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="empty-compact">No integration executions recorded yet.</div>
              )}
            </div>
          </div>
        </section>

        <aside className="col" style={{ gap: 12 }}>
          <div className="card">
            <div className="card-head">
              <h3>Host CLIs</h3>
              <Badge tone="blue">{stats.available} available</Badge>
            </div>
            <div className="card-body col" style={{ gap: 8 }}>
              {cliTools.map((tool) => (
                <div className="cli-row" key={tool.command}>
                  <div className={`cli-status ${tool.available ? 'ok' : ''}`} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="small strong mono">{tool.command}</div>
                    <div className="tiny dim truncate">{tool.available ? tool.version ?? 'installed' : tool.purpose}</div>
                  </div>
                  {tool.available && <Badge tone="ok">detected</Badge>}
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Why integrations</h3>
            </div>
            <div className="card-body col" style={{ gap: 10 }}>
              <div className="tiny muted">
                Providers answer model requests. Integrations cover everything else: MCP tools, agent
                platforms, model gateways, local services and CLIs. Agents invoke only configured
                operations, and every run is recorded.
              </div>
              <div className="divider" />
              <div className="row" style={{ gap: 8 }}>
                <Sparkles size={14} className="accent-text" />
                <span className="tiny muted">Tool calls require approval under the high-sensitivity policy.</span>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <Modal
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          setEditingId(null);
          setClearCredential(false);
        }}
        title={editingId ? 'Edit integration' : 'Add an integration'}
        wide
        footer={
          <>
            <button className="btn" onClick={() => { setAddOpen(false); setEditingId(null); setClearCredential(false); }}>Cancel</button>
            <button
              className="btn btn-primary"
              onClick={() => void save()}
              disabled={!form.name.trim() || saving}
            >
              {saving ? <span className="spinner" /> : editingId ? <Pencil size={13} /> : <Plus size={13} />}
              {editingId ? 'Save changes' : 'Add integration'}
            </button>
          </>
        }
      >
        <div className="template-row">
          <button className="template-chip" onClick={() => applyTemplate({ name: 'Hugging Face Inference', kind: 'http', category: 'AI platform', baseUrl: 'https://router.huggingface.co/v1', authType: 'bearer', operations: [{ name: 'chat', method: 'POST', path: '/chat/completions' }] })}>
            <Sparkles size={13} /> Hugging Face
          </button>
          <button className="template-chip" onClick={() => applyTemplate({ name: 'Ollama local', kind: 'http', category: 'Local models', baseUrl: 'http://127.0.0.1:11434/v1', authType: 'none', operations: [{ name: 'chat', method: 'POST', path: '/chat/completions' }] })}>
            <ServerCog size={13} /> Ollama
          </button>
          <button className="template-chip" onClick={() => applyTemplate({ name: 'MCP server', kind: 'mcp', category: 'MCP', baseUrl: 'http://127.0.0.1:8000/mcp', authType: 'none', operations: [{ name: 'tools/list', tool: 'tools/list' }] })}>
            <Blocks size={13} /> MCP
          </button>
          <button className="template-chip" onClick={() => applyTemplate({ name: 'CLI agent', kind: 'cli', category: 'CLI', authType: 'none', config: { command: 'openhands' }, operations: [{ name: 'version', command: 'openhands --version' }] })}>
            <Command size={13} /> CLI
          </button>
        </div>
        <div className="form-grid">
          <Field label="Name" full>
            <input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Research MCP server" />
          </Field>
          <Field label="Type">
            <select className="select" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as IntegrationKind })}>
              {Object.entries(KIND_META).map(([kind, meta]) => (
                <option key={kind} value={kind}>{meta.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <input className="input" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} placeholder="MCP, CLI, AI platform…" />
          </Field>
          <Field label="Base URL" hint={form.kind === 'cli' ? 'not used for CLI' : 'service endpoint'} full>
            <input className="input mono" value={form.baseUrl} onChange={(event) => setForm({ ...form, baseUrl: event.target.value })} placeholder="https://…" disabled={form.kind === 'cli'} />
          </Field>
          {form.kind === 'cli' && (
            <Field label="Executable" hint="detected by the host CLI list" full>
              <input className="input mono" value={form.command} onChange={(event) => setForm({ ...form, command: event.target.value })} placeholder="openhands" />
            </Field>
          )}
          <Field label="Authentication">
            <select className="select" value={form.authType} onChange={(event) => setForm({ ...form, authType: event.target.value as IntegrationForm['authType'] })}>
              <option value="none">None</option>
              <option value="bearer">Bearer token</option>
              <option value="api_key">API key header</option>
              <option value="basic">Basic auth</option>
            </select>
          </Field>
          {form.authType === 'api_key' && (
            <Field label="Header name">
              <input className="input mono" value={form.authHeader} onChange={(event) => setForm({ ...form, authHeader: event.target.value })} placeholder="x-api-key" />
            </Field>
          )}
          {(form.authType === 'bearer' || form.authType === 'api_key') && (
            <Field label="Secret" hint="encrypted before storage" full>
              <input className="input" type="password" autoComplete="off" value={form.apiKey} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} placeholder="token or key" />
            </Field>
          )}
          {form.authType === 'basic' && (
            <>
              <Field label="Username">
                <input className="input" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
              </Field>
              <Field label="Password">
                <input className="input" type="password" autoComplete="off" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
              </Field>
            </>
          )}
          {editingId && (
            <Field label="Credential" hint="leave blank to keep the stored secret" full>
              <label className="row tiny muted" style={{ gap: 7 }}>
                <input type="checkbox" checked={clearCredential} onChange={(event) => setClearCredential(event.target.checked)} />
                Clear the stored credential
              </label>
            </Field>
          )}
          <Field label="Description" full>
            <input className="input" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What this service provides" />
          </Field>
          <Field label="Operations" hint="JSON array: name, method, path or command/tool" full>
            <textarea className="textarea mono" rows={7} value={form.operationsText} onChange={(event) => setForm({ ...form, operationsText: event.target.value })} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(executeTarget)}
        onClose={() => setExecuteTarget(null)}
        title={executeTarget ? `Run · ${executeTarget.name}` : 'Run integration'}
        wide
        footer={
          <>
            <button className="btn" onClick={() => setExecuteTarget(null)}>Close</button>
            <button className="btn btn-primary" onClick={() => void execute()} disabled={!executeOperation || executing}>
              {executing ? <span className="spinner" /> : <Play size={13} />} Execute
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Operation" full>
            <select className="select" value={executeOperation} onChange={(event) => setExecuteOperation(event.target.value)}>
              {executeTarget?.operations.map((operation) => (
                <option key={operation.name} value={operation.name}>{operation.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Arguments" hint="JSON object" full>
            <textarea className="textarea mono" rows={5} value={executeArgs} onChange={(event) => setExecuteArgs(event.target.value)} />
          </Field>
        </div>
        {executeResult && (
          <div className="result-panel mt-12">
            <div className="row-between">
              <StatusBadge status={executeResult.status} />
              <span className="tiny dim">{executeResult.durationMs} ms</span>
            </div>
            <pre className="result-pre">{executeResult.output || executeResult.error || '(no output)'}</pre>
          </div>
        )}
      </Modal>
    </>
  );
}
