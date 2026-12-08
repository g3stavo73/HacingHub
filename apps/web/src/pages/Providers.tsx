import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  Cloud,
  Cpu,
  DownloadCloud,
  KeyRound,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  UserRound,
  Wifi,
} from 'lucide-react';
import type {
  Capability,
  DiscoveredModel,
  ModelView,
  ProviderCapabilitiesView,
  ProviderKind,
  ProviderView,
} from '@hacinghub/shared';
import { api } from '../api';
import { usePlatform, useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, Field, Modal, PageHead, Spinner, Toggle } from '../components/ui';
import { ProviderLogo } from '../components/ProviderLogo';
import { formatCost, formatNumber, timeAgo } from '../lib/format';

const KINDS: Array<{
  kind: ProviderKind;
  label: string;
  description: string;
  baseUrl: string;
  needsKey: boolean;
}> = [
  {
    kind: 'openai',
    label: 'OpenAI',
    description: 'GPT models through the Chat Completions API',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
  },
  {
    kind: 'anthropic',
    label: 'Anthropic',
    description: 'Claude models through the Messages API',
    baseUrl: 'https://api.anthropic.com',
    needsKey: true,
  },
  {
    kind: 'gemini',
    label: 'Google Gemini',
    description: 'Gemini models through generateContent',
    baseUrl: 'https://generativelanguage.googleapis.com',
    needsKey: true,
  },
  {
    kind: 'xai',
    label: 'xAI',
    description: 'Grok models through the OpenAI-compatible API',
    baseUrl: 'https://api.x.ai/v1',
    needsKey: true,
  },
  {
    kind: 'mistral',
    label: 'Mistral AI',
    description: 'Mistral, Mixtral and Codestral models',
    baseUrl: 'https://api.mistral.ai/v1',
    needsKey: true,
  },
  {
    kind: 'deepseek',
    label: 'DeepSeek',
    description: 'DeepSeek chat and reasoning models',
    baseUrl: 'https://api.deepseek.com/v1',
    needsKey: true,
  },
  {
    kind: 'groq',
    label: 'Groq',
    description: 'Low-latency inference on Groq hardware',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
  },
  {
    kind: 'qwen',
    label: 'Qwen',
    description: 'Alibaba DashScope OpenAI-compatible endpoint',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    needsKey: true,
  },
  {
    kind: 'moonshot',
    label: 'Moonshot / Kimi',
    description: 'Kimi models from Moonshot AI',
    baseUrl: 'https://api.moonshot.ai/v1',
    needsKey: true,
  },
  {
    kind: 'cohere',
    label: 'Cohere',
    description: 'Command models through the compatibility API',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    needsKey: true,
  },
  {
    kind: 'perplexity',
    label: 'Perplexity',
    description: 'Sonar models with live web search grounding',
    baseUrl: 'https://api.perplexity.ai',
    needsKey: true,
  },
  {
    kind: 'together',
    label: 'Together AI',
    description: 'Hosted open models on Together inference',
    baseUrl: 'https://api.together.xyz/v1',
    needsKey: true,
  },
  {
    kind: 'fireworks',
    label: 'Fireworks AI',
    description: 'Fast hosted inference for open models',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    needsKey: true,
  },
  {
    kind: 'cerebras',
    label: 'Cerebras',
    description: 'Wafer-scale inference through an OpenAI-compatible API',
    baseUrl: 'https://api.cerebras.ai/v1',
    needsKey: true,
  },
  {
    kind: 'openrouter',
    label: 'OpenRouter',
    description: 'One endpoint across many upstream model providers',
    baseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
  },
  {
    kind: 'huggingface',
    label: 'Hugging Face',
    description: 'Inference Providers router with a token or account connection',
    baseUrl: 'https://router.huggingface.co/v1',
    needsKey: true,
  },
  {
    kind: 'ollama',
    label: 'Ollama',
    description: 'Local Ollama runtime through its OpenAI-compatible endpoint',
    baseUrl: 'http://127.0.0.1:11434/v1',
    needsKey: false,
  },
  {
    kind: 'compatible',
    label: 'OpenAI-compatible',
    description: 'vLLM, LM Studio, LiteLLM, gateways and custom servers',
    baseUrl: '',
    needsKey: false,
  },
  {
    kind: 'mock',
    label: 'Mock provider',
    description: 'Deterministic local responses for development and tests',
    baseUrl: 'mock://local',
    needsKey: false,
  },
  {
    kind: 'external',
    label: 'External adapter',
    description: 'Delegate wire formats to the PHP gateway or another host',
    baseUrl: 'http://127.0.0.1:12200',
    needsKey: false,
  },
];

