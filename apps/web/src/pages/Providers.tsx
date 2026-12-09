import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
  UsageSummary,
} from '@hacinghub/shared';
import { api } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { Badge, EmptyState, ErrorBanner, Field, Modal, PageHead, Spinner, Toggle } from '../components/ui';
import { ProviderLogo } from '../components/ProviderLogo';
import { formatCost, formatNumber, timeAgo } from '../lib/format';

const KINDS: Array<{
  kind: ProviderKind;
  label: string;
  description: string;
  baseUrl: string;
  needsKey: boolean;
  /** Short plain-language label for what this provider needs to work. */
  needs: string;
  /** Plain-language setup guidance shown on the card and in the add flow. */
  setupHint: string;
}> = [
  {
    kind: 'openai',
    label: 'OpenAI',
    description: 'GPT models through the Chat Completions API',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your OpenAI account. On OpenAI’s website, open your account’s API keys page, create a new key, and paste it here.',
  },
  {
    kind: 'anthropic',
    label: 'Anthropic',
    description: 'Claude models through the Messages API',
    baseUrl: 'https://api.anthropic.com',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Anthropic account. In the Anthropic console, open the API keys section of your account settings, create a key, and paste it here.',
  },
  {
    kind: 'gemini',
    label: 'Google Gemini',
    description: 'Gemini models through generateContent',
    baseUrl: 'https://generativelanguage.googleapis.com',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from Google AI Studio. In Google AI Studio, create an API key for your Google account and paste it here.',
  },
  {
    kind: 'xai',
    label: 'xAI',
    description: 'Grok models through the OpenAI-compatible API',
    baseUrl: 'https://api.x.ai/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your xAI account. Create one in the API keys section of your xAI account and paste it here.',
  },
  {
    kind: 'mistral',
    label: 'Mistral AI',
    description: 'Mistral, Mixtral and Codestral models',
    baseUrl: 'https://api.mistral.ai/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Mistral AI account. Create one in the API keys section of La Plateforme, the Mistral console, and paste it here.',
  },
  {
    kind: 'deepseek',
    label: 'DeepSeek',
    description: 'DeepSeek chat and reasoning models',
    baseUrl: 'https://api.deepseek.com/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your DeepSeek account. Create one in the API keys section of the DeepSeek platform and paste it here.',
  },
  {
    kind: 'groq',
    label: 'Groq',
    description: 'Low-latency inference on Groq hardware',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Groq account. Create one in the API keys section of the Groq console and paste it here.',
  },
  {
    kind: 'qwen',
    label: 'Qwen',
    description: 'Alibaba DashScope OpenAI-compatible endpoint',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from Alibaba Cloud’s DashScope. Create one in the DashScope console of your Alibaba Cloud account and paste it here.',
  },
  {
    kind: 'moonshot',
    label: 'Moonshot / Kimi',
    description: 'Kimi models from Moonshot AI',
    baseUrl: 'https://api.moonshot.ai/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Moonshot AI account. Create one in the API keys section of the Moonshot platform and paste it here.',
  },
  {
    kind: 'cohere',
    label: 'Cohere',
    description: 'Command models through the compatibility API',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Cohere account. Create one in the API keys section of the Cohere dashboard and paste it here.',
  },
  {
    kind: 'perplexity',
    label: 'Perplexity',
    description: 'Sonar models with live web search grounding',
    baseUrl: 'https://api.perplexity.ai',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Perplexity account. Create one in the API keys section of your Perplexity account settings and paste it here.',
  },
  {
    kind: 'together',
    label: 'Together AI',
    description: 'Hosted open models on Together inference',
    baseUrl: 'https://api.together.xyz/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Together AI account. Create one in the API keys section of your Together account and paste it here.',
  },
  {
    kind: 'fireworks',
    label: 'Fireworks AI',
    description: 'Fast hosted inference for open models',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Fireworks AI account. Create one in the API keys section of your Fireworks account and paste it here.',
  },
  {
    kind: 'cerebras',
    label: 'Cerebras',
    description: 'Wafer-scale inference through an OpenAI-compatible API',
    baseUrl: 'https://api.cerebras.ai/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your Cerebras account. Create one in the API keys section of the Cerebras console and paste it here.',
  },
  {
    kind: 'openrouter',
    label: 'OpenRouter',
    description: 'One endpoint across many upstream model providers',
    baseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    needs: 'API key',
    setupHint:
      'You need an API key from your OpenRouter account. Create one in the keys section of your OpenRouter account settings and paste it here.',
  },
  {
    kind: 'huggingface',
    label: 'Hugging Face',
    description: 'Inference Providers router with a token or account connection',
    baseUrl: 'https://router.huggingface.co/v1',
    needsKey: true,
    needs: 'Hugging Face account or token',
    setupHint:
      'Sign in with your Hugging Face account using the button above, or paste a Hugging Face access token. You can create a token in your Hugging Face account settings, under Access Tokens.',
  },
  {
    kind: 'ollama',
    label: 'HacingHub Free · Ollama',
    description: 'Free small Qwen and DeepSeek models through local Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    needsKey: false,
    needs: 'Local Ollama server',
    setupHint:
      'HacingHub Free uses small local models through Ollama — no account, key or payment. Install Ollama, start it, pull a small model such as qwen2.5:1.5b or deepseek-r1:1.5b, then test the connection. Large models are not included by default. Ollama must run on the same computer as the HacingHub server; on the hosted site that is the server’s computer, not yours, so use HacingHub locally or the desktop build to reach your own Ollama.',
  },
  {
    kind: 'compatible',
    label: 'OpenAI-compatible',
    description: 'vLLM, LM Studio, LiteLLM, gateways and custom servers',
    baseUrl: '',
    needsKey: false,
    needs: 'Server address',
    setupHint:
      'Point this at any server that speaks the OpenAI API — for example vLLM, LM Studio or LiteLLM. Enter its address below and test the connection. A key is only needed if that server asks for one.',
  },
  {
    kind: 'mock',
    label: 'Mock provider',
    description: 'Deterministic local responses for development and tests',
    baseUrl: 'mock://local',
    needsKey: false,
    needs: 'Nothing — ready to use',
    setupHint:
      'No setup needed. The mock provider answers locally so you can explore HacingHub without any account. Its answers are canned, not real model output.',
  },
  {
    kind: 'external',
    label: 'External adapter',
    description: 'Delegate wire formats to the PHP gateway or another host',
    baseUrl: 'http://127.0.0.1:12200',
    needsKey: false,
    needs: 'Running gateway',
    setupHint:
      'This delegates to the PHP provider gateway (or another host). Make sure that gateway is running and reachable from the HacingHub server, then test the connection.',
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

/**
 * The filter uses the SAME four statuses as the list grouping below, so
 * a chip and its group always mean the same thing. The old
 * Enabled/Disabled/No-credential taxonomy is gone.
 */
type StatusFilter = 'all' | ProviderStatus;

/**
 * At-a-glance provider status, derived only from the provider record and
 * the latest connection test — never from assumed capability. A provider
 * is only "connected" after a test actually passed; a configured provider
 * that was never tested is "untested", and a disabled or failed provider
 * is "unavailable", never shown as operational.
 */
type ProviderStatus = 'connected' | 'needs-setup' | 'untested' | 'unavailable';

const STATUS_META: Record<
  ProviderStatus,
  { label: string; group: string; tone: 'ok' | 'warn' | 'blue' | 'danger' }
> = {
  connected: { label: 'Connected', group: 'Connected', tone: 'ok' },
  'needs-setup': { label: 'Needs setup', group: 'Needs setup', tone: 'warn' },
  untested: { label: 'Not tested yet', group: 'Not tested yet', tone: 'blue' },
  unavailable: { label: 'Unavailable', group: 'Unavailable', tone: 'danger' },
};

/** Group order in the list: working first, then what needs action, then the rest. */
const STATUS_ORDER: ProviderStatus[] = ['connected', 'needs-setup', 'untested', 'unavailable'];

type TestResult = { ok: boolean; detail: string; latencyMs?: number };

function providerStatus(provider: ProviderView, test: TestResult | undefined): ProviderStatus {
  if (!provider.enabled) return 'unavailable';
  if (test && !test.ok) return 'unavailable';
  const definition = KINDS.find((entry) => entry.kind === provider.kind);
  const hasAccess = provider.hasCredential || provider.authMethod === 'oauth';
  if (definition?.needsKey && !hasAccess) return 'needs-setup';
  if (!test) return 'untested';
  return 'connected';
}

/** Plain-language reason for the status, grounded in the provider record and test result. */
function statusReason(provider: ProviderView, status: ProviderStatus, test: TestResult | undefined): string {
  if (!provider.enabled) return 'Disabled — turn it on to use it again.';
  if (test && !test.ok) return 'The last connection test failed — see the detail below.';
  if (status === 'needs-setup') {
    const definition = KINDS.find((entry) => entry.kind === provider.kind);
    return `Needs ${definition?.needs.toLowerCase() ?? 'setup'} before it can be used.`;
  }
  if (status === 'untested') return 'Configured, but not checked yet — run a connection test to confirm it works.';
  return 'Connection test passed — ready to use.';
}

export function Providers() {
  const { providers, models, refreshModels, refreshStats } = usePlatform();
  const { serverConnected } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { push } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  /** Guided setup flow: 1 pick a provider, 2 add the credential, 3 test it. */
  const [addStep, setAddStep] = useState<1 | 2 | 3>(1);
  const [kindQuery, setKindQuery] = useState('');
  /** Provider created by the current add flow, once step 2 has registered it. */
  const [createdProvider, setCreatedProvider] = useState<ProviderView | null>(null);
  /** Measured platform usage (last 30 days) — null while no server is connected. */
  const [usageSummary, setUsageSummary] = useState<UsageSummary | null>(null);
  /** "How connections work" explainer: null = follow the list (open when empty). */
  const [howtoOpen, setHowtoOpen] = useState<boolean | null>(null);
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
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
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

  /**
   * One compact summary line only — the group headers below already carry
   * the per-status counts, so the three stat cards were redundant. The line
   * keeps the totals and the "needs attention" count visible at a glance,
   * including while a filter hides some groups.
   */
  const summary = useMemo(() => {
    const needsAttention = providers.filter(
      (provider) => providerStatus(provider, testResults[provider.id]) !== 'connected',
    ).length;
    return {
      total: providers.length,
      models: providers.reduce((total, provider) => total + provider.modelCount, 0),
      needsAttention,
    };
  }, [providers, testResults]);

  /** Search-only filtering; the status chips count against this set. */
  const queryFiltered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return providers;
    return providers.filter((provider) => {
      const label = KINDS.find((kind) => kind.kind === provider.kind)?.label ?? provider.kind;
      return `${provider.name} ${label} ${provider.kind}`.toLowerCase().includes(needle);
    });
  }, [providers, query]);

  const statusCounts = useMemo(() => {
    const counts: Record<ProviderStatus, number> = {
      connected: 0,
      'needs-setup': 0,
      untested: 0,
      unavailable: 0,
    };
    for (const provider of queryFiltered) {
      counts[providerStatus(provider, testResults[provider.id])] += 1;
    }
    return counts;
  }, [queryFiltered, testResults]);

  const filteredProviders = useMemo(() => {
    if (statusFilter === 'all') return queryFiltered;
    return queryFiltered.filter(
      (provider) => providerStatus(provider, testResults[provider.id]) === statusFilter,
    );
  }, [queryFiltered, statusFilter, testResults]);

  /** Filtered providers grouped by at-a-glance status, in STATUS_ORDER. */
  const groupedProviders = useMemo(() => {
    const groups = STATUS_ORDER.map((status) => ({ status, items: [] as ProviderView[] }));
    for (const provider of filteredProviders) {
      const status = providerStatus(provider, testResults[provider.id]);
      groups.find((group) => group.status === status)?.items.push(provider);
    }
    return groups.filter((group) => group.items.length > 0);
  }, [filteredProviders, testResults]);

  const selectedTest = selected ? testResults[selected.id] : undefined;
  const formKind = KINDS.find((kind) => kind.kind === form.kind);

  /** Step 1 of the add flow: the kind grid, searchable. */
  const filteredKinds = useMemo(() => {
    const needle = kindQuery.trim().toLowerCase();
    if (!needle) return KINDS;
    return KINDS.filter((kind) =>
      `${kind.label} ${kind.description} ${kind.kind}`.toLowerCase().includes(needle),
    );
  }, [kindQuery]);

  useEffect(() => {
    if (!selectedId && providers[0]) setSelectedId(providers[0].id);
  }, [providers, selectedId]);

  useEffect(() => {
    if (!serverConnected) {
      setCapabilities(null);
      return;
    }
    void api<ProviderCapabilitiesView>('/providers/oauth/capabilities')
      .then(setCapabilities)
      .catch(() => setCapabilities(null));
  }, [serverConnected]);

  /**
   * Measured usage for the Usage section. The summary contract already
   * breaks usage down per model with its provider name
   * (`byModel[].provider`), so per-provider totals are a real aggregation
   * of measured records — nothing is estimated or invented here. Matched
   * by provider name, over the last 30 days. No server → null, and the
   * section says so instead of showing zeros.
   */
  useEffect(() => {
    if (!serverConnected) {
      setUsageSummary(null);
      return;
    }
    const to = new Date().toISOString();
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString();
    void api<UsageSummary>(`/usage/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then(setUsageSummary)
      .catch(() => setUsageSummary(null));
  }, [serverConnected]);

  /** Measured usage rows for the selected provider, from the summary above. */
  const selectedUsage = useMemo(() => {
    if (!selected || !usageSummary) return null;
    const rows = usageSummary.byModel.filter((row) => row.provider === selected.name);
    if (!rows.length) return { requests: 0, tokens: 0, costUsd: 0, models: [] as string[] };
    return {
      requests: rows.reduce((total, row) => total + row.requests, 0),
      tokens: rows.reduce((total, row) => total + row.tokens, 0),
      costUsd: rows.reduce((total, row) => total + row.costUsd, 0),
      models: rows.map((row) => row.model),
    };
  }, [selected, usageSummary]);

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

  /** Open the add flow from scratch: step 1, provider picker. */
  const openAdd = () => {
    setForm({
      name: '',
      kind: 'openai',
      baseUrl: KINDS[0]?.baseUrl ?? '',
      apiKey: '',
      organization: '',
      remoteKind: 'openai',
      remoteBaseUrl: '',
    });
    setKindQuery('');
    setCreatedProvider(null);
    setAddStep(1);
    setAddOpen(true);
  };

  /** Close the add flow and reset its wizard state. */
  const closeAdd = () => {
    setAddOpen(false);
    setAddStep(1);
    setKindQuery('');
    setCreatedProvider(null);
    setForm((current) => ({ ...current, name: '', apiKey: '', organization: '', remoteBaseUrl: '' }));
  };

  /**
   * Register the provider, then move to step 3 (test) instead of closing:
   * the user sees the test result in the flow before finishing. The test
   * runs automatically; the user can re-run it or just finish.
   */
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
      setCreatedProvider(created);
      setAddStep(3);
      push('success', 'Provider registered', created.name);
      void testProvider(created);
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

  /**
   * Open the add flow pre-filled for one kind (e.g. "Add API key" on a
   * card). The kind is already known, so the flow starts at step 2
   * (credential) instead of making the user pick the provider again.
   * A key still can't be added to an existing entry — this registers a
   * second entry and the user deletes the old one afterwards; step 2
   * says so when a provider of this kind already exists.
   */
  const openAddFor = (kind: ProviderKind) => {
    const definition = KINDS.find((entry) => entry.kind === kind);
    setForm((current) => ({
      ...current,
      kind,
      baseUrl: definition?.baseUrl ?? '',
      name: definition?.label ?? '',
      apiKey: '',
      organization: '',
      remoteBaseUrl: '',
    }));
    setKindQuery('');
    setCreatedProvider(null);
    setAddStep(2);
    setAddOpen(true);
  };

  /**
   * The one clear setup action for a provider card: what the user should do
   * next, given its real status. Everything else (discover, enable, delete)
   * stays in the secondary row.
   */
  const primaryAction = (provider: ProviderView) => {
    const status = providerStatus(provider, testResults[provider.id]);
    if (!provider.enabled) {
      return (
        <button
          className="btn btn-sm infra-card-cta"
          onClick={() => void toggleProvider(provider)}
          disabled={!serverConnected}
          title={serverConnected ? undefined : 'Connect a server first'}
        >
          <ShieldCheck size={12} /> Enable provider
        </button>
      );
    }
    if (status === 'needs-setup') {
      if (provider.kind === 'huggingface' && capabilities?.huggingfaceOAuth.enabled) {
        return (
          <button
            className="btn btn-sm btn-primary infra-card-cta"
            onClick={() => void connectHuggingFace()}
            disabled={!serverConnected || connecting}
            title={serverConnected ? undefined : 'Connect a server first'}
          >
            {connecting ? <span className="spinner" /> : <Link2 size={12} />} Connect with Hugging Face
          </button>
        );
      }
      return (
        <button
          className="btn btn-sm btn-primary infra-card-cta"
          onClick={() => openAddFor(provider.kind)}
          disabled={!serverConnected}
          title={serverConnected ? undefined : 'Connect a server first'}
        >
          <KeyRound size={12} /> Add API key
        </button>
      );
    }
    return (
      <button
        className="btn btn-sm infra-card-cta"
        onClick={() => void testProvider(provider)}
        disabled={!serverConnected || testing === provider.id}
        title={serverConnected ? undefined : 'Connect a server first'}
      >
        {testing === provider.id ? <span className="spinner" /> : <Activity size={12} />}
        {status === 'unavailable' ? 'Test again' : 'Test connection'}
      </button>
    );
  };

  return (
    <>
      <PageHead
        eyebrow="Build · Providers & models"
        title="Provider and model registry"
        description="Providers supply models and inference. Register a provider, verify connectivity, discover models and control exactly which models are available to chats, comparisons and agents."
        actions={
          <>
            {capabilities?.huggingfaceOAuth.enabled && (
              <button
                className="btn"
                onClick={() => void connectHuggingFace()}
                disabled={connecting || !serverConnected}
                title={serverConnected ? undefined : 'Connect a server first'}
              >
                {connecting ? <span className="spinner" /> : <Link2 size={13} />} Log in with Hugging Face
              </button>
            )}
            <button
              className="btn btn-primary"
              onClick={() => openAdd()}
              disabled={!serverConnected}
              title={serverConnected ? undefined : 'Connect a server first'}
            >
              <Plus /> Add provider
            </button>
          </>
        }
      />

      {!serverConnected && (
        <div className="infra-note infra-server-banner" style={{ marginBottom: 16 }} role="alert">
          <strong>No HacingHub server connected.</strong> Providers live on the server, so nothing here can be
          tested, discovered or registered until one is connected — and no provider below can be used yet.
          Connect a server from the home page, then come back here.
        </div>
      )}

      {/*
        One collapsible explainer replaces the old three competing blocks
        (the 4-step legend, the "signing in does not authorize inference"
        note and the "Connection methods" note at the bottom). Open while
        the list is empty so a first-time user sees it; collapsed once
        providers exist, and the user's own open/close choice sticks.
      */}
      <details
        className="card infra-details infra-howto"
        open={howtoOpen ?? providers.length === 0}
        onToggle={(event) => setHowtoOpen(event.currentTarget.open)}
      >
        <summary className="infra-details-summary">
          <span className="infra-details-chevron" aria-hidden="true">
            ▸
          </span>
          How connections work
        </summary>
        <div style={{ padding: 14 }}>
          <div className="infra-legend" style={{ marginBottom: 0 }}>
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
          <div className="infra-note" style={{ marginTop: 12 }}>
            Signing in to a provider&apos;s website does <strong>not</strong> authorize inference here. A model
            only becomes usable when its provider has a credential or a linked account connection registered
            above — and the model itself is enabled. Connection methods: API key for most hosted providers;
            account login where OAuth is supported (Hugging Face); no credential for local runtimes such as
            Ollama or the mock provider.
          </div>
        </div>
      </details>

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void refreshModels()} />
        </div>
      )}

      <div className="infra-split">
        <aside className="col" style={{ gap: 10 }}>
          <div className="infra-summary-line" aria-label="Provider summary">
            <span>
              <strong>{summary.total}</strong> {summary.total === 1 ? 'provider' : 'providers'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong>{summary.models}</strong> {summary.models === 1 ? 'model' : 'models'}
            </span>
            {summary.needsAttention > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="infra-summary-attention">
                  <strong>{summary.needsAttention}</strong>{' '}
                  {summary.needsAttention === 1 ? 'needs attention' : 'need attention'}
                </span>
              </>
            )}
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
                ['all', 'All', queryFiltered.length],
                ['connected', 'Connected', statusCounts.connected],
                ['needs-setup', 'Needs setup', statusCounts['needs-setup']],
                ['untested', 'Not tested yet', statusCounts.untested],
                ['unavailable', 'Unavailable', statusCounts.unavailable],
              ] as Array<[StatusFilter, string, number]>
            ).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                className={`infra-chip ${statusFilter === value ? 'active' : ''}`}
                onClick={() => setStatusFilter(value)}
              >
                {label} · {count}
              </button>
            ))}
          </div>

          <div className="infra-list">
            {groupedProviders.length ? (
              groupedProviders.map((group) => (
                <div key={group.status} className="infra-group">
                  <div className="infra-group-head">
                    <span>{STATUS_META[group.status].group}</span>
                    <span className="infra-group-count">{group.items.length}</span>
                  </div>
                  {group.items.map((provider) => {
                    const test = testResults[provider.id];
                    const status = providerStatus(provider, test);
                    const definition = KINDS.find((kind) => kind.kind === provider.kind);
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
                              <div className="tiny dim">{definition?.label ?? provider.kind}</div>
                            </div>
                          </div>
                          <Badge tone={STATUS_META[status].tone} dot>
                            {STATUS_META[status].label}
                          </Badge>
                        </div>
                        <div className="tiny infra-needs-line">
                          <span className="infra-needs-label">Needs:</span>{' '}
                          {status === 'needs-setup'
                            ? definition?.needs ?? 'setup'
                            : status === 'unavailable' && !provider.enabled
                              ? 'to be enabled'
                              : status === 'unavailable'
                                ? 'a working connection'
                                : status === 'untested'
                                  ? 'a connection test'
                                  : definition?.needs ?? 'nothing'}
                          {' · '}
                          <span className="dim">{provider.modelCount} models</span>
                        </div>
                        <div className="tiny muted infra-status-reason">{statusReason(provider, status, test)}</div>
                        {/*
                          One short status line only — never the base URL as a
                          stand-in for a test result, and never the raw test
                          detail here. The full result lives in the detail
                          view; toasts are transient feedback only.
                        */}
                        {test && (
                          <div className="tiny muted mt-8 infra-test-line">
                            {test.ok
                              ? `Last test passed${test.latencyMs !== undefined ? ` · ${test.latencyMs} ms` : ''}`
                              : 'Last test failed — see details'}
                          </div>
                        )}
                        {provider.kind === 'mock' && (
                          <div className="tiny muted mt-8 infra-default-tag">
                            Demo — no key needed · canned responses, not a real model
                          </div>
                        )}
                        {provider.kind === 'ollama' && test && !test.ok && (
                          <div className="tiny muted mt-8 infra-default-tag">
                            Ollama isn&apos;t running on this computer — start Ollama or run{' '}
                            <code className="infra-pull-cmd">ollama pull &lt;model&gt;</code>
                          </div>
                        )}
                        <div className="infra-card-actions" onClick={(event) => event.stopPropagation()}>
                          {primaryAction(provider)}
                          <div className="row" style={{ gap: 4 }}>
                            <button
                              className="btn btn-sm"
                              onClick={() => void openDiscover(provider)}
                              disabled={!serverConnected}
                              title={serverConnected ? 'List the models this provider offers' : 'Connect a server first'}
                            >
                              <DownloadCloud size={12} /> Discover
                            </button>
                            <button
                              className="icon-btn"
                              title={provider.enabled ? 'Disable' : 'Enable'}
                              onClick={() => void toggleProvider(provider)}
                            >
                              <ShieldCheck />
                            </button>
                            <button className="icon-btn" title="Delete" onClick={() => void removeProvider(provider)}>
                              <Trash2 />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            ) : (
              <div className="card">
                <EmptyState
                  icon={<Cloud />}
                  title={providers.length ? 'No providers match' : 'No providers'}
                  description={
                    providers.length
                      ? 'Adjust the search or status filter.'
                      : serverConnected
                        ? 'Start with the mock provider to explore the platform, or connect a real API.'
                        : 'Connect a server first — providers are stored on the server.'
                  }
                  action={
                    providers.length || !serverConnected ? undefined : (
                      <button className="btn btn-primary btn-sm" onClick={() => openAdd()}>
                        Add provider
                      </button>
                    )
                  }
                />
              </div>
            )}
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
                  </div>
                </div>
                <div className="card-body">
                  <h4 className="infra-section-title">Connection</h4>
                  {(() => {
                    const status = providerStatus(selected, selectedTest);
                    const definition = KINDS.find((kind) => kind.kind === selected.kind);
                    return (
                      <>
                        <div className="infra-status-strip">
                          <Badge tone={STATUS_META[status].tone} dot>
                            {STATUS_META[status].label}
                          </Badge>
                          <span className="small">{statusReason(selected, status, selectedTest)}</span>
                          <span className="infra-status-action">{primaryAction(selected)}</span>
                        </div>
                        {status === 'needs-setup' && definition && (
                          <div className="infra-note infra-setup-hint">
                            <strong>What to do:</strong> {definition.setupHint}
                            {selected.authMethod !== 'oauth' &&
                              ' Keys can’t be added to an existing entry yet — register this provider again with the key, then delete the old one.'}
                          </div>
                        )}
                        {status === 'untested' && definition?.kind === 'ollama' && (
                          <div className="infra-note infra-setup-hint">
                            <strong>What to do:</strong> {definition.setupHint}
                          </div>
                        )}
                        {selected.kind === 'mock' && (
                          <div className="infra-note infra-default-note infra-demo-note">
                            <strong>Demo — no key needed · canned responses, not a real model.</strong>{' '}
                            This provider answers locally with deterministic canned text so you can
                            explore chats, comparisons and agents with zero setup. Its answers are
                            not real model output and its token counts are estimates.
                          </div>
                        )}
                        {selected.kind === 'ollama' && (
                          <div className="infra-note infra-default-note infra-ollama-note">
                            {selectedTest?.ok ? (
                              <>
                                <strong>Connected — Ollama answered on this server.</strong> The
                                models below are served by Ollama running on the same computer as
                                the HacingHub server. If a model is missing there, pull it first:
                              </>
                            ) : (
                              <>
                                <strong>
                                  Ollama isn&apos;t running on this computer — start Ollama or run{' '}
                                  <code className="infra-pull-cmd">ollama pull &lt;model&gt;</code>.
                                </strong>{' '}
                                This reaches Ollama on the computer running the HacingHub server,
                                not in your browser — on the hosted site that is not your computer.
                                To use your own Ollama, run HacingHub locally (or the desktop
                                build) on the same computer as Ollama, then pull the models:
                              </>
                            )}
                            <div className="infra-pull-list">
                              {selectedModels.length ? (
                                selectedModels.map((model) => (
                                  <code key={model.id} className="infra-pull-cmd">
                                    ollama pull {model.modelId}
                                  </code>
                                ))
                              ) : (
                                <code className="infra-pull-cmd">ollama pull llama3.2:3b</code>
                              )}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/*
                    The ONE canonical test-result presentation. The list card
                    shows only a short status line, and toasts are transient
                    feedback — this card is where a result lives: what
                    happened, plain-language detail, measured latency, and
                    what to do next when it failed.
                  */}
                  {selectedTest && (
                    <div
                      className="card card-pad mt-12"
                      style={{
                        background: 'var(--bg-soft)',
                        borderColor: selectedTest.ok ? 'var(--ok)' : 'var(--danger)',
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
                      <div className="tiny mt-8 infra-test-next">
                        {selectedTest.ok
                          ? 'Ready to use — enable its models below to use them in chats, comparisons and agents.'
                          : 'What to do next: check that the credential is correct and the provider’s service is reachable, then test again.'}
                      </div>
                    </div>
                  )}

                  <div className="infra-kv-grid" style={{ marginTop: 14 }}>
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
                </div>
              </div>

              <details className="card infra-details" open={selectedModels.length > 0}>
                <summary className="card-head infra-details-summary">
                  <span className="infra-details-chevron" aria-hidden="true">
                    ▸
                  </span>
                  <h3>Models</h3>
                  <Badge>{selectedModels.length}</Badge>
                  <span className="tiny dim">Registered models for this provider</span>
                </summary>
                <div className="card-body">
                  <div className="row" style={{ gap: 5, marginBottom: 10 }}>
                    <button
                      className="btn btn-sm"
                      onClick={() => void openDiscover(selected)}
                      disabled={!serverConnected}
                      title={serverConnected ? undefined : 'Connect a server first'}
                    >
                      <RefreshCw size={12} /> Discover models
                    </button>
                    <button className="btn btn-sm" onClick={() => setModelOpen(true)} disabled={!serverConnected}>
                      <Plus size={12} /> Add model manually
                    </button>
                  </div>
                  <div className="table-wrap">
                    {selectedModels.length ? (
                      <table className="table provider-models-table">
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
                            <td className="num" data-label="Context">{formatNumber(model.contextWindow)}</td>
                            <td className="num" data-label="Max out">{formatNumber(model.maxOutputTokens)}</td>
                            <td className="num" data-label="In / out price">
                              {formatCost(model.inputPricePerMTok)} / {formatCost(model.outputPricePerMTok)}
                            </td>
                            <td data-label="Capabilities">
                              <div className="chip-list">
                                {model.capabilities.map((capability) => (
                                  <Badge key={capability} tone="blue">
                                    {capability}
                                  </Badge>
                                ))}
                              </div>
                            </td>
                            <td data-label="Enabled">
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
                        <button
                          className="btn btn-sm btn-primary"
                          onClick={() => void openDiscover(selected)}
                          disabled={!serverConnected}
                        >
                          Discover models
                        </button>
                      }
                    />
                  )}
                </div>
                </div>
              </details>

              {/*
                Usage: only real data. Measured requests/tokens/cost come
                from the existing usage-summary contract (byModel rows,
                matched by provider name, last 30 days) — per-provider
                calls/tokens/cost are never invented, and when there is no
                measured usage the section says so instead of showing
                zeros as if they meant something. Models enabled is a
                plain count from the registry. Full measured platform
                usage lives on the Usage page.
              */}
              <div className="card">
                <div className="card-head">
                  <h3>Usage</h3>
                  <span className="tiny dim">last 30 days</span>
                </div>
                <div className="card-body">
                  <div className="small" style={{ marginBottom: 10 }}>
                    {selectedModels.filter((model) => model.enabled).length} of {selectedModels.length}{' '}
                    {selectedModels.length === 1 ? 'model' : 'models'} enabled for this provider
                  </div>
                  {!serverConnected ? (
                    <div className="tiny muted">
                      Usage is measured on the server — connect one to see measured usage for this provider here.
                    </div>
                  ) : !usageSummary ? (
                    <div className="tiny muted">Loading measured usage…</div>
                  ) : !selectedUsage || selectedUsage.requests === 0 ? (
                    <div className="tiny muted">
                      No measured usage for this provider in the last 30 days yet. Usage appears here once its
                      models answer requests.
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-3" style={{ gap: 8 }}>
                        <div className="stat">
                          <span className="stat-label">Requests</span>
                          <span className="stat-value" style={{ fontSize: 20 }}>
                            {formatNumber(selectedUsage.requests)}
                          </span>
                        </div>
                        <div className="stat">
                          <span className="stat-label">Tokens</span>
                          <span className="stat-value" style={{ fontSize: 20 }}>
                            {formatNumber(selectedUsage.tokens)}
                          </span>
                        </div>
                        <div className="stat">
                          <span className="stat-label">Cost</span>
                          <span className="stat-value" style={{ fontSize: 20 }}>
                            {formatCost(selectedUsage.costUsd)}
                          </span>
                        </div>
                      </div>
                      <div className="tiny dim mt-8">
                        Measured from usage records for this provider’s models
                        {selectedUsage.models.length > 0 ? ` (${selectedUsage.models.join(', ')})` : ''}, grouped
                        by provider name.
                      </div>
                    </>
                  )}
                  <div className="tiny mt-8">
                    <Link to="/usage">See full measured usage on the Usage page →</Link>
                  </div>
                </div>
              </div>

              <details className="card infra-details">
                <summary className="card-head infra-details-summary">
                  <span className="infra-details-chevron" aria-hidden="true">
                    ▸
                  </span>
                  <h3>Advanced</h3>
                  <span className="tiny dim">Provider record details</span>
                </summary>
                <div className="card-body">
                  <div className="infra-kv-grid">
                    <div>
                      <div className="stat-label">Provider ID</div>
                      <div className="small mono truncate">{selected.id}</div>
                    </div>
                    <div>
                      <div className="stat-label">Kind</div>
                      <div className="small mono">{selected.kind}</div>
                    </div>
                    <div>
                      <div className="stat-label">Created</div>
                      <div className="small">{timeAgo(selected.createdAt)}</div>
                    </div>
                    <div>
                      <div className="stat-label">Updated</div>
                      <div className="small">{timeAgo(selected.updatedAt)}</div>
                    </div>
                  </div>
                  {selected.kind === 'external' && (
                    <div className="card card-pad mt-12" style={{ background: 'var(--bg-soft)' }}>
                      <div className="tiny dim">
                        External adapter host. The gateway receives a normalized envelope and returns content,
                        usage and finish reason. Remote kind: {String(selected.config.remoteKind ?? 'openai')}
                      </div>
                    </div>
                  )}
                </div>
              </details>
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
        onClose={() => closeAdd()}
        title={
          addStep === 1
            ? 'Register a provider — choose a provider'
            : addStep === 2
              ? `Register a provider — ${formKind?.label ?? 'add your credential'}`
              : 'Register a provider — test the connection'
        }
        wide
        footer={
          addStep === 3 ? (
            <button className="btn btn-primary" onClick={() => closeAdd()}>
              Done
            </button>
          ) : (
            <>
              {addStep === 2 && (
                <button className="btn" onClick={() => setAddStep(1)}>
                  ← Back
                </button>
              )}
              <button className="btn" onClick={() => closeAdd()}>
                Cancel
              </button>
              {addStep === 1 ? (
                <button className="btn btn-primary" onClick={() => setAddStep(2)}>
                  Next →
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  onClick={() => void createProvider()}
                  disabled={!form.name.trim() || saving || !serverConnected}
                  title={serverConnected ? undefined : 'Connect a server first'}
                >
                  {saving ? <span className="spinner" /> : 'Register & test'}
                </button>
              )}
            </>
          )
        }
      >
        {/*
          Guided setup: one step at a time instead of the old flat form
          (20-kind grid + every field at once). Step 1 picks the provider,
          step 2 takes only the fields that kind needs, step 3 tests the
          connection and shows the result before finishing.
        */}
        <div className="infra-wizard" aria-label={`Step ${addStep} of 3`}>
          {(
            [
              [1, 'Choose provider'],
              [2, 'Add credential'],
              [3, 'Test connection'],
            ] as Array<[1 | 2 | 3, string]>
          ).map(([step, label]) => (
            <span
              key={step}
              className={`infra-wizard-step ${addStep === step ? 'current' : ''} ${addStep > step ? 'done' : ''}`}
            >
              <span className="infra-wizard-num">{addStep > step ? '✓' : step}</span>
              <span>
                Step {step} of 3 · {label}
              </span>
            </span>
          ))}
        </div>

        {addStep === 1 && (
          <>
            <div className="infra-filter">
              <div className="row grow" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                <Search size={14} className="dim" style={{ flex: 'none' }} />
                <input
                  className="input"
                  value={kindQuery}
                  onChange={(event) => setKindQuery(event.target.value)}
                  placeholder="Search providers…"
                  aria-label="Search provider kinds"
                />
              </div>
            </div>
            <div
              className="grid"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}
            >
              {filteredKinds.map((kind) => (
                <button
                  key={kind.kind}
                  type="button"
                  className="card card-pad"
                  onClick={() => chooseKind(kind.kind)}
                  style={{
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'inherit',
                    borderColor: form.kind === kind.kind ? 'var(--accent)' : undefined,
                    background: form.kind === kind.kind ? 'var(--accent-soft)' : 'var(--bg-soft)',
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
            {filteredKinds.length === 0 && (
              <div className="tiny dim" style={{ marginTop: 12 }}>
                No provider matches “{kindQuery}”.
              </div>
            )}
          </>
        )}

        {addStep === 2 && formKind && (
          <>
            <div className="infra-note infra-setup-hint" style={{ marginBottom: 16 }}>
              <strong>
                {formKind.label} needs {formKind.needs.toLowerCase()}.
              </strong>{' '}
              {formKind.setupHint}
            </div>
            {providers.some((provider) => provider.kind === form.kind) && (
              <div className="infra-note" style={{ marginBottom: 16 }}>
                A provider of this type already exists. Keys can’t be added to an existing entry yet —
                registering again creates a second entry; delete the old one afterwards if you no longer
                need it.
              </div>
            )}
            {!serverConnected && (
              <div className="infra-note infra-server-banner" style={{ marginBottom: 16 }}>
                <strong>No server connected.</strong> Registering a provider needs a HacingHub server —
                connect one from the home page first.
              </div>
            )}
            {form.kind === 'huggingface' && capabilities?.huggingfaceOAuth.enabled && (
              <div style={{ marginBottom: 16 }}>
                <button
                  className="btn"
                  onClick={() => void connectHuggingFace()}
                  disabled={connecting || !serverConnected}
                  title={serverConnected ? undefined : 'Connect a server first'}
                >
                  {connecting ? <span className="spinner" /> : <Link2 size={13} />} Log in with Hugging Face
                </button>
                <div className="tiny dim" style={{ marginTop: 6 }}>
                  Or paste an access token below instead.
                </div>
              </div>
            )}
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
              {form.kind === 'compatible' && (
                <Field label="Server address" hint="the address of your OpenAI-compatible server" full>
                  <input
                    className="input mono"
                    value={form.baseUrl}
                    onChange={(event) => setForm((current) => ({ ...current, baseUrl: event.target.value }))}
                    placeholder="http://127.0.0.1:11434/v1"
                  />
                </Field>
              )}
              {formKind.needsKey && (
                <Field label="API key" hint="encrypted before storage — never shown again" full>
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
            <details className="infra-details" style={{ marginTop: 12 }}>
              <summary className="infra-details-summary">
                <span className="infra-details-chevron" aria-hidden="true">
                  ▸
                </span>
                Advanced options
              </summary>
              <div className="form-grid" style={{ marginTop: 12 }}>
                {form.kind !== 'compatible' && (
                  <Field label="Base URL" hint="override only if needed" full>
                    <input
                      className="input mono"
                      value={form.baseUrl}
                      onChange={(event) => setForm((current) => ({ ...current, baseUrl: event.target.value }))}
                      placeholder={formKind?.baseUrl}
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
                {form.kind === 'compatible' && (
                  <div className="tiny dim">No advanced options for this provider type.</div>
                )}
              </div>
            </details>
          </>
        )}

        {addStep === 3 && createdProvider && (
          <>
            <div className="small" style={{ marginBottom: 12 }}>
              <strong>{createdProvider.name}</strong> is registered. Testing the connection now — the
              result below is the same one shown on the provider’s detail view.
            </div>
            {(() => {
              const createdTest = testResults[createdProvider.id];
              const isTesting = testing === createdProvider.id;
              if (isTesting && !createdTest) {
                return <Spinner label="Testing the connection…" />;
              }
              if (!createdTest) {
                return (
                  <div className="infra-note">
                    The test hasn’t run yet.
                    <button
                      className="btn btn-sm"
                      style={{ marginLeft: 8 }}
                      onClick={() => void testProvider(createdProvider)}
                      disabled={!serverConnected}
                    >
                      <Activity size={12} /> Test now
                    </button>
                  </div>
                );
              }
              return (
                <div
                  className="card card-pad"
                  style={{
                    background: 'var(--bg-soft)',
                    borderColor: createdTest.ok ? 'var(--ok)' : 'var(--danger)',
                  }}
                >
                  <div className="row-between">
                    <span className="small" style={{ fontWeight: 650 }}>
                      {createdTest.ok ? '✓ Connection test passed' : '✕ Connection test failed'}
                    </span>
                    {createdTest.latencyMs !== undefined && (
                      <span className="tiny dim mono">{createdTest.latencyMs} ms</span>
                    )}
                  </div>
                  <div className="tiny muted mt-8">{createdTest.detail}</div>
                  <div className="tiny mt-8 infra-test-next">
                    {createdTest.ok
                      ? 'Ready to use — press Done, then discover or add models for this provider.'
                      : 'What to do next: check that the credential is correct and the provider’s service is reachable, then test again.'}
                  </div>
                  {!createdTest.ok && (
                    <div style={{ marginTop: 10 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => void testProvider(createdProvider)}
                        disabled={!serverConnected || isTesting}
                      >
                        {isTesting ? <span className="spinner" /> : <Activity size={12} />} Test again
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}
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
        </div>
        <details className="infra-details" style={{ marginTop: 12 }}>
          <summary className="infra-details-summary">
            <span className="infra-details-chevron" aria-hidden="true">
              ▸
            </span>
            Advanced model settings
          </summary>
          <div className="tiny dim" style={{ marginTop: 8 }}>
            Optional details the provider reports for this model. Leave them blank if you don’t know them —
            they can be filled in later.
          </div>
          <div className="form-grid" style={{ marginTop: 12 }}>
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
        </details>
      </Modal>
    </>
  );
}
