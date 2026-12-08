import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Blocks,
  Boxes,
  Columns3,
  Cpu,
  Gauge,
  LogOut,
  MessagesSquare,
  Plug,
  Send,
  ShieldAlert,
  Sparkles,
  TerminalSquare,
  Users,
  Workflow,
  Wrench,
  Zap,
} from 'lucide-react';
import type { ComparisonView, ConversationView, OrchestrationRunView } from '@hacinghub/shared';
import { api } from '../api';
import { useAuth, usePlatform } from '../store';
import { getStoredLanguage, type LanguageChoice } from '../lib/theme';
import { Badge, ErrorBanner, Stat, StatusBadge, UserAvatar } from '../components/ui';
import { ProviderLogo } from '../components/ProviderLogo';
import { ServerConnect } from '../components/ServerConnect';
import { formatCost, formatNumber, timeAgo } from '../lib/format';

const EXPERIENCES = [
  {
    to: '/chat',
    icon: MessagesSquare,
    title: 'Multi-chat',
    description: 'Independent threads, per-conversation models, streaming and measured usage.',
    tone: 'mint',
    action: 'Open chats',
  },
  {
    to: '/compare',
    icon: Columns3,
    title: 'Arena',
    description: 'Run one prompt across models and compare latency, tokens, cost and deterministic metrics.',
    tone: 'blue',
    action: 'Compare models',
  },
  {
    to: '/orchestrate',
    icon: Workflow,
    title: 'Orchestration',
    description: 'Sequential, parallel, coordinator, collaborative and review strategies with live state.',
    tone: 'violet',
    action: 'Launch run',
  },
  {
    to: '/systems',
    icon: Boxes,
    title: 'Customized',
    description: 'Design arbitrary agent graphs with identities, edges, tools, review and failure policies.',
    tone: 'amber',
    action: 'Build a system',
  },
];

const HERO_CHIPS = [
  { to: '/chat', icon: MessagesSquare, label: 'Multi-chat' },
  { to: '/compare', icon: Columns3, label: 'Arena' },
  { to: '/orchestrate', icon: Workflow, label: 'Orchestration' },
  { to: '/systems', icon: Boxes, label: 'Customized' },
  { to: '/providers', icon: Plug, label: 'Providers' },
  { to: '/tools', icon: Wrench, label: 'Agent Tools' },
];

const CONNECTIONS = [
  {
    to: '/providers',
    icon: Plug,
    title: 'Providers',
    description: 'API keys, Hugging Face account, local Ollama and compatible endpoints.',
  },
  {
    to: '/integrations',
    icon: Blocks,
    title: 'Integrations',
    description: 'HTTP services, MCP servers, external agents and installed CLI tools.',
  },
  {
    to: '/terminal',
    icon: TerminalSquare,
    title: 'Terminal',
    description: 'Real command execution with workspace boundaries, limits and audit history.',
  },
];

/**
 * First-run guidance, in the language the user picked in Settings
 * (Settings → Language). Only this banner is translated: the rest of the
 * interface is in English today, and the setting says so honestly.
 */
const ONBOARDING_COPY: Record<
  LanguageChoice,
  { title: string; noProvider: string; noModel: string; ctaProvider: string; ctaModel: string }
> = {
  en: {
    title: 'Welcome to HacingHub',
    noProvider: 'Connect a provider to start chatting — it takes about a minute.',
    noModel: 'Your provider is connected. Add a model to start chatting.',
    ctaProvider: 'Connect a provider',
    ctaModel: 'Add a model',
  },
  pt: {
    title: 'Bem-vindo(a) ao HacingHub',
    noProvider: 'Conecte um provedor para começar a conversar — leva cerca de um minuto.',
    noModel: 'Seu provedor está conectado. Adicione um modelo para começar a conversar.',
    ctaProvider: 'Conectar um provedor',
    ctaModel: 'Adicionar um modelo',
  },
};

