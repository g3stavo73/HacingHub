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
  ExternalLink,
  Github,
  KeyRound,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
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
import { ApiError, api, hasServer } from '../api';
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

type KindFilter = 'all' | IntegrationKind;

/** GET /github/status shape (see apps/api/src/routes/githubApp.ts). */
interface GitHubInstallationView {
  id: number;
  account: string;
  targetType: string;
  repositorySelection: string;
  appSlug: string;
}

interface GitHubAppStatus {
  configured: boolean;
  slug: string;
  appId: number | null;
  installUrl: string;
  writeEnabled: boolean;
  allowAllUsers: boolean;
  userGithubLogin: string | null;
  installations: GitHubInstallationView[];
  error: string | null;
}

/** POST /github/test shape; fields beyond `ok` are optional. */
interface GitHubAppTestResult {
  ok: boolean;
  detail?: string;
  message?: string;
  latencyMs?: number;
  installation?: { id: number; account: string };
  permissions?: Record<string, string>;
  expiresAt?: string;
}

/** The platform GitHub App. These are the App's known facts; the live
 * status endpoint is the source of truth whenever a server answers. */
const GITHUB_APP_SLUG = 'hacinghub';
const GITHUB_APP_ID = 6101774;
const GITHUB_APP_INSTALL_URL = 'https://github.com/apps/hacinghub';
const GITHUB_APP_PERMISSIONS: Array<{ scope: string; access: string }> = [
  { scope: 'Contents', access: 'read/write' },
  { scope: 'Issues', access: 'read/write' },
  { scope: 'Pull requests', access: 'read/write' },
  { scope: 'Metadata', access: 'read-only' },
];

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
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [query, setQuery] = useState('');
  // Platform GitHub App (separate from user-created integrations below).
  const serverConnected = hasServer();
  const [githubStatus, setGithubStatus] = useState<GitHubAppStatus | null>(null);
  const [githubLoading, setGithubLoading] = useState(false);
  const [githubLoadError, setGithubLoadError] = useState<string | null>(null);
  const [githubTest, setGithubTest] = useState<{ ok: boolean; detail: string; viaStatusFallback: boolean } | null>(null);
  const [githubTesting, setGithubTesting] = useState(false);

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

  const loadGitHubStatus = useCallback(async () => {
    if (!hasServer()) return;
    setGithubLoading(true);
    try {
      const status = await api<GitHubAppStatus>('/github/status');
      setGithubStatus(status);
      setGithubLoadError(null);
    } catch (caught) {
      setGithubStatus(null);
      setGithubLoadError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setGithubLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGitHubStatus();
  }, [loadGitHubStatus]);

  const testGitHubApp = async () => {
    if (!hasServer()) return;
    setGithubTesting(true);
    try {
      const result = await api<GitHubAppTestResult>('/github/test', { method: 'POST' });
      const extras: string[] = [];
      if (result.installation) extras.push(`installation ${result.installation.account} (#${result.installation.id})`);
      if (result.permissions) {
        extras.push(`permissions: ${Object.entries(result.permissions).map(([scope, access]) => `${scope} ${access}`).join(', ')}`);
      }
      if (result.expiresAt) extras.push(`token expires ${result.expiresAt}`);
      setGithubTest({
        ok: result.ok,
        detail:
          result.detail ??
          result.message ??
          (result.ok
            ? `Connection test passed${extras.length ? ` — ${extras.join(' · ')}.` : '.'}`
            : 'Connection test failed.'),
        viaStatusFallback: false,
      });
    } catch (caught) {
      // POST /github/test is being added separately; older servers answer
      // 404. Fall back to the status endpoint instead of reporting a
      // failure for an endpoint that does not exist yet.
      if (caught instanceof ApiError && caught.status === 404) {
        try {
          const status = await api<GitHubAppStatus>('/github/status');
          setGithubStatus(status);
          setGithubLoadError(null);
          setGithubTest({
            ok: status.configured && !status.error,
            detail: status.error
              ?? (status.configured
                ? `App is configured${status.installations.length ? ` with ${status.installations.length} installation(s)` : ' with no installations listed'}.`
                : 'App is not configured on this server.'),
            viaStatusFallback: true,
          });
        } catch (fallbackCaught) {
          setGithubTest({
            ok: false,
            detail: fallbackCaught instanceof Error ? fallbackCaught.message : String(fallbackCaught),
            viaStatusFallback: true,
          });
        }
      } else {
        setGithubTest({
          ok: false,
          detail: caught instanceof Error ? caught.message : String(caught),
          viaStatusFallback: false,
        });
      }
    } finally {
      setGithubTesting(false);
    }
  };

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
    const testedOk = integrations.filter((integration) => integration.lastStatus === 'ok').length;
    const neverTested = integrations.filter((integration) => !integration.lastCheckedAt).length;
    return { enabled, available, runs: runs.length, testedOk, neverTested };
  }, [integrations, cliTools, runs]);

  const kindCounts = useMemo(() => {
    const counts = new Map<IntegrationKind, number>();
    for (const integration of integrations) counts.set(integration.kind, (counts.get(integration.kind) ?? 0) + 1);
    return counts;
  }, [integrations]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return integrations.filter((integration) => {
      if (kindFilter !== 'all' && integration.kind !== kindFilter) return false;
      if (!needle) return true;
      return `${integration.name} ${integration.category} ${integration.description}`.toLowerCase().includes(needle);
    });
  }, [integrations, kindFilter, query]);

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
        eyebrow="Infrastructure · AI integrations"
        title="External capability layer"
        description="Providers supply models. Integrations connect everything else — MCP servers, external agents, model gateways, HTTP services and host CLIs. Agents only reach integrations you authorize, and only through their configured operations."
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
          <span className="metric-label">Tested OK</span>
          <span className="metric-value">{stats.testedOk}</span>
          <span className="metric-hint">passed a connection test</span>
        </div>
        <div className="metric-strip-item">
          <span className="metric-label">Never tested</span>
          <span className="metric-value">{stats.neverTested}</span>
          <span className="metric-hint">status unknown until tested</span>
        </div>
        <div className="metric-strip-item">
          <span className="metric-label">CLI tools</span>
          <span className="metric-value">{stats.available}</span>
          <span className="metric-hint">detected on host</span>
        </div>
      </div>

      <div className="infra-note" style={{ marginBottom: 16 }}>
        An integration is only <strong>operational</strong> after a successful connection test — a
        registered integration that was never tested, or whose last test failed, is shown as such and
        must not be treated as working. Credentials stay encrypted and are never returned to the browser.
      </div>

      <section className="card" style={{ marginBottom: 16 }} aria-label="GitHub App">
        <div className="card-head">
          <h3>
            <Github size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            GitHub App · HacingHub
          </h3>
          {!serverConnected ? (
            <Badge tone="neutral">no server connected</Badge>
          ) : githubLoading ? (
            <Badge tone="neutral">checking…</Badge>
          ) : githubStatus ? (
            <Badge tone={githubStatus.configured ? 'ok' : 'warn'} dot>
              {githubStatus.configured ? 'configured' : 'not configured'}
            </Badge>
          ) : (
            <Badge tone="danger">status unavailable</Badge>
          )}
        </div>
        <div className="card-body col" style={{ gap: 12 }}>
          <div className="tiny muted">
            The platform-managed GitHub App — separate from the user-created integrations
            below. Agents reach GitHub repositories through it. Like any integration here,
            it is only operational after a successful connection test.
          </div>
          {!serverConnected && (
            <div className="tiny muted">
              No HacingHub server is connected, so the App status cannot be checked from
              this standalone build. Connect a server to see whether the App is configured
              and installed — nothing here is operational until then.
            </div>
          )}
          {serverConnected && githubLoadError && (
            <div className="tiny" style={{ color: 'var(--danger)' }}>
              Could not load the GitHub App status: {githubLoadError}
            </div>
          )}
          {serverConnected && githubLoading && (
            <div className="skeleton" style={{ height: 64 }} />
          )}
          <div className="chip-list">
            <Badge tone="blue">slug: {githubStatus?.slug ?? GITHUB_APP_SLUG}</Badge>
            <Badge tone="blue">App ID: {githubStatus?.appId ?? GITHUB_APP_ID}</Badge>
            <Badge tone={githubStatus ? (githubStatus.writeEnabled ? 'ok' : 'neutral') : 'neutral'}>
              writes {githubStatus ? (githubStatus.writeEnabled ? 'enabled' : 'disabled') : 'unknown'}
            </Badge>
            {githubStatus?.userGithubLogin && (
              <Badge tone="neutral">signed in as {githubStatus.userGithubLogin}</Badge>
            )}
          </div>
          {serverConnected && githubStatus && (
            <div>
              <div className="small strong" style={{ marginBottom: 6 }}>Installations</div>
              {githubStatus.error && (
                <div className="tiny" style={{ color: 'var(--danger)', marginBottom: 6 }}>
                  {githubStatus.error}
                </div>
              )}
              {githubStatus.installations.length ? (
                <div className="col" style={{ gap: 6 }}>
                  {githubStatus.installations.map((installation) => (
                    <div className="row" key={installation.id} style={{ gap: 8 }}>
                      <Github size={13} className="dim" style={{ flex: 'none' }} />
                      <span className="small strong">{installation.account}</span>
                      <span className="tiny dim">
                        installation #{installation.id} · {installation.targetType} · {installation.repositorySelection}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="tiny muted">No installations listed for this server.</span>
              )}
            </div>
          )}
          <div>
            <div className="small strong" style={{ marginBottom: 6 }}>App&rsquo;s configured permissions</div>
            <div className="chip-list">
              {GITHUB_APP_PERMISSIONS.map((permission) => (
                <Badge key={permission.scope} tone={permission.access === 'read-only' ? 'neutral' : 'blue'}>
                  {permission.scope} · {permission.access}
                </Badge>
              ))}
            </div>
          </div>
          <div className="row-between" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <a className="btn btn-sm" href={GITHUB_APP_INSTALL_URL} target="_blank" rel="noreferrer">
              <ExternalLink size={12} /> Install the App
            </a>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              {githubTest ? (
                <Badge tone={githubTest.ok ? 'ok' : 'danger'} dot>
                  {githubTest.ok ? 'test passed' : 'test failed'}
                </Badge>
              ) : (
                <Badge tone="warn">never tested</Badge>
              )}
              <button
                className="btn btn-sm"
                onClick={() => void testGitHubApp()}
                disabled={!serverConnected || githubTesting}
                title={serverConnected ? undefined : 'Connect a server first'}
              >
                {githubTesting ? <Loader2 size={12} className="spin" /> : <Activity size={12} />} Test connection
              </button>
            </div>
          </div>
          {githubTest && (
            <div className="tiny muted">
              {githubTest.detail}
              {githubTest.viaStatusFallback &&
                ' (Derived from /github/status — the dedicated test endpoint is not on this server yet.)'}
            </div>
          )}
        </div>
      </section>

      <div className="integration-layout">
        <section className="col" style={{ gap: 12 }}>
          <div className="infra-filter">
            <div className="row grow" style={{ gap: 6, minWidth: 0, flex: 1 }}>
              <Search size={14} className="dim" style={{ flex: 'none' }} />
              <input
                className="input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter integrations…"
                aria-label="Filter integrations"
              />
            </div>
          </div>
          <div className="infra-chips" role="group" aria-label="Filter by kind">
            <button
              type="button"
              className={`infra-chip ${kindFilter === 'all' ? 'active' : ''}`}
              onClick={() => setKindFilter('all')}
            >
              All ({integrations.length})
            </button>
            {(Object.entries(KIND_META) as Array<[IntegrationKind, (typeof KIND_META)[IntegrationKind]]>).map(
              ([kind, meta]) => (
                <button
                  key={kind}
                  type="button"
                  className={`infra-chip ${kindFilter === kind ? 'active' : ''}`}
                  onClick={() => setKindFilter(kind)}
                >
                  {meta.label} ({kindCounts.get(kind) ?? 0})
                </button>
              ),
            )}
          </div>

          <div className="section-title" style={{ margin: 0 }}>
            Connected services <Badge>{filtered.length}</Badge>
          </div>
          {loading ? (
            <div className="grid grid-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="skeleton" style={{ height: 170 }} />
              ))}
            </div>
          ) : filtered.length ? (
            <div className="grid grid-2">
              {filtered.map((integration) => {
                const meta = KIND_META[integration.kind];
                const Icon = meta.icon;
                const operational =
                  integration.lastStatus === 'ok'
                    ? 'ok'
                    : integration.lastStatus
                      ? 'failed'
                      : 'untested';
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
                      <Badge tone={operational === 'ok' ? 'ok' : operational === 'failed' ? 'danger' : 'warn'}>
                        {operational === 'ok'
                          ? 'test passed'
                          : operational === 'failed'
                            ? `last test: ${integration.lastStatus}`
                            : 'never tested'}
                      </Badge>
                    </div>
                    {integration.operations.length > 0 && (
                      <div className="infra-ops" aria-label="Operations">
                        {integration.operations.slice(0, 5).map((operation) => (
                          <span className="infra-op-chip" key={operation.name} title={operation.description || operation.path}>
                            {operation.method ? `${operation.method} ` : ''}{operation.name}
                          </span>
                        ))}
                        {integration.operations.length > 5 && (
                          <span className="infra-op-chip">+{integration.operations.length - 5} more</span>
                        )}
                      </div>
                    )}
                    <div className="row-between integration-foot">
                      <span className="tiny dim">
                        {integration.lastCheckedAt ? `checked ${timeAgo(integration.lastCheckedAt)}` : 'never checked — run Test before relying on it'}
                      </span>
                      <div className="row" style={{ gap: 4 }}>
                        <button className="btn btn-sm" onClick={() => void test(integration)} disabled={testingId === integration.id}>
                          {testingId === integration.id ? <Loader2 size={12} className="spin" /> : <Activity size={12} />} Test
                        </button>
                        <button className="btn btn-sm" onClick={() => openExecute(integration)} disabled={!integration.enabled || runningId === integration.id}>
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
                title={integrations.length ? 'No integrations match' : 'No integrations yet'}
                description={
                  integrations.length
                    ? 'Adjust the search or kind filter.'
                    : 'Connect an MCP server, an external agent, a model gateway or an installed CLI. Start from a template to see the expected shape.'
                }
                action={
                  integrations.length ? undefined : (
                    <button className="btn btn-sm" onClick={openCreate}>
                      <Plus size={12} /> Add integration
                    </button>
                  )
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
                <EmptyState
                  icon={<Activity />}
                  title="No integration executions yet"
                  description="Run an integration operation to see executions here."
                />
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
              {cliTools.length === 0 && (
                <span className="tiny muted">No host CLIs detected.</span>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Why integrations</h3>
            </div>
            <div className="card-body col" style={{ gap: 10 }}>
              <div className="tiny muted">
                Every operation an agent can call is listed on its integration card, and every
                run is recorded under Recent runs. Integrations never grant themselves new
                permissions — agents only reach the operations you configured.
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