const CAPABILITIES: Capability[] = ['streaming', 'tools', 'vision', 'json', 'reasoning'];

interface ProviderForm {
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  organization: string;
  remoteKind: string;
  remoteBaseUrl: string;
}

interface ModelForm {
  modelId: string;
  displayName: string;
  contextWindow: string;
  maxOutputTokens: string;
  inputPricePerMTok: string;
  outputPricePerMTok: string;
  capabilities: Capability[];
}

const EMPTY_MODEL: ModelForm = {
  modelId: '',
  displayName: '',
  contextWindow: '',
  maxOutputTokens: '',
  inputPricePerMTok: '',
  outputPricePerMTok: '',
  capabilities: ['streaming'],
};

type StatusFilter = 'all' | 'enabled' | 'disabled' | 'no-credential';

export function Providers() {
  const { providers, models, refreshModels, refreshStats } = usePlatform();
  const [searchParams, setSearchParams] = useSearchParams();
  const { push } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState<ProviderForm>({
    name: '',
    kind: 'openai',
    baseUrl: KINDS[0]?.baseUrl ?? '',
    apiKey: '',
    organization: '',
    remoteKind: 'openai',
    remoteBaseUrl: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; detail: string; latencyMs?: number }>>({});
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [discoveries, setDiscoveries] = useState<Array<DiscoveredModel & { alreadyRegistered?: boolean }>>([]);
  const [discovering, setDiscovering] = useState(false);
  const [addingDiscovered, setAddingDiscovered] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [modelForm, setModelForm] = useState<ModelForm>(EMPTY_MODEL);
  const [addingModel, setAddingModel] = useState(false);
  const [capabilities, setCapabilities] = useState<ProviderCapabilitiesView | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const selected = providers.find((provider) => provider.id === selectedId) ?? providers[0] ?? null;
  const selectedModels = useMemo(
    () => models.filter((model) => model.providerId === selected?.id),
    [models, selected?.id],
  );

  const summary = useMemo(
    () => ({
      total: providers.length,
      enabled: providers.filter((provider) => provider.enabled).length,
      withCredential: providers.filter((provider) => provider.hasCredential || provider.authMethod === 'oauth').length,
      withoutCredential: providers.filter(
        (provider) => !provider.hasCredential && provider.authMethod !== 'oauth',
      ).length,
      models: providers.reduce((total, provider) => total + provider.modelCount, 0),
    }),
    [providers],
  );

  const filteredProviders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return providers.filter((provider) => {
      if (statusFilter === 'enabled' && !provider.enabled) return false;
      if (statusFilter === 'disabled' && provider.enabled) return false;
      if (statusFilter === 'no-credential' && (provider.hasCredential || provider.authMethod === 'oauth')) return false;
      if (!needle) return true;
      const label = KINDS.find((kind) => kind.kind === provider.kind)?.label ?? provider.kind;
      return `${provider.name} ${label} ${provider.kind}`.toLowerCase().includes(needle);
    });
  }, [providers, query, statusFilter]);

  const selectedTest = selected ? testResults[selected.id] : undefined;

  useEffect(() => {
    if (!selectedId && providers[0]) setSelectedId(providers[0].id);
  }, [providers, selectedId]);

  useEffect(() => {
    void api<ProviderCapabilitiesView>('/providers/oauth/capabilities')
      .then(setCapabilities)
      .catch(() => setCapabilities(null));
  }, []);

  useEffect(() => {
    const status = searchParams.get('hf');
    if (!status) return;
    if (status === 'connected') {
      push('success', 'Hugging Face connected', `Account @${searchParams.get('account') ?? 'linked'}`);
      void refreshModels();
      void refreshStats();
    } else {
      push('error', 'Hugging Face connection failed', searchParams.get('hf_error') ?? 'Unknown error');
    }
    searchParams.delete('hf');
    searchParams.delete('account');
    searchParams.delete('hf_error');
    setSearchParams(searchParams, { replace: true });
  }, [searchParams, setSearchParams, push, refreshModels, refreshStats]);

  const chooseKind = (kind: ProviderKind) => {
    const definition = KINDS.find((entry) => entry.kind === kind);
    setForm((current) => ({
      ...current,
      kind,
      baseUrl: definition?.baseUrl ?? '',
      name: current.name || definition?.label || '',
    }));
  };

  const createProvider = async () => {
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        kind: form.kind,
        baseUrl: form.baseUrl.trim() || undefined,
        apiKey: form.apiKey.trim() || undefined,
        organization: form.organization.trim() || undefined,
        authMethod:
          form.kind === 'mock' || form.kind === 'ollama'
            ? 'none'
            : form.apiKey.trim()
              ? 'api_key'
              : 'none',
      };
      if (form.kind === 'external') {
        body.config = {
          remoteKind: form.remoteKind,
          remoteBaseUrl: form.remoteBaseUrl.trim() || undefined,
        };
      }
      const created = await api<ProviderView>('/providers', { method: 'POST', body });
      await refreshModels();
      await refreshStats();
      setSelectedId(created.id);
      setAddOpen(false);
      setForm({ ...form, name: '', apiKey: '', organization: '', remoteBaseUrl: '' });
      push('success', 'Provider registered', created.name);
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  };

  const connectHuggingFace = async () => {
    setConnecting(true);
    try {
      const started = await api<{ url: string }>('/providers/oauth/huggingface/start', {
        method: 'POST',
        body: { redirect: window.location.href },
      });
      window.location.assign(started.url);
    } catch (caught) {
      setError(caught);
      setConnecting(false);
    }
  };

  const testProvider = async (provider: ProviderView) => {
    setTesting(provider.id);
    try {
      const result = await api<{ ok: boolean; detail: string; latencyMs?: number }>(`/providers/${provider.id}/test`, {
        method: 'POST',
      });
      setTestResults((current) => ({ ...current, [provider.id]: result }));
      push(result.ok ? 'success' : 'error', result.ok ? 'Provider reachable' : 'Provider test failed', result.detail);
    } catch (caught) {
      setError(caught);
    } finally {
      setTesting(null);
    }
  };

  const toggleProvider = async (provider: ProviderView) => {
    try {
      await api(`/providers/${provider.id}`, { method: 'PATCH', body: { enabled: !provider.enabled } });
      await refreshModels();
    } catch (caught) {
      setError(caught);
    }
  };

  const removeProvider = async (provider: ProviderView) => {
    if (!window.confirm(`Delete “${provider.name}” and all of its models?`)) return;
    try {
      await api(`/providers/${provider.id}`, { method: 'DELETE' });
      await refreshModels();
      await refreshStats();
      setSelectedId(null);
      push('success', 'Provider deleted');
    } catch (caught) {
      setError(caught);
    }
  };

  const openDiscover = async (provider: ProviderView) => {
    setDiscoverOpen(true);
    setDiscovering(true);
    setDiscoveries([]);
    setSelectedId(provider.id);
    try {
      const result = await api<{ models: Array<DiscoveredModel & { alreadyRegistered?: boolean }> }>(
        `/providers/${provider.id}/discover-models`,
        { method: 'POST' },
      );
      setDiscoveries(result.models);
      if (result.models.length === 0) push('info', 'No models discovered', 'This adapter may not expose a model list.');
    } catch (caught) {
      setError(caught);
      setDiscoverOpen(false);
    } finally {
      setDiscovering(false);
    }
  };

  const addDiscovered = async (model: DiscoveredModel & { alreadyRegistered?: boolean }) => {
    if (!selected) return;
    setAddingDiscovered(true);
    try {
      await api(`/providers/${selected.id}/models`, {
        method: 'POST',
        body: {
          modelId: model.modelId,
          displayName: model.displayName,
          contextWindow: model.contextWindow ?? 0,
          maxOutputTokens: model.maxOutputTokens ?? 0,
          capabilities: model.capabilities ?? ['streaming'],
          metadata: model.metadata ?? {},
        },
      });
      setDiscoveries((current) =>
        current.map((entry) => (entry.modelId === model.modelId ? { ...entry, alreadyRegistered: true } : entry)),
      );
      await refreshModels();
      push('success', 'Model registered', model.displayName);
    } catch (caught) {
      setError(caught);
    } finally {
      setAddingDiscovered(false);
    }
  };

  const addModel = async () => {
    if (!selected) return;
    setAddingModel(true);
    try {
      await api(`/providers/${selected.id}/models`, {
        method: 'POST',
        body: {
          modelId: modelForm.modelId.trim(),
          displayName: modelForm.displayName.trim() || modelForm.modelId.trim(),
          contextWindow: Number(modelForm.contextWindow) || 0,
          maxOutputTokens: Number(modelForm.maxOutputTokens) || 0,
          inputPricePerMTok: Number(modelForm.inputPricePerMTok) || 0,
          outputPricePerMTok: Number(modelForm.outputPricePerMTok) || 0,
          capabilities: modelForm.capabilities,
          enabled: true,
        },
      });
      await refreshModels();
      setModelOpen(false);
      setModelForm(EMPTY_MODEL);
      push('success', 'Model registered');
    } catch (caught) {
      setError(caught);
    } finally {
      setAddingModel(false);
    }
  };

  const toggleModel = async (model: ModelView) => {
    try {
      await api(`/models/${model.id}`, { method: 'PATCH', body: { enabled: !model.enabled } });
      await refreshModels();
    } catch (caught) {
      setError(caught);
    }
  };

  const removeModel = async (model: ModelView) => {
    if (!window.confirm(`Remove model “${model.displayName}”?`)) return;
    try {
      await api(`/models/${model.id}`, { method: 'DELETE' });
      await refreshModels();
      push('success', 'Model removed');
    } catch (caught) {
      setError(caught);
    }
  };

  return (
    <>
      <PageHead
        eyebrow="Infrastructure · Providers"
        title="Provider and model registry"
        description="Providers supply models and inference. Register a provider, verify connectivity, discover models and control exactly which models are available to chats, comparisons and agents."
        actions={
          <>
            {capabilities?.huggingfaceOAuth.enabled && (
              <button className="btn" onClick={() => void connectHuggingFace()} disabled={connecting}>
                {connecting ? <span className="spinner" /> : <Link2 size={13} />} Log in with Hugging Face
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
              <Plus /> Add provider
            </button>
          </>
        }
      />

      {/* How a connection is put together: provider, account, credential, model. */}
      <div className="infra-legend" aria-label="How provider connections work">
        <div className="infra-legend-item">
          <span className="infra-legend-step">1 · Provider</span>
          <span className="infra-legend-title">The service</span>
          <span className="infra-legend-text">OpenAI, Anthropic, Ollama… — the API HacingHub talks to.</span>
        </div>
        <div className="infra-legend-item">
          <span className="infra-legend-step">2 · Account connection</span>
          <span className="infra-legend-title">OAuth login</span>
          <span className="infra-legend-text">A linked account (e.g. Hugging Face) that authorizes access.</span>
        </div>
        <div className="infra-legend-item">
          <span className="infra-legend-step">3 · Credential</span>
          <span className="infra-legend-title">API key or token</span>
          <span className="infra-legend-text">Encrypted at rest, never shown again. Inference needs one.</span>
        </div>
        <div className="infra-legend-item">
          <span className="infra-legend-step">4 · Model</span>
          <span className="infra-legend-title">What you actually use</span>
          <span className="infra-legend-text">Individual models, each enabled or disabled for the workspace.</span>
        </div>
      </div>
      <div className="infra-note" style={{ marginBottom: 16 }}>
        Signing in to a provider&apos;s website does <strong>not</strong> authorize inference here. A model
        only becomes usable when its provider has a credential or a linked account connection registered
        above — and the model itself is enabled.
      </div>

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void refreshModels()} />
        </div>
      )}

      <div className="infra-split">
        <aside className="col" style={{ gap: 10 }}>
          <div className="grid grid-3" style={{ gap: 8 }}>
            <div className="stat">
              <span className="stat-label">Providers</span>
              <span className="stat-value" style={{ fontSize: 20 }}>{summary.total}</span>
              <span className="stat-sub">{summary.enabled} enabled</span>
            </div>
            <div className="stat">
              <span className="stat-label">Models</span>
              <span className="stat-value" style={{ fontSize: 20 }}>{summary.models}</span>
              <span className="stat-sub">registered</span>
            </div>
            <div className="stat">
              <span className="stat-label">No credential</span>
              <span className="stat-value" style={{ fontSize: 20 }}>{summary.withoutCredential}</span>
              <span className="stat-sub">need a key or login</span>
            </div>
          </div>

          <div className="infra-filter">
            <div className="row grow" style={{ gap: 6, minWidth: 0, flex: 1 }}>
              <Search size={14} className="dim" style={{ flex: 'none' }} />
              <input
                className="input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter providers…"
                aria-label="Filter providers"
              />
            </div>
          </div>
          <div className="infra-chips" role="group" aria-label="Filter by status">
            {(
              [
                ['all', 'All'],
                ['enabled', 'Enabled'],
                ['disabled', 'Disabled'],
                ['no-credential', 'No credential'],
              ] as Array<[StatusFilter, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`infra-chip ${statusFilter === value ? 'active' : ''}`}
                onClick={() => setStatusFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="infra-list">
            {filteredProviders.length ? (
              filteredProviders.map((provider) => {
                const test = testResults[provider.id];
                return (
                  <div
                    key={provider.id}
                    className={`infra-list-item ${selected?.id === provider.id ? 'active' : ''}`}
                    onClick={() => setSelectedId(provider.id)}
                  >
                    <div className="row-between" style={{ alignItems: 'flex-start' }}>
                      <div className="row" style={{ gap: 9 }}>
                        <ProviderLogo kind={provider.kind} size={32} />
                        <div>
                          <div className="small" style={{ fontWeight: 650 }}>
                            {provider.name}
                          </div>
                          <div className="tiny dim">{KINDS.find((kind) => kind.kind === provider.kind)?.label ?? provider.kind}</div>
                        </div>
                      </div>
                      <Badge tone={provider.enabled ? 'ok' : 'neutral'} dot>
                        {provider.enabled ? 'enabled' : 'disabled'}
                      </Badge>
                    </div>
                    <div className="row mt-8" style={{ gap: 5, flexWrap: 'wrap' }}>
                      <Badge tone="blue">{provider.modelCount} models</Badge>
                      <Badge tone={provider.hasCredential || provider.authMethod === 'oauth' ? 'ok' : 'warn'}>
                        {provider.authMethod === 'oauth' ? <UserRound size={10} /> : <KeyRound size={10} />}
                        {provider.authMethod === 'oauth'
                          ? `@${provider.accountLabel ?? 'account'}`
                          : provider.hasCredential
                            ? provider.credentialHint ?? 'credential set'
                            : 'no credential'}
                      </Badge>
                    </div>
                    {(test || provider.baseUrl) && (
                      <div className="tiny dim mt-8 truncate">
                        {test ? `${test.ok ? '✓' : '✕'} ${test.detail}` : provider.baseUrl}
                      </div>
                    )}
                    <div className="row" style={{ gap: 4, marginTop: 9 }} onClick={(event) => event.stopPropagation()}>
                      <button className="btn btn-sm" onClick={() => void testProvider(provider)} disabled={testing === provider.id}>
                        {testing === provider.id ? <span className="spinner" /> : <Activity size={12} />} Test
                      </button>
                      <button className="btn btn-sm" onClick={() => void openDiscover(provider)}>
                        <DownloadCloud size={12} /> Discover
                      </button>
                      <button className="icon-btn" title="Enable/disable" onClick={() => void toggleProvider(provider)}>
                        <ShieldCheck />
                      </button>
                      <button className="icon-btn" title="Delete" onClick={() => void removeProvider(provider)}>
                        <Trash2 />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="card">
                <EmptyState
                  icon={<Cloud />}
                  title={providers.length ? 'No providers match' : 'No providers'}
                  description={
                    providers.length
                      ? 'Adjust the search or status filter.'
                      : 'Start with the mock provider to explore the platform, or connect a real API.'
                  }
                  action={
                    providers.length ? undefined : (
                      <button className="btn btn-primary btn-sm" onClick={() => setAddOpen(true)}>
                        Add provider
                      </button>
                    )
                  }
                />
              </div>
            )}
          </div>

          <div className="infra-note">
            <strong>Connection methods.</strong> API key for most hosted providers; account login where
            OAuth is supported (Hugging Face); no credential for local runtimes such as Ollama or the mock
            provider.
          </div>
        </aside>

        <section className="col" style={{ gap: 16 }}>
          {selected ? (
            <>
              <div className="card">
                <div className="card-head">
                  <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                    <ProviderLogo kind={selected.kind} size={36} />
                    <div>
                      <h3>{selected.name}</h3>
                      <div className="tiny dim">
                        {selected.kind} · created {timeAgo(selected.createdAt)} · updated {timeAgo(selected.updatedAt)}
                      </div>
                    </div>
                  </div>
                  <div className="row" style={{ gap: 5 }}>
                    <Toggle on={selected.enabled} onChange={() => void toggleProvider(selected)} label="Enable provider" />
                    <button className="btn btn-sm" onClick={() => setModelOpen(true)}>
                      <Plus size={12} /> Add model manually
                    </button>
                  </div>
                </div>
                <div className="card-body">
                  <div className="infra-section-title">Connection</div>
                  <div className="infra-kv-grid">
                    <div>
                      <div className="stat-label">Endpoint</div>
                      <div className="small mono truncate">{selected.baseUrl ?? 'adapter default'}</div>
                    </div>
                    <div>
                      <div className="stat-label">Auth method</div>
                      <div className="small">
                        {selected.authMethod === 'oauth' ? (
                          <span className="row" style={{ gap: 5 }}>
                            <UserRound size={12} style={{ color: 'var(--ok)' }} /> account login · @{selected.accountLabel ?? 'account'}
                          </span>
                        ) : selected.authMethod === 'api_key' ? (
                          <span className="row" style={{ gap: 5 }}>
                            <KeyRound size={12} style={{ color: 'var(--ok)' }} /> API key
                          </span>
                        ) : (
                          'none'
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="stat-label">Credential</div>
                      <div className="small">
                        {selected.hasCredential ? (
                          <span className="row" style={{ gap: 5 }}>
                            <Lock size={12} style={{ color: 'var(--ok)' }} /> {selected.credentialHint ?? 'encrypted, stored'}
                          </span>
                        ) : selected.authMethod === 'oauth' ? (
                          'via linked account'
                        ) : (
                          <span style={{ color: 'var(--warn)' }}>not set — inference will fail</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="stat-label">Credential expires</div>
                      <div className="small">{selected.credentialExpiresAt ? timeAgo(selected.credentialExpiresAt) : '—'}</div>
                    </div>
                  </div>

                  {selectedTest && (
                    <div
                      className="card card-pad mt-12"
                      style={{
                        background: 'var(--bg-soft)',
                        borderColor: selectedTest.ok ? 'rgba(74,222,128,0.35)' : 'rgba(255,125,143,0.35)',
                      }}
                    >
                      <div className="row-between">
                        <span className="small" style={{ fontWeight: 650 }}>
                          {selectedTest.ok ? '✓ Connection test passed' : '✕ Connection test failed'}
                        </span>
                        {selectedTest.latencyMs !== undefined && (
                          <span className="tiny dim mono">{selectedTest.latencyMs} ms</span>
                        )}
                      </div>
                      <div className="tiny muted mt-8">{selectedTest.detail}</div>
                    </div>
                  )}

                  {selected.kind === 'external' && (
                    <div className="card card-pad mt-12" style={{ background: 'var(--bg-soft)' }}>
                      <div className="tiny dim">
                        External adapter host. The gateway receives a normalized envelope and returns content,
                        usage and finish reason. Remote kind: {String(selected.config.remoteKind ?? 'openai')}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <h3>Models</h3>
                  <div className="row" style={{ gap: 5 }}>
                    <Badge>{selectedModels.length}</Badge>
                    <button className="btn btn-sm btn-ghost" onClick={() => void openDiscover(selected)}>
                      <RefreshCw size={12} /> Discover
                    </button>
                  </div>
                </div>
                <div className="table-wrap">
                  {selectedModels.length ? (
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Model</th>
                          <th>Context</th>
                          <th>Max out</th>
                          <th>In / out price</th>
                          <th>Capabilities</th>
                          <th>Enabled</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {selectedModels.map((model) => (
                          <tr key={model.id}>
                            <td>
                              <div className="row" style={{ gap: 8 }}>
                                <ProviderLogo
                                  kind={selected?.kind}
                                  modelId={model.modelId}
                                  displayName={model.displayName}
                                  size={22}
                                />
                                <div>
                                  <div className="small" style={{ fontWeight: 620 }}>
                                    {model.displayName}
                                  </div>
                                  <div className="tiny dim mono">{model.modelId}</div>
                                </div>
                              </div>
                            </td>
                            <td className="num">{formatNumber(model.contextWindow)}</td>
                            <td className="num">{formatNumber(model.maxOutputTokens)}</td>
                            <td className="num">
                              {formatCost(model.inputPricePerMTok)} / {formatCost(model.outputPricePerMTok)}
                            </td>
                            <td>
                              <div className="chip-list">
                                {model.capabilities.map((capability) => (
                                  <Badge key={capability} tone="blue">
                                    {capability}
                                  </Badge>
                                ))}
                              </div>
                            </td>
                            <td>
                              <Toggle on={model.enabled} onChange={() => void toggleModel(model)} label="Enable model" />
                            </td>
                            <td>
                              <button className="icon-btn" onClick={() => void removeModel(model)} title="Remove model">
                                <Trash2 />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <EmptyState
                      icon={<Wifi />}
                      title="No models registered"
                      description="Discover models from the provider or add one manually with its context window and pricing."
                      action={
                        <button className="btn btn-sm btn-primary" onClick={() => void openDiscover(selected)}>
                          Discover models
                        </button>
                      }
                    />
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="card">
              <EmptyState icon={<Server />} title="Select a provider" description="Provider details and models appear here." />
            </div>
          )}
        </section>
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Register a provider"
        wide
        footer={
          <>
            <button className="btn" onClick={() => setAddOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => void createProvider()} disabled={!form.name.trim() || saving}>
              {saving ? <span className="spinner" /> : 'Register provider'}
            </button>
          </>
        }
      >
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 16 }}>
          {KINDS.map((kind) => (
            <button
              key={kind.kind}
              type="button"
              className="card card-pad"
              onClick={() => chooseKind(kind.kind)}
              style={{
                cursor: 'pointer',
                textAlign: 'left',
                color: 'inherit',
                borderColor: form.kind === kind.kind ? 'rgba(94,234,212,0.5)' : undefined,
                background: form.kind === kind.kind ? 'rgba(94,234,212,0.06)' : 'var(--bg-soft)',
              }}
            >
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <ProviderLogo kind={kind.kind} size={22} />
                <span className="small" style={{ fontWeight: 650 }}>
                  {kind.label}
                </span>
              </div>
              <div className="tiny dim mt-8">{kind.description}</div>
            </button>
          ))}
        </div>
        <div className="form-grid">
          <Field label="Display name" full>
            <input
              className="input"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              placeholder="Production OpenAI"
              maxLength={80}
            />
          </Field>
          <Field label="Base URL" hint="override only if needed" full>
            <input
              className="input mono"
              value={form.baseUrl}
              onChange={(event) => setForm((current) => ({ ...current, baseUrl: event.target.value }))}
              placeholder={KINDS.find((kind) => kind.kind === form.kind)?.baseUrl}
            />
          </Field>
          {KINDS.find((kind) => kind.kind === form.kind)?.needsKey && (
            <Field label="API key" hint="encrypted before storage" full>
              <input
                className="input"
                type="password"
                value={form.apiKey}
                onChange={(event) => setForm((current) => ({ ...current, apiKey: event.target.value }))}
                placeholder="sk-…"
                autoComplete="off"
              />
            </Field>
          )}
          {form.kind === 'openai' && (
            <Field label="Organization" hint="optional" full>
              <input
                className="input"
                value={form.organization}
                onChange={(event) => setForm((current) => ({ ...current, organization: event.target.value }))}
                placeholder="org-…"
              />
            </Field>
          )}
          {form.kind === 'external' && (
            <>
              <Field label="Remote provider kind">
                <select
                  className="select"
                  value={form.remoteKind}
                  onChange={(event) => setForm((current) => ({ ...current, remoteKind: event.target.value }))}
                >
                  <option value="openai">OpenAI-compatible</option>
                  <option value="ollama">Ollama</option>
                </select>
              </Field>
              <Field label="Remote base URL">
                <input
                  className="input mono"
                  value={form.remoteBaseUrl}
                  onChange={(event) => setForm((current) => ({ ...current, remoteBaseUrl: event.target.value }))}
                  placeholder="http://127.0.0.1:11434"
                />
              </Field>
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={discoverOpen}
        onClose={() => setDiscoverOpen(false)}
        title={`Discover models${selected ? ` · ${selected.name}` : ''}`}
        wide
        footer={
          <button className="btn" onClick={() => setDiscoverOpen(false)}>
            Close
          </button>
        }
      >
        {discovering ? (
          <Spinner label="Asking the provider for its model catalog" />
        ) : discoveries.length ? (
          <div className="col" style={{ gap: 6 }}>
            {discoveries.map((model) => (
              <div className="row-between card card-pad" key={model.modelId} style={{ background: 'var(--bg-soft)' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="small" style={{ fontWeight: 620 }}>
                    {model.displayName}
                  </div>
                  <div className="tiny dim mono truncate">{model.modelId}</div>
                  <div className="chip-list mt-8">
                    {(model.capabilities ?? ['streaming']).map((capability) => (
                      <Badge key={capability} tone="blue">
                        {capability}
                      </Badge>
                    ))}
                    {model.contextWindow ? <Badge>{formatNumber(model.contextWindow)} ctx</Badge> : null}
                  </div>
                </div>
                {model.alreadyRegistered ? (
                  <Badge tone="ok">registered</Badge>
                ) : (
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => void addDiscovered(model)}
                    disabled={addingDiscovered}
                  >
                    <Plus size={12} /> Add
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<DownloadCloud />}
            title="No models discovered"
            description="This provider did not return a model list. Add a model manually instead."
          />
        )}
      </Modal>

      <Modal
        open={modelOpen}
        onClose={() => setModelOpen(false)}
        title={`Add model${selected ? ` · ${selected.name}` : ''}`}
        footer={
          <>
            <button className="btn" onClick={() => setModelOpen(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => void addModel()}
              disabled={!modelForm.modelId.trim() || addingModel}
            >
              {addingModel ? <span className="spinner" /> : 'Add model'}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Model ID" hint="provider's identifier">
            <input
              className="input mono"
              value={modelForm.modelId}
              onChange={(event) => setModelForm((current) => ({ ...current, modelId: event.target.value }))}
              placeholder="gpt-4o-mini"
            />
          </Field>
          <Field label="Display name">
            <input
              className="input"
              value={modelForm.displayName}
              onChange={(event) => setModelForm((current) => ({ ...current, displayName: event.target.value }))}
              placeholder="GPT-4o mini"
            />
          </Field>
          <Field label="Context window">
            <input
              className="input"
              type="number"
              min={0}
              value={modelForm.contextWindow}
              onChange={(event) => setModelForm((current) => ({ ...current, contextWindow: event.target.value }))}
              placeholder="128000"
            />
          </Field>
          <Field label="Max output tokens">
            <input
              className="input"
              type="number"
              min={0}
              value={modelForm.maxOutputTokens}
              onChange={(event) => setModelForm((current) => ({ ...current, maxOutputTokens: event.target.value }))}
              placeholder="8192"
            />
          </Field>
          <Field label="Input $ / MTok">
            <input
              className="input"
              type="number"
              min={0}
              step="0.01"
              value={modelForm.inputPricePerMTok}
              onChange={(event) => setModelForm((current) => ({ ...current, inputPricePerMTok: event.target.value }))}
              placeholder="0.15"
            />
          </Field>
          <Field label="Output $ / MTok">
            <input
              className="input"
              type="number"
              min={0}
              step="0.01"
              value={modelForm.outputPricePerMTok}
              onChange={(event) => setModelForm((current) => ({ ...current, outputPricePerMTok: event.target.value }))}
              placeholder="0.60"
            />
          </Field>
          <Field label="Capabilities" full>
            <div className="chip-list">
              {CAPABILITIES.map((capability) => {
                const active = modelForm.capabilities.includes(capability);
                return (
                  <button
                    key={capability}
                    type="button"
                    className={`badge ${active ? 'badge-blue' : ''}`}
                    style={{ cursor: 'pointer', height: 25 }}
                    onClick={() =>
                      setModelForm((current) => ({
                        ...current,
                        capabilities: active
                          ? current.capabilities.filter((value) => value !== capability)
                          : [...current.capabilities, capability],
                      }))
                    }
                  >
                    {capability}
                  </button>
                );
              })}
            </div>
          </Field>
        </div>
      </Modal>
    </>
  );
}
