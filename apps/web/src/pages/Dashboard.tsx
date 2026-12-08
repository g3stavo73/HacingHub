import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Blocks,
  Boxes,
  Check,
  Columns3,
  Gauge,
  MessagesSquare,
  Plug,
  Send,
  Sparkles,
  TerminalSquare,
  Workflow,
  Wrench,
} from 'lucide-react';
import type { ComparisonView, ConversationView, OrchestrationRunView } from '@hacinghub/shared';
import { api } from '../api';
import {
  appendDemoExchange,
  clearDemoThread,
  loadDemoThread,
  saveDemoThread,
  type DemoMessage,
} from '../demo';
import { useAuth, usePlatform } from '../store';
import { getStoredLanguage, type LanguageChoice } from '../lib/theme';
import { Badge, ErrorBanner, Stat, StatusBadge } from '../components/ui';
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

// Destinations the experience cards do not cover. Providers live in the
// "Providers & models" section below, so they are not repeated here.
const CAPABILITIES = [
  {
    // 0.6.0: the standalone Integrations page is gone — integrations live
    // in Agent Tools now (?section=integrations).
    to: '/tools?section=integrations',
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
  {
    to: '/tools',
    icon: Wrench,
    title: 'Agent Tools',
    description: 'Approved tool catalog, execution policies and pending approvals.',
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
  const { stats, models, providers } = usePlatform();
  const { serverConnected } = useAuth();
  const navigate = useNavigate();
  const [recentComparisons, setRecentComparisons] = useState<ComparisonView[]>([]);
  const [recentRuns, setRecentRuns] = useState<OrchestrationRunView[]>([]);
  const credentialedProviders = providers.filter((provider) => provider.hasCredential).length;
  const counts = stats?.counts;
  const enabledModels = models.filter((model) => model.enabled);
  const pendingApprovals = counts?.pending_approvals ?? 0;
  const [heroPrompt, setHeroPrompt] = useState('');
  const [heroModelId, setHeroModelId] = useState('');
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroError, setHeroError] = useState<unknown>(null);
  // Demo mode: with no server connected there is no hosted API, so the
  // hero composer answers with canned demo replies in this browser only
  // (see ../demo.ts). The thread is per-browser localStorage, never synced
  // and never sent anywhere. Hidden again the moment a server connects.
  const demoMode = !serverConnected;
  const [demoThread, setDemoThread] = useState<DemoMessage[]>(() => loadDemoThread());
  const heroModel = heroModelId || enabledModels[0]?.id || '';
  const heroModelView = enabledModels.find((model) => model.id === heroModel);
  // First run: no providers (or providers but no models) means nothing can
  // run yet — say so in one sentence and point at the single next step.
  const onboarding = ONBOARDING_COPY[getStoredLanguage() ?? 'en'];
  const showOnboarding =
    serverConnected && (providers.length === 0 || enabledModels.length === 0);
  // Setup is done once a credentialed provider and an enabled model exist.
  // Then the checklist collapses to a single line: the readiness numbers
  // live only in the Providers & models section below, never twice.
  const setupComplete =
    serverConnected && credentialedProviders > 0 && enabledModels.length > 0;

  const sendHero = async () => {
    if (!heroPrompt.trim() || heroBusy) return;
    // Demo mode: no server, no real model — answer with a canned reply in
    // this browser and keep the thread under the composer.
    if (demoMode) {
      const next = appendDemoExchange(demoThread, heroPrompt);
      setDemoThread(next);
      saveDemoThread(next);
      setHeroPrompt('');
      return;
    }
    if (!serverConnected || !heroModel) return;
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
    <div className="ws-overview">
      <section className="ws-hero" aria-label="Start">
        <h1>Operate every model. Coordinate every agent.</h1>
        <p className="ws-hero-sub">
          Ask once, compare answers across models, or hand the work to a team of agents — all from the
          providers and models you connect.
        </p>
        <div className="ws-hero-composer card">
          {/* 0.6.0: Compare and Collaborate are modes of this composer, not
              top-level tabs — a picker, so the hero stays one clear action. */}
          <div className="ws-mode-picker">
            <label className="tiny dim" htmlFor="hero-mode">
              Mode
            </label>
            <select
              id="hero-mode"
              className="select"
              value="chat"
              onChange={(event) => {
                if (event.target.value === 'compare') navigate('/compare');
                else if (event.target.value === 'orchestrate') navigate('/orchestrate');
              }}
              aria-label="Workspace mode"
            >
              <option value="chat">Chat — one model, one thread</option>
              <option value="compare">Compare — one prompt, many models</option>
              <option value="orchestrate">Collaborate — a team of agents</option>
            </select>
          </div>
          <textarea
            className="ws-hero-input"
            value={heroPrompt}
            onChange={(event) => setHeroPrompt(event.target.value)}
            onKeyDown={onHeroKey}
            placeholder={
              demoMode
                ? 'Try the demo — runs in your browser, no server needed'
                : enabledModels.length
                  ? `Ask ${heroModelView?.displayName ?? 'a model'} anything — Enter to send, Shift+Enter for a new line`
                  : 'Add a provider and model first'
            }
            disabled={heroBusy || (serverConnected && !enabledModels.length)}
            rows={2}
            aria-label="Ask HacingHub"
          />
          <div className="ws-hero-foot">
            <span className="ws-model-pill" title={demoMode ? 'Demo mode — canned replies, no real model' : heroModelView ? `${heroModelView.providerName} · ${heroModelView.displayName}` : 'No model available'}>
              {demoMode ? (
                <span className="tiny dim">Demo · canned replies, no real model</span>
              ) : heroModelView ? (
                <ProviderLogo
                  kind={heroModelView.providerKind}
                  modelId={heroModelView.modelId}
                  displayName={heroModelView.displayName}
                  size={16}
                />
              ) : null}
              {!demoMode &&
                (enabledModels.length ? (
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
                ))}
            </span>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void sendHero()}
              disabled={!heroPrompt.trim() || heroBusy || (serverConnected && !heroModel)}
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
        {demoMode && demoThread.length > 0 && (
          <section className="card card-pad ws-demo-thread" aria-label="Demo thread">
            <div className="card-head">
              <h3>
                <Sparkles size={14} className="accent-text" /> Demo thread
              </h3>
              <Badge tone="blue" dot>
                Demo
              </Badge>
            </div>
            <p className="tiny muted" style={{ marginBottom: 10 }}>
              This demo runs in your browser with no server needed — replies are canned, not
              real model output, and this thread stays on this device only. For real models,
              connect your own server (optional, self-hosted) or HacingHub Cloud once its
              hosted API is deployed.
            </p>
            <div className="card-body col" style={{ gap: 10, padding: 0 }}>
              {demoThread.map((message, index) => (
                <div key={`${message.at}-${index}`} className="demo-message">
                  <span className="tiny dim">
                    {message.role === 'user' ? 'You' : 'Demo'} · {timeAgo(new Date(message.at).toISOString())}
                  </span>
                  <span className="small" style={{ whiteSpace: 'pre-wrap' }}>
                    {message.content}
                  </span>
                </div>
              ))}
            </div>
            <div className="row wrap" style={{ gap: 9, marginTop: 12 }}>
              <a className="btn btn-sm btn-primary" href="#connect-server">
                <Plug size={12} /> Connect a server for real models
              </a>
              <button
                className="btn btn-sm"
                type="button"
                onClick={() => {
                  clearDemoThread();
                  setDemoThread([]);
                }}
              >
                Clear demo thread
              </button>
            </div>
          </section>
        )}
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

      {!serverConnected && (
        <>
          <div id="connect-server">
            <ServerConnect />
          </div>
          <p className="tiny muted ws-server-note">
            You&apos;re on HacingHub Cloud — the demo above runs in your browser with no
            server needed. Real models need a server connection: connect your own server
            above (optional, only if you self-host HacingHub) or wait for HacingHub
            Cloud&apos;s hosted API. Chats, comparisons and orchestration with real models
            do not run here yet without a server.
          </p>
        </>
      )}

      {serverConnected && (
        <>
          {setupComplete ? (
            <div className="card ws-setup-done">
              <Check size={14} className="accent-text" />
              <span className="grow">Setup complete — providers connected and models enabled.</span>
              <Link className="tiny" to="/providers">
                Manage providers
              </Link>
            </div>
          ) : (
            <section className="card" aria-label="Setup checklist">
              <div className="card-head">
                <h3>
                  <Gauge size={14} className="accent-text" /> Setup checklist
                </h3>
                <Badge tone="warn" dot>
                  setup
                </Badge>
              </div>
              <div className="card-body">
                <div className="ws-checklist-grid">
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
                    {pendingApprovals > 0 ? (
                      <Link className="mono" to="/tools" title="Review approvals">
                        {pendingApprovals}
                      </Link>
                    ) : (
                      <span className="mono">0</span>
                    )}
                  </div>
                </div>
                {enabledModels.length > 0 && credentialedProviders === 0 && (
                  <div className="ws-checklist-note">
                    <span className="tiny muted">
                      Models are enabled but no provider has credentials yet — add a key to run
                      against a real provider.
                    </span>
                    <Link className="btn btn-sm btn-primary" to="/providers">
                      <Plug size={12} /> Review providers
                    </Link>
                  </div>
                )}
              </div>
            </section>
          )}

          <div className="metric-strip">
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
          </div>

          <section className="ws-block" aria-label="Recent activity">
            <div className="section-head">
              <div>
                <div className="section-title" style={{ margin: 0 }}>
                  Recent activity
                </div>
                <div className="tiny dim">Your latest conversations, comparisons and agent runs.</div>
              </div>
            </div>

            <div className="ws-grid-2">
              <section className="card">
                <div className="card-head">
                  <h3>
                    <MessagesSquare size={14} className="accent-text" /> Recent conversations
                  </h3>
                  <Link className="btn btn-sm btn-ghost" to="/chat">
                    View all <ArrowRight size={12} />
                  </Link>
                </div>
                <div className="card-body col" style={{ gap: 2 }}>
                  {stats?.recentConversations.length ? (
                    stats.recentConversations.map((conversation) => (
                      <Link key={conversation.id} to={`/chat?c=${conversation.id}`} className="recent-row">
                        <span className="recent-icon">
                          <MessagesSquare size={14} />
                        </span>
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
                  <h3>
                    <Columns3 size={14} className="accent-text" /> Recent comparisons
                  </h3>
                  <Link className="btn btn-sm btn-ghost" to="/compare">
                    Open Arena <ArrowRight size={12} />
                  </Link>
                </div>
                <div className="card-body col" style={{ gap: 2 }}>
                  {recentComparisons.length ? (
                    recentComparisons.map((comparison) => (
                      <Link key={comparison.id} to="/compare" className="recent-row">
                        <span className="recent-icon">
                          <Columns3 size={14} />
                        </span>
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

            <div className="ws-grid-2">
              <section className="card">
                <div className="card-head">
                  <h3>
                    <Workflow size={14} className="accent-text" /> Recent agent runs
                  </h3>
                  <Link className="btn btn-sm btn-ghost" to="/orchestrate">
                    Open Orchestration <ArrowRight size={12} />
                  </Link>
                </div>
                <div className="card-body col" style={{ gap: 2 }}>
                  {recentRuns.length ? (
                    recentRuns.map((run) => (
                      <Link key={run.id} to="/orchestrate" className="recent-row">
                        <span className="recent-icon">
                          <Workflow size={14} />
                        </span>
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
                  <h3>
                    <Sparkles size={14} className="accent-text" /> Extend HacingHub
                  </h3>
                  <Badge tone="blue">Extensible</Badge>
                </div>
                <div className="card-body col" style={{ gap: 8 }}>
                  {CAPABILITIES.map((capability) => {
                    const Icon = capability.icon;
                    return (
                      <Link key={capability.to} to={capability.to} className="capability-row">
                        <span className="capability-icon">
                          <Icon size={16} />
                        </span>
                        <span className="grow" style={{ minWidth: 0 }}>
                          <span className="small strong">{capability.title}</span>
                          <span className="tiny dim capability-desc">{capability.description}</span>
                        </span>
                        <ArrowRight size={13} className="dim" />
                      </Link>
                    );
                  })}
                </div>
              </section>
            </div>
          </section>

          <section className="ws-block" aria-label="Core experiences">
            <div className="section-head">
              <div>
                <div className="section-title" style={{ margin: 0 }}>
                  Core experiences
                </div>
                <div className="tiny dim">
                  One shared runtime for conversations, evaluation and multi-agent work.
                </div>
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
                      <span className="experience-icon">
                        <Icon size={18} />
                      </span>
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
          </section>

          <section className="ws-block" aria-label="Providers and models">
            <div className="section-head">
              <div>
                <div className="section-title" style={{ margin: 0 }}>
                  Providers &amp; models
                </div>
                <div className="tiny dim">
                  What HacingHub Cloud can reach — credentials and models live on the Providers page.
                </div>
              </div>
              <Link className="btn btn-sm btn-ghost" to="/providers">
                Manage providers <ArrowRight size={12} />
              </Link>
            </div>

            <div className="card">
              <div className="card-body ws-pm-grid">
                <div>
                  <h4 className="ws-pm-sub">Providers</h4>
                  {providers.length ? (
                    providers.map((provider) => (
                      <div className="ws-provider-row" key={provider.id}>
                        <span className="recent-icon">
                          <Plug size={14} />
                        </span>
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

                <div>
                  <h4 className="ws-pm-sub">Models</h4>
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
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