export function Dashboard() {
  const { stats, services, models, providers } = usePlatform();
  const { user, socialProfile, serverConnected, logout } = useAuth();
  const navigate = useNavigate();
  const [recentComparisons, setRecentComparisons] = useState<ComparisonView[]>([]);
  const [recentRuns, setRecentRuns] = useState<OrchestrationRunView[]>([]);
  const credentialedProviders = providers.filter((provider) => provider.hasCredential).length;
  const counts = stats?.counts;
  const enabledModels = models.filter((model) => model.enabled);
  const online = services
    ? Object.values(services.services).filter((service) => service.ok).length
    : 0;
  const totalServices = services ? Object.keys(services.services).length : 0;
  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString('en-US', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })
    : null;
  const accountName = user?.name ?? socialProfile?.displayName ?? 'Social account';
  const accountEmail = user?.email ?? socialProfile?.email ?? '';
  const providerLabel = socialProfile?.providerLabel ?? (user?.huggingFaceLogin ? 'Hugging Face' : null);
  const showAccount = Boolean(user || socialProfile);
  const [heroPrompt, setHeroPrompt] = useState('');
  const [heroModelId, setHeroModelId] = useState('');
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroError, setHeroError] = useState<unknown>(null);
  const heroModel = heroModelId || enabledModels[0]?.id || '';
  const heroModelView = enabledModels.find((model) => model.id === heroModel);
  // First run: no providers (or providers but no models) means nothing can
  // run yet — say so in one sentence and point at the single next step.
  const onboarding = ONBOARDING_COPY[getStoredLanguage() ?? 'en'];
  const showOnboarding =
    serverConnected && (providers.length === 0 || enabledModels.length === 0);

  const sendHero = async () => {
    if (!heroPrompt.trim() || heroBusy || !serverConnected || !heroModel) return;
    setHeroBusy(true);
    setHeroError(null);
    try {
      const created = await api<ConversationView>('/conversations', {
        method: 'POST',
        body: {
          title: heroPrompt.trim().slice(0, 80),
          modelRecordId: heroModel,
        },
      });
      await api(`/conversations/${created.id}/messages`, {
        method: 'POST',
        body: { content: heroPrompt.trim(), modelRecordId: heroModel },
      });
      navigate(`/chat?c=${created.id}`);
    } catch (caught) {
      setHeroError(caught);
    } finally {
      setHeroBusy(false);
    }
  };

  const onHeroKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendHero();
    }
  };

  useEffect(() => {
    if (!serverConnected) return;
    let cancelled = false;
    void api<ComparisonView[]>('/comparisons?limit=5')
      .then((list) => {
        if (!cancelled) setRecentComparisons(list);
      })
      .catch(() => undefined);
    void api<OrchestrationRunView[]>('/orchestrations?limit=5')
      .then((list) => {
        if (!cancelled) setRecentRuns(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [serverConnected]);

  return (
    <>
      <section className="ws-hero" aria-label="Start">
        <h1>Operate every model. Coordinate every agent.</h1>
        <p className="ws-hero-sub">
          Ask once, compare answers across models, or hand the work to a team of agents — all from the
          providers and models you connect.
        </p>
        <div className="ws-hero-composer card">
          <div className="ws-mode-tabs" role="tablist" aria-label="Workspace mode">
            <span className="ws-mode-tab active" role="tab" aria-selected="true">
              <MessagesSquare size={13} /> Chat
            </span>
            <Link className="ws-mode-tab" to="/compare" role="tab" aria-selected="false">
              <Columns3 size={13} /> Compare
            </Link>
            <Link className="ws-mode-tab" to="/orchestrate" role="tab" aria-selected="false">
              <Users size={13} /> Collaborate
            </Link>
          </div>
          <textarea
            className="ws-hero-input"
            value={heroPrompt}
            onChange={(event) => setHeroPrompt(event.target.value)}
            onKeyDown={onHeroKey}
            placeholder={
              !serverConnected
                ? 'Connect a server below to start chatting'
                : enabledModels.length
                  ? `Ask ${heroModelView?.displayName ?? 'a model'} anything — Enter to send, Shift+Enter for a new line`
                  : 'Add a provider and model first'
            }
            disabled={!serverConnected || !enabledModels.length || heroBusy}
            rows={2}
            aria-label="Ask HacingHub"
          />
          <div className="ws-hero-foot">
            <span className="ws-model-pill" title={heroModelView ? `${heroModelView.providerName} · ${heroModelView.displayName}` : 'No model available'}>
              {heroModelView && (
                <ProviderLogo
                  kind={heroModelView.providerKind}
                  modelId={heroModelView.modelId}
                  displayName={heroModelView.displayName}
                  size={16}
                />
              )}
              {enabledModels.length ? (
                <select
                  className="select"
                  value={heroModel}
                  onChange={(event) => setHeroModelId(event.target.value)}
                  aria-label="Model for the new conversation"
                  disabled={!serverConnected || heroBusy}
                >
                  {enabledModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.providerName} / {model.displayName}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="tiny dim">No models yet</span>
              )}
            </span>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void sendHero()}
              disabled={!heroPrompt.trim() || heroBusy || !serverConnected || !heroModel}
            >
              {heroBusy ? <span className="spinner" /> : <Send size={13} />} Ask
            </button>
          </div>
        </div>
        {heroError ? (
          <div className="ws-hero-error">
            <ErrorBanner error={heroError} onRetry={() => void sendHero()} />
          </div>
        ) : null}
        <div className="ws-hero-chips" aria-label="Go to a workspace">
          {HERO_CHIPS.map((chip) => {
            const Icon = chip.icon;
            return (
              <Link key={chip.to} className="ws-hero-chip" to={chip.to}>
                <Icon size={13} /> {chip.label}
              </Link>
            );
          })}
        </div>
      </section>

      {showOnboarding && (
        <section className="card card-pad onboarding-card" aria-label="Get started">
          <span className="onboarding-icon" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <div className="grow" style={{ minWidth: 0 }}>
            <h2>{onboarding.title}</h2>
            <p className="small muted">
              {providers.length === 0 ? onboarding.noProvider : onboarding.noModel}
            </p>
          </div>
          <Link className="btn btn-primary" to="/providers">
            <Plug size={13} />
            {providers.length === 0 ? onboarding.ctaProvider : onboarding.ctaModel}
          </Link>
        </section>
      )}

      {showAccount && (
        <section className="card card-pad account-card" aria-label="Your account">
          <UserAvatar name={accountName} photoUrl={socialProfile?.photoUrl} size={52} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <h2 className="account-name">{accountName}</h2>
              {user && (
                <Badge tone={user.role === 'admin' ? 'violet' : 'neutral'}>
                  {user.role === 'admin' ? 'Administrator' : 'User'}
                </Badge>
              )}
              <Badge tone={providerLabel ? 'accent' : 'neutral'} dot={Boolean(providerLabel)}>
                {providerLabel ? `${providerLabel} account` : 'Email and password'}
              </Badge>
              {!serverConnected && (
                <Badge tone="warn" dot>
                  No server
                </Badge>
              )}
            </div>
            <div className="small muted truncate">{accountEmail}</div>
            <div className="tiny dim">
              {socialProfile
                ? `Social sign-in via Firebase (${socialProfile.providerLabel}) in this session.`
                : user?.huggingFaceLogin
                  ? `AI account sign-in via Hugging Face (@${user.huggingFaceLogin}) in this session.`
                  : 'Local account for this installation — no social sign-in active.'}
              {memberSince ? ` Member since ${memberSince}.` : ''}
              {!serverConnected &&
                ' No HacingHub server connected — connect one below to unlock the platform.'}
            </div>
          </div>
          <button
            className="btn"
            type="button"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            <LogOut /> Sign out
          </button>
        </section>
      )}

      {!serverConnected && (
        <>
          <ServerConnect />
          <section className="card card-pad" style={{ marginTop: 16 }} aria-label="What the server unlocks">
            <h3 style={{ fontSize: 14 }}>What becomes available after connecting</h3>
            <p className="tiny muted" style={{ marginTop: 4 }}>
              Without a server this page shows only your account. After connecting, the platform metrics
              and the experiences below appear here.
            </p>
            <div className="chip-list" style={{ marginTop: 10 }}>
              {EXPERIENCES.map((experience) => (
                <span className="badge badge-neutral" key={experience.title}>
                  {experience.title}
                </span>
              ))}
            </div>
          </section>
        </>
      )}

      {serverConnected && (
        <>
          <div className="ws-status">
            <section className="card">
              <div className="card-head">
                <h3>
                  <Activity size={14} className="accent-text" /> Runtime
                </h3>
                <Badge tone={online === totalServices && totalServices > 0 ? 'ok' : 'warn'} dot>
                  {totalServices ? `${online}/${totalServices} online` : 'connecting'}
                </Badge>
              </div>
              <div className="card-body">
                {services ? (
                  <div className="ws-service-chips">
                    {Object.entries(services.services).map(([name, status]) => (
                      <span className={`ws-service-chip ${status.ok ? '' : 'down'}`} key={name} title={status.detail}>
                        <span className="dot" />
                        {name.replace(/([A-Z])/g, ' $1').replace(/^./, (character) => character.toUpperCase())}
                        <span className="dim">{status.ok ? 'online' : 'offline'}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="tiny dim">Fetching service status…</div>
                )}
                <p className="tiny muted" style={{ marginTop: 12 }}>
                  {services ? `Platform ${services.version} · checked ${timeAgo(services.time)}` : ''}
                  {enabledModels.length
                    ? ` ${enabledModels.length} model${enabledModels.length === 1 ? '' : 's'} ready across ${providers.length} provider${providers.length === 1 ? '' : 's'}.`
                    : ' No models enabled yet — connect a provider to start working.'}
                </p>
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <h3><Gauge size={14} className="accent-text" /> Setup checklist</h3>
                <Badge tone={enabledModels.length ? 'ok' : 'warn'} dot>
                  {enabledModels.length ? 'ready' : 'setup'}
                </Badge>
              </div>
              <div className="card-body col" style={{ gap: 11 }}>
                <div className="readiness-row">
                  <span>Provider credentials</span>
                  <span className="mono">
                    {credentialedProviders
                      ? `${credentialedProviders} connected`
                      : providers.length
                        ? 'local / mock only'
                        : 'none'}
                  </span>
                </div>
                <div className="readiness-row">
                  <span>Enabled models</span>
                  <span className="mono">{enabledModels.length}</span>
                </div>
                <div className="readiness-row">
                  <span>Integrations</span>
                  <span className="mono">{counts?.integrations ?? 0}</span>
                </div>
                <div className="readiness-row">
                  <span>Approvals waiting</span>
                  <span className="mono">{counts?.pending_approvals ?? 0}</span>
                </div>
                <div className="divider" />
                {enabledModels.length ? (
                  <div className="row" style={{ gap: 8 }}>
                    <Zap size={14} className="accent-text" />
                    <span className="tiny muted">
                      {enabledModels.length} model{enabledModels.length === 1 ? '' : 's'} ready across{' '}
                      {providers.length} provider{providers.length === 1 ? '' : 's'}.
                    </span>
                  </div>
                ) : (
                  <div>
                    <div className="tiny muted" style={{ marginBottom: 8 }}>
                      Add a provider and register at least one model to unlock chats, comparisons and agents.
                    </div>
                    <Link className="btn btn-sm btn-primary" to="/providers">
                      <Plug size={12} /> Connect a provider
                    </Link>
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="metric-strip" style={{ marginTop: 14 }}>
            <Stat
              label="Conversations"
              value={formatNumber(counts?.conversations ?? 0)}
              sub={`${formatNumber(counts?.messages ?? 0)} messages`}
            />
            <Stat
              label="Model calls today"
              value={formatNumber(stats?.today.requests ?? 0)}
              sub={`${formatNumber(stats?.today.tokens ?? 0)} tokens · ${formatCost(stats?.today.cost ?? 0)}`}
            />
            <Stat
              label="Agent runs"
              value={formatNumber((counts?.orchestrations ?? 0) + (counts?.agent_runs ?? 0))}
              sub={`${formatNumber(counts?.agent_systems ?? 0)} custom systems`}
            />
            <Stat
              label="Integrations"
              value={formatNumber(counts?.integrations ?? 0)}
              sub={`${formatNumber(counts?.integration_runs ?? 0)} executions · ${formatNumber(counts?.terminal_commands ?? 0)} terminal commands`}
            />
          </div>

          <div className="section-head">
            <div>
              <div className="section-title" style={{ margin: 0 }}>Core experiences</div>
              <div className="tiny dim">One shared runtime for conversations, evaluation and multi-agent work.</div>
            </div>
            <Link className="btn btn-sm btn-ghost" to="/chat">
              Open workspace <ArrowRight size={12} />
            </Link>
          </div>

          <div className="experience-grid">
            {EXPERIENCES.map((experience) => {
              const Icon = experience.icon;
              return (
                <Link to={experience.to} key={experience.title} className={`experience-card tone-${experience.tone}`}>
                  <div className="experience-top">
                    <span className="experience-icon"><Icon size={18} /></span>
                    <ArrowRight size={15} className="experience-arrow" />
                  </div>
                  <div>
                    <h3>{experience.title}</h3>
                    <p>{experience.description}</p>
                  </div>
                  <span className="experience-action">{experience.action}</span>
                </Link>
              );
            })}
          </div>

          <div className="ws-grid-2 ws-section">
            <section className="card">
              <div className="card-head">
                <h3><MessagesSquare size={14} className="accent-text" /> Recent conversations</h3>
                <Link className="btn btn-sm btn-ghost" to="/chat">
                  View all <ArrowRight size={12} />
                </Link>
              </div>
              <div className="card-body col" style={{ gap: 2 }}>
                {stats?.recentConversations.length ? (
                  stats.recentConversations.map((conversation) => (
                    <Link key={conversation.id} to={`/chat?c=${conversation.id}`} className="recent-row">
                      <span className="recent-icon"><MessagesSquare size={14} /></span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="small strong truncate">{conversation.title}</span>
                        <span className="tiny dim">{timeAgo(conversation.updated_at)}</span>
                      </span>
                      <ArrowRight size={12} className="dim" />
                    </Link>
                  ))
                ) : (
                  <div className="empty-compact">
                    No conversations yet. <Link to="/chat">Start the first one.</Link>
                  </div>
                )}
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <h3><Columns3 size={14} className="accent-text" /> Recent comparisons</h3>
                <Link className="btn btn-sm btn-ghost" to="/compare">
                  Open Arena <ArrowRight size={12} />
                </Link>
              </div>
              <div className="card-body col" style={{ gap: 2 }}>
                {recentComparisons.length ? (
                  recentComparisons.map((comparison) => (
                    <Link key={comparison.id} to="/compare" className="recent-row">
                      <span className="recent-icon"><Columns3 size={14} /></span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="small strong truncate">{comparison.title}</span>
                        <span className="tiny dim">
                          {comparison.responses.length} models · {timeAgo(comparison.createdAt)}
                        </span>
                      </span>
                      <StatusBadge status={comparison.status} />
                    </Link>
                  ))
                ) : (
                  <div className="empty-compact">
                    No comparisons yet. <Link to="/compare">Run the first one.</Link>
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="ws-grid-2 ws-section">
            <section className="card">
              <div className="card-head">
                <h3><Workflow size={14} className="accent-text" /> Recent agent runs</h3>
                <Link className="btn btn-sm btn-ghost" to="/orchestrate">
                  Open Orchestration <ArrowRight size={12} />
                </Link>
              </div>
              <div className="card-body col" style={{ gap: 2 }}>
                {recentRuns.length ? (
                  recentRuns.map((run) => (
                    <Link key={run.id} to="/orchestrate" className="recent-row">
                      <span className="recent-icon"><Workflow size={14} /></span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="small strong truncate">{run.objective}</span>
                        <span className="tiny dim">
                          {run.strategy} · {run.agents.length} agents · {timeAgo(run.createdAt)}
                        </span>
                      </span>
                      <StatusBadge status={run.status} />
                    </Link>
                  ))
                ) : (
                  <div className="empty-compact">
                    No orchestration runs yet. <Link to="/orchestrate">Launch the first team.</Link>
                  </div>
                )}
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <h3><Sparkles size={14} className="accent-text" /> Connect a capability</h3>
                <Badge tone="blue">Extensible</Badge>
              </div>
              <div className="card-body col" style={{ gap: 8 }}>
                {CONNECTIONS.map((connection) => {
                  const Icon = connection.icon;
                  return (
                    <Link key={connection.to} to={connection.to} className="capability-row">
                      <span className="capability-icon"><Icon size={16} /></span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="small strong">{connection.title}</span>
                        <span className="tiny dim capability-desc">{connection.description}</span>
                      </span>
                      <ArrowRight size={13} className="dim" />
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="ws-grid-2 ws-section">
            <section className="card">
              <div className="card-head">
                <h3><Plug size={14} className="accent-text" /> Connected providers</h3>
                <Link className="btn btn-sm btn-ghost" to="/providers">
                  Manage <ArrowRight size={12} />
                </Link>
              </div>
              <div className="card-body">
                {providers.length ? (
                  providers.map((provider) => (
                    <div className="ws-provider-row" key={provider.id}>
                      <span className="recent-icon"><Plug size={14} /></span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="small strong truncate" style={{ display: 'block' }}>
                          {provider.name}
                        </span>
                        <span className="tiny dim">
                          {provider.kind}
                          {provider.accountLabel ? ` · ${provider.accountLabel}` : ''} ·{' '}
                          {provider.modelCount} model{provider.modelCount === 1 ? '' : 's'}
                        </span>
                      </span>
                      <Badge tone={provider.hasCredential ? 'ok' : 'warn'} dot>
                        {provider.hasCredential ? 'connected' : 'no credential'}
                      </Badge>
                    </div>
                  ))
                ) : (
                  <div className="empty-compact">
                    No providers yet. <Link to="/providers">Connect the first one.</Link>
                  </div>
                )}
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <h3><Cpu size={14} className="accent-text" /> Available models</h3>
                <Badge>{enabledModels.length} enabled</Badge>
              </div>
              <div className="card-body">
                {enabledModels.length ? (
                  <div className="ws-model-list">
                    {enabledModels.slice(0, 8).map((model) => (
                      <div className="ws-model-row" key={model.id}>
                        <span className="grow truncate" style={{ minWidth: 0 }}>
                          <span className="small strong">{model.displayName}</span>
                          <span className="tiny dim"> · {model.providerName}</span>
                        </span>
                        {model.contextWindow > 0 && (
                          <span className="tiny dim mono">{formatNumber(model.contextWindow)} ctx</span>
                        )}
                        <span className="tiny dim">{model.capabilities.length} cap.</span>
                      </div>
                    ))}
                    {enabledModels.length > 8 && (
                      <div className="tiny dim" style={{ padding: '4px 8px' }}>
                        +{enabledModels.length - 8} more enabled models
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="empty-compact">
                    No models enabled. <Link to="/providers">Add a provider to register models.</Link>
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="dashboard-foot">
            <div className="row" style={{ gap: 8 }}>
              <Cpu size={14} className="dim" />
              <span className="tiny dim">
                Tool execution is policy-checked by the .NET policy engine and recorded with approvals.
              </span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <ShieldAlert size={14} className="dim" />
              <Link className="tiny" to="/tools">Review approvals</Link>
              <Wrench size={14} className="dim" />
              <Link className="tiny" to="/tools">Tool catalog</Link>
            </div>
          </div>
        </>
      )}
    </>
  );
}
