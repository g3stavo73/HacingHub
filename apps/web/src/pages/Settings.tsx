import { useCallback, useEffect, useState } from 'react';
import {
  BrainCircuit,
  Cpu,
  Github,
  Globe,
  KeyRound,
  Link2Off,
  Lock,
  Palette,
  Plus,
  Server,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { ApiKeyView, AuthProvidersView, SettingsView } from '@hacinghub/shared';
import { api } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { Badge, CopyButton, EmptyState, ErrorBanner, Field, Modal, PageHead, Spinner } from '../components/ui';
import { ServerConnect } from '../components/ServerConnect';
import { applyTheme, type ThemeChoice } from '../lib/theme';
import { timeAgo } from '../lib/format';
import { getGithubBinding } from '../lib/github';

interface SettingsForm {
  theme: ThemeChoice;
  defaultModelRecordId: string;
  webSearchKind: 'none' | 'tavily' | 'searxng';
  webSearchUrl: string;
  webSearchKey: string;
  retentionDays: string;
}

export function Settings() {
  const { user, refresh, serverConnected } = useAuth();
  const { models, services } = usePlatform();
  const { push } = useToast();
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [keys, setKeys] = useState<ApiKeyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [keyModal, setKeyModal] = useState(false);
  const [keyName, setKeyName] = useState('Automation key');
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);
  const [githubEnabled, setGithubEnabled] = useState(false);
  const [linkingGithub, setLinkingGithub] = useState(false);
  const [unlinkingGithub, setUnlinkingGithub] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [settings, keyList] = await Promise.all([
        api<SettingsView>('/settings'),
        api<ApiKeyView[]>('/keys'),
      ]);
      void api<AuthProvidersView>('/auth/providers', { auth: false })
        .then((providers) => setGithubEnabled(providers.github.enabled))
        .catch(() => setGithubEnabled(false));
      setForm({
        theme: settings.theme,
        defaultModelRecordId: settings.defaultModelRecordId ?? '',
        webSearchKind: settings.webSearch.kind,
        webSearchUrl: settings.webSearch.url,
        webSearchKey: '',
        retentionDays: String(settings.retentionDays),
      });
      setKeys(keyList);
      applyTheme(settings.theme);
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!serverConnected) return;
    void load();
  }, [load, serverConnected]);

  useEffect(() => {
    if (!form || form.theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const handler = () => applyTheme('system');
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [form?.theme]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        theme: form.theme,
        defaultModelRecordId: form.defaultModelRecordId || null,
        retentionDays: Number(form.retentionDays) || 30,
        webSearch: {
          kind: form.webSearchKind,
          url: form.webSearchUrl || undefined,
          ...(form.webSearchKey ? { apiKey: form.webSearchKey } : {}),
        },
      };
      const updated = await api<SettingsView>('/settings', { method: 'PUT', body });
      applyTheme(updated.theme);
      setForm((current) =>
        current
          ? {
              ...current,
              webSearchKey: '',
              webSearchUrl: updated.webSearch.url,
              webSearchKind: updated.webSearch.kind,
            }
          : current,
      );
      push('success', 'Settings saved');
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  };

  const createKey = async () => {
    setCreatingKey(true);
    try {
      const created = await api<{ id: string; key: string; prefix: string; warning: string }>('/keys', {
        method: 'POST',
        body: { name: keyName },
      });
      setCreatedKey(created.key);
      setKeyModal(false);
      await load();
      push('success', 'API key created', 'Copy it now — it is shown once');
    } catch (caught) {
      setError(caught);
    } finally {
      setCreatingKey(false);
    }
  };

  const revokeKey = async (key: ApiKeyView) => {
    if (!window.confirm(`Revoke API key “${key.name}”?`)) return;
    try {
      await api(`/keys/${key.id}`, { method: 'DELETE' });
      await load();
      push('success', 'API key revoked');
    } catch (caught) {
      setError(caught);
    }
  };

  const connectGithub = async () => {
    setLinkingGithub(true);
    try {
      const started = await api<{ url: string }>('/auth/github/link', {
        method: 'POST',
        body: { redirect: window.location.href, binding: getGithubBinding() },
      });
      window.location.assign(started.url);
    } catch (caught) {
      setError(caught);
      setLinkingGithub(false);
    }
  };

  const disconnectGithub = async () => {
    if (!window.confirm('Disconnect GitHub from this account?')) return;
    setUnlinkingGithub(true);
    try {
      await api('/auth/github/link', { method: 'DELETE' });
      await refresh();
      push('success', 'GitHub disconnected');
    } catch (caught) {
      setError(caught);
    } finally {
      setUnlinkingGithub(false);
    }
  };

  // Without a server there is no settings API to load; offer the connect
  // step here too instead of spinning forever on a form that cannot load.
  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Platform · Settings"
          title="Workspace settings"
          description="Conecte um servidor HacingHub para ver e alterar as configurações desta instalação."
        />
        <ServerConnect />
      </>
    );
  }

  if (loading || !form) {
    return (
      <div className="card card-pad">
        <Spinner label="Loading settings" />
      </div>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="Platform · Settings"
        title="Workspace settings"
        description="Appearance, default model, web search integration, retention and API access. Provider credentials are encrypted with the instance key and never returned to the browser."
        actions={
          <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? <span className="spinner" /> : 'Save settings'}
          </button>
        }
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void load()} />
        </div>
      )}

      <div className="grid grid-2">
        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <h3>
                <Palette size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Appearance
              </h3>
            </div>
            <div className="card-body col" style={{ gap: 13 }}>
              <Field label="Theme">
                <div className="segmented">
                  {(['dark', 'light', 'system'] as ThemeChoice[]).map((theme) => (
                    <button
                      key={theme}
                      className={form.theme === theme ? 'active' : ''}
                      onClick={() => {
                        setForm({ ...form, theme });
                        applyTheme(theme);
                      }}
                    >
                      {theme}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Default model" hint="used for new conversations without an explicit model">
                <select
                  className="select"
                  value={form.defaultModelRecordId}
                  onChange={(event) => setForm({ ...form, defaultModelRecordId: event.target.value })}
                >
                  <option value="">First enabled model</option>
                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.providerName} / {model.displayName}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Retention (days)" hint="1 – 3650">
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={3650}
                  value={form.retentionDays}
                  onChange={(event) => setForm({ ...form, retentionDays: event.target.value })}
                />
              </Field>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <Globe size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Web search
              </h3>
              <Badge tone={form.webSearchKind === 'none' ? 'neutral' : 'accent'}>{form.webSearchKind}</Badge>
            </div>
            <div className="card-body col" style={{ gap: 13 }}>
              <Field label="Provider">
                <select
                  className="select"
                  value={form.webSearchKind}
                  onChange={(event) =>
                    setForm({ ...form, webSearchKind: event.target.value as SettingsForm['webSearchKind'] })
                  }
                >
                  <option value="none">Disabled</option>
                  <option value="tavily">Tavily</option>
                  <option value="searxng">SearXNG</option>
                </select>
              </Field>
              {form.webSearchKind !== 'none' && (
                <>
                  <Field label="Endpoint URL" hint={form.webSearchKind === 'searxng' ? 'your SearXNG instance' : 'optional override'}>
                    <input
                      className="input mono"
                      value={form.webSearchUrl}
                      onChange={(event) => setForm({ ...form, webSearchUrl: event.target.value })}
                      placeholder={form.webSearchKind === 'searxng' ? 'http://127.0.0.1:8080' : 'https://api.tavily.com'}
                    />
                  </Field>
                  <Field label="API key" hint="leave blank to keep existing">
                    <input
                      className="input"
                      type="password"
                      value={form.webSearchKey}
                      onChange={(event) => setForm({ ...form, webSearchKey: event.target.value })}
                      placeholder="••••••••"
                      autoComplete="off"
                    />
                  </Field>
                </>
              )}
              <p className="tiny dim">
                The web_search tool uses this configuration. Without a key, it falls back to public search
                when the selected provider supports it, or reports that search is unavailable.
              </p>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <Server size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Runtime services
              </h3>
              <Badge tone="ok" dot>
                live
              </Badge>
            </div>
            <div className="card-body col" style={{ gap: 9 }}>
              {services
                ? Object.entries(services.services).map(([name, status]) => (
                    <div className="row-between" key={name}>
                      <div>
                        <div className="small" style={{ fontWeight: 600 }}>
                          {name}
                        </div>
                        <div className="tiny dim">{status.role ?? status.detail}</div>
                      </div>
                      <Badge tone={status.ok ? 'ok' : 'danger'} dot>
                        {status.ok ? 'online' : 'offline'}
                      </Badge>
                    </div>
                  ))
                : null}
            </div>
          </div>
        </div>

        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <h3>
                <UserRound size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Account
              </h3>
              <Badge tone="violet">{user?.role ?? 'user'}</Badge>
            </div>
            <div className="card-body col" style={{ gap: 8 }}>
              <div className="kv">
                <span>Name</span>
                <span>{user?.name}</span>
              </div>
              <div className="kv">
                <span>Email</span>
                <span className="mono tiny">{user?.email}</span>
              </div>
              <div className="kv">
                <span>User ID</span>
                <span className="mono tiny">{user?.id}</span>
              </div>
              <div className="kv">
                <span>Member since</span>
                <span>{user ? timeAgo(user.createdAt) : '—'}</span>
              </div>
              <div className="kv">
                <span>Hugging Face</span>
                <span>
                  {user?.huggingFaceLogin ? (
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <BrainCircuit size={13} /> @{user.huggingFaceLogin}
                    </span>
                  ) : (
                    <span className="tiny dim">not connected</span>
                  )}
                </span>
              </div>
              <div className="kv">
                <span>GitHub</span>
                <span>
                  {user?.githubLogin ? (
                    <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <Github size={13} /> @{user.githubLogin}
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => void disconnectGithub()}
                        disabled={unlinkingGithub}
                        title="Disconnect GitHub"
                      >
                        {unlinkingGithub ? <span className="spinner" /> : <Link2Off size={12} />}
                      </button>
                    </span>
                  ) : githubEnabled ? (
                    <button
                      className="btn btn-sm"
                      onClick={() => void connectGithub()}
                      disabled={linkingGithub}
                    >
                      {linkingGithub ? <span className="spinner" /> : <Github size={12} />} Connect
                    </button>
                  ) : (
                    <span className="tiny dim">not configured</span>
                  )}
                </span>
              </div>
              <div className="card card-pad mt-8" style={{ background: 'var(--bg-soft)' }}>
                <div className="row" style={{ gap: 7 }}>
                  <ShieldCheck size={14} style={{ color: 'var(--ok)' }} />
                  <span className="tiny muted">
                    Sessions use signed bearer tokens. Provider keys are encrypted at rest and only decrypted
                    inside the API process when a request is made.
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <KeyRound size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> API keys
              </h3>
              <button className="btn btn-sm" onClick={() => setKeyModal(true)}>
                <Plus size={12} /> Create key
              </button>
            </div>
            <div className="card-body col" style={{ gap: 8 }}>
              {keys.length ? (
                keys.map((key) => (
                  <div className="row-between" key={key.id}>
                    <div style={{ minWidth: 0 }}>
                      <div className="small truncate" style={{ fontWeight: 600 }}>
                        {key.name}
                        {key.revokedAt && <Badge tone="danger"> revoked</Badge>}
                      </div>
                      <div className="tiny dim mono">
                        {key.prefix}… · created {timeAgo(key.createdAt)}
                        {key.lastUsedAt ? ` · used ${timeAgo(key.lastUsedAt)}` : ''}
                      </div>
                    </div>
                    {!key.revokedAt && (
                      <button className="icon-btn" onClick={() => void revokeKey(key)} title="Revoke">
                        <Trash2 />
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={<KeyRound />}
                  title="No API keys"
                  description="Create a key for scripts or external automations that call the HacingHub API."
                />
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>
                <Cpu size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Architecture
              </h3>
              <Badge tone="accent">polyglot</Badge>
            </div>
            <div className="card-body col" style={{ gap: 9 }}>
              {[
                ['React 19.3.1', 'JavaScript web client for all five product experiences'],
                ['TypeScript', 'Fastify API, provider adapters and orchestration engine'],
                ['Python', 'Evaluation, tokenization, analytics and sandboxed execution worker'],
                ['PHP', 'Provider gateway for Ollama and OpenAI-compatible adapters'],
                ['.NET 8 / ASP.NET Core', 'Web host, static delivery, API proxy, tool policy and graph validation'],
              ].map(([language, role]) => (
                <div key={language} className="row-between">
                  <span className="small" style={{ fontWeight: 600 }}>
                    {language}
                  </span>
                  <span className="tiny dim" style={{ textAlign: 'right', maxWidth: 280 }}>
                    {role}
                  </span>
                </div>
              ))}
              <div className="divider" />
              <div className="row" style={{ gap: 6 }}>
                <Lock size={12} style={{ color: 'var(--muted)' }} />
                <span className="tiny dim">
                  API keys are hashed. Provider credentials are AES-256-GCM encrypted.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={keyModal}
        onClose={() => setKeyModal(false)}
        title="Create API key"
        footer={
          <>
            <button className="btn" onClick={() => setKeyModal(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => void createKey()} disabled={creatingKey}>
              {creatingKey ? <span className="spinner" /> : 'Create key'}
            </button>
          </>
        }
      >
        <Field label="Key name" hint="for your own reference">
          <input className="input" value={keyName} onChange={(event) => setKeyName(event.target.value)} maxLength={80} />
        </Field>
      </Modal>

      <Modal
        open={Boolean(createdKey)}
        onClose={() => setCreatedKey(null)}
        title="API key created"
        footer={
          <button className="btn btn-primary" onClick={() => setCreatedKey(null)}>
            I stored the key
          </button>
        }
      >
        <p className="small muted">
          Copy this key now. HacingHub stores only its hash and cannot show it again.
        </p>
        <div className="card card-pad mt-12" style={{ background: 'var(--bg-soft)' }}>
          <div className="row-between" style={{ gap: 8 }}>
            <code className="mono tiny" style={{ wordBreak: 'break-all' }}>
              {createdKey}
            </code>
            {createdKey && <CopyButton text={createdKey} />}
          </div>
        </div>
      </Modal>
    </>
  );
}
