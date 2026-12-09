import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  Boxes,
  Columns3,
  Gauge,
  MessagesSquare,
  Plug,
  Send,
  Settings,
  Sparkles,
  TerminalSquare,
  Workflow,
  Wrench,
} from 'lucide-react';
import type {
  AgentSystemView,
  ComparisonView,
  ConversationView,
  OrchestrationRunView,
} from '@hacinghub/shared';
import { api } from '../api';
import {
  appendDemoExchange,
  clearDemoThread,
  loadDemoThread,
  saveDemoThread,
  type DemoMessage,
} from '../demo';
import { useAuth, usePlatform } from '../store';
import { Badge, ErrorBanner, Spinner } from '../components/ui';
import { ProviderLogo } from '../components/ProviderLogo';
import { ServerConnect } from '../components/ServerConnect';
import { RunModeChooser } from '../components/RunModeChooser';
import { formatNumber, timeAgo } from '../lib/format';
import { getRunMode, RUN_MODE_LABEL, type RunMode } from '../lib/runMode';

const STARTER_MODELS = [
  { name: 'Qwen2.5 1.5B', tag: 'qwen2.5:1.5b' },
  { name: 'Qwen2.5 Coder 0.5B', tag: 'qwen2.5-coder:0.5b' },
  { name: 'DeepSeek R1 1.5B', tag: 'deepseek-r1:1.5b' },
  { name: 'DeepSeek Coder 1.3B', tag: 'deepseek-coder:1.3b' },
];

const QUICK_LINKS = [
  {
    to: '/compare',
    icon: Columns3,
    title: 'Arena',
    description: 'One prompt, several models, side by side.',
  },
  {
    to: '/orchestrate',
    icon: Workflow,
    title: 'Orchestra',
    description: 'Give a team of agents one objective.',
  },
  {
    to: '/tools',
    icon: Wrench,
    title: 'Tools',
    description: 'Integrations, approvals and execution policy.',
  },
  {
    to: '/settings',
    icon: Settings,
    title: 'Customize',
    description: 'Models, theme, language and runtime.',
  },
];

type WorkItem = {
  id: string;
  kind: 'chat' | 'run' | 'compare';
  title: string;
  meta: string;
  to: string;
  at: number;
};

export function Dashboard() {
  const { stats, models, providers, services } = usePlatform();
  const { serverConnected, user, socialProfile } = useAuth();
  const navigate = useNavigate();
  const [recentComparisons, setRecentComparisons] = useState<ComparisonView[]>([]);
  const [recentRuns, setRecentRuns] = useState<OrchestrationRunView[]>([]);
  const [agentSystems, setAgentSystems] = useState<AgentSystemView[]>([]);
  const [heroPrompt, setHeroPrompt] = useState('');
  const [heroModelId, setHeroModelId] = useState('');
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroError, setHeroError] = useState<unknown>(null);
  const [demoThread, setDemoThread] = useState<DemoMessage[]>(() => loadDemoThread());
  const [runMode, setRunModeState] = useState<RunMode | null>(() => getRunMode());
  const [showRunChooser, setShowRunChooser] = useState(() => !getRunMode());

  const enabledModels = models.filter((model) => model.enabled);
  const heroModel = heroModelId || enabledModels[0]?.id || '';
  const heroModelView = enabledModels.find((model) => model.id === heroModel);
  const demoMode = !serverConnected;
  const counts = stats?.counts;
  const pendingApprovals = counts?.pending_approvals ?? 0;
  const recentConversations = stats?.recentConversations ?? [];
  const displayName = String(user?.name ?? socialProfile?.displayName ?? 'Operator');
  const servicesLive =
    !!services &&
    services.services.api.ok &&
    services.services.database.ok &&
    services.services.aiWorker.ok &&
    services.services.policyEngine.ok;
  const needsSetup =
    serverConnected && (providers.length === 0 || enabledModels.length === 0);

  const workItems: WorkItem[] = [
    ...recentConversations.slice(0, 4).map((conversation) => ({
      id: `chat-${conversation.id}`,
      kind: 'chat' as const,
      title: conversation.title,
      meta: timeAgo(conversation.updated_at),
      to: `/chat?c=${conversation.id}`,
      at: Date.parse(conversation.updated_at) || 0,
    })),
    ...recentRuns.slice(0, 3).map((run) => ({
      id: `run-${run.id}`,
      kind: 'run' as const,
      title: run.objective,
      meta: `${run.strategy} · ${run.agents.length} agents · ${timeAgo(run.createdAt)}`,
      to: '/orchestrate',
      at: Date.parse(run.createdAt) || 0,
    })),
    ...recentComparisons.slice(0, 3).map((comparison) => ({
      id: `compare-${comparison.id}`,
      kind: 'compare' as const,
      title: comparison.title,
      meta: `${comparison.responses.length} models · ${timeAgo(comparison.createdAt)}`,
      to: '/compare',
      at: Date.parse(comparison.createdAt) || 0,
    })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 5);

  const sendHero = async () => {
    if (!heroPrompt.trim() || heroBusy) return;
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
    void api<AgentSystemView[]>('/agent-systems')
      .then((list) => {
        if (!cancelled) setAgentSystems(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [serverConnected]);

  return (
    <div className="home-studio">
      {showRunChooser && (
        <RunModeChooser
          onDismiss={() => {
            setRunModeState(getRunMode());
            setShowRunChooser(false);
          }}
        />
      )}

      <header className="home-intro">
        <div className="home-intro-copy">
          <div className="home-kicker">
            <span className={`live-led ${serverConnected ? 'on' : ''}`} />
            {serverConnected ? 'Workspace online' : 'Browser demo'}
            <span className="home-kicker-sep">/</span>
            {displayName}
            {runMode && (
              <>
                <span className="home-kicker-sep">/</span>
                <button
                  type="button"
                  className="home-run-mode"
                  onClick={() => setShowRunChooser(true)}
                >
                  {RUN_MODE_LABEL[runMode]} · change
                </button>
              </>
            )}
          </div>
          <h1>
            One room for <em>every model</em>
            <br />
            and <em>every agent.</em>
          </h1>
          <p>
            Ask a model, compare answers, launch an agent crew or build a custom system — all
            from the same workspace.
          </p>
        </div>
        <div className="home-intro-stats" aria-label="Workspace totals">
          <div>
            <span>Providers</span>
            <strong>{providers.length}</strong>
          </div>
          <div>
            <span>Models</span>
            <strong>{enabledModels.length}</strong>
          </div>
          <div>
            <span>Agent systems</span>
            <strong>{agentSystems.length}</strong>
          </div>
        </div>
      </header>

      <section className="launchpad" aria-label="Start a task">
        <div className="launchpad-top">
          <div className="launch-modes" role="tablist" aria-label="Workspace mode">
            <button className="launch-mode active" role="tab" aria-selected="true">
              Chat
            </button>
            <button className="launch-mode" role="tab" aria-selected="false" onClick={() => navigate('/compare')}>
              Compare
            </button>
            <button className="launch-mode" role="tab" aria-selected="false" onClick={() => navigate('/orchestrate')}>
              Orchestra
            </button>
            <button className="launch-mode" role="tab" aria-selected="false" onClick={() => navigate('/systems')}>
              Build
            </button>
          </div>
          <span className="launch-hint mono">Enter to launch · Shift+Enter for a new line</span>
        </div>

        <textarea
          className="launch-input"
          value={heroPrompt}
          onChange={(event) => setHeroPrompt(event.target.value)}
          onKeyDown={onHeroKey}
          placeholder="What should the workspace do?"
          rows={3}
          aria-label="Task or question"
        />

        <div className="launchpad-foot">
          <div className="launch-model">
            {demoMode ? (
              <Badge tone="warn">Demo · canned replies</Badge>
            ) : enabledModels.length ? (
              <>
                {heroModelView && (
                  <ProviderLogo
                    kind={heroModelView.providerKind}
                    modelId={heroModelView.modelId}
                    displayName={heroModelView.displayName}
                    size={18}
                  />
                )}
                <select
                  className="launch-select"
                  value={heroModel}
                  onChange={(event) => setHeroModelId(event.target.value)}
                  aria-label="Model"
                >
                  {enabledModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.providerName} / {model.displayName}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <Link className="tiny accent-text" to="/providers">
                Add a model to start →
              </Link>
            )}
          </div>
          <button
            className="btn btn-primary launch-send"
            onClick={() => void sendHero()}
            disabled={!heroPrompt.trim() || heroBusy || (!demoMode && !heroModel)}
          >
            {heroBusy ? <Spinner size={14} /> : <Send size={14} />}
            {demoMode ? 'Try demo' : 'Launch'}
          </button>
        </div>

        <div className="launch-suggestions">
          <span className="mono">Try</span>
          <button onClick={() => setHeroPrompt('Compare two models on this idea: ')}>Compare two models</button>
          <button onClick={() => setHeroPrompt('Plan a review team for this task: ')}>Launch a review team</button>
          <button onClick={() => setHeroPrompt('Design a custom agent system that can ')}>Design an agent system</button>
        </div>

        {heroError ? <ErrorBanner error={heroError} /> : null}
      </section>

      <section className="starter-models" aria-label="HacingHub Free starter models">
        <div className="starter-models-copy">
          <span className="section-kicker">HacingHub Free · starter models</span>
          <h2>Small Qwen and DeepSeek models, no API key.</h2>
          <p>
            On a connected server, HacingHub seeds small local models through Ollama. Pull only
            what your machine can run; large models are not included by default.
          </p>
        </div>
        <div className="starter-model-list">
          {STARTER_MODELS.map((model) => (
            <span className="starter-model" key={model.tag}>
              <strong>{model.name}</strong>
              <code>{model.tag}</code>
            </span>
          ))}
        </div>
        <Link className="btn" to="/providers">
          Open providers <ArrowRight size={14} />
        </Link>
      </section>

      {demoThread.length > 0 && demoMode && (
        <section className="demo-strip" aria-label="Demo thread">
          <div className="demo-strip-head">
            <span className="section-kicker">
              <Sparkles size={13} /> Demo thread
            </span>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => {
                clearDemoThread();
                setDemoThread([]);
              }}
            >
              Clear
            </button>
          </div>
          <div className="demo-strip-body">
            {demoThread.slice(-4).map((message, index) => (
              <div key={`${message.at}-${index}`} className={`demo-line ${message.role}`}>
                <span className="mono">{message.role === 'user' ? 'YOU' : 'DEMO'}</span>
                <p>{message.content}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {!serverConnected && (
        <section className="home-connect">
          <div className="home-connect-copy">
            <span className="section-kicker">Real models</span>
            <h2>Connect a server when you are ready.</h2>
            <p>
              The browser demo works without a backend. Providers, real models and agent runs
              live on a HacingHub server you host yourself.
            </p>
          </div>
          <ServerConnect />
        </section>
      )}

      {needsSetup && (
        <section className="home-setup">
          <div>
            <span className="section-kicker">Next step</span>
            <h2>{providers.length === 0 ? 'Connect a provider' : 'Enable a model'}</h2>
            <p>
              {providers.length === 0
                ? 'Add one provider to unlock real inference. The demo provider already works.'
                : 'A provider is connected. Enable or add a model so chats and agents can run.'}
            </p>
          </div>
          <Link className="btn btn-primary" to="/providers">
            Open providers <ArrowRight size={14} />
          </Link>
        </section>
      )}

      <section className="home-section" aria-label="Agent crew">
        <div className="section-heading">
          <div>
            <span className="section-kicker">Agent crew</span>
            <h2>Teams you can launch</h2>
          </div>
          <Link className="text-link" to="/systems">
            Manage systems <ArrowRight size={13} />
          </Link>
        </div>

        {agentSystems.length ? (
          <div className="crew-grid">
            {agentSystems.slice(0, 3).map((system) => (
              <Link key={system.id} to={`/systems/${system.id}`} className="crew-card">
                <div className="crew-card-top">
                  <span className="crew-mark">
                    <Bot size={18} />
                  </span>
                  <ArrowRight size={15} className="crew-arrow" />
                </div>
                <h3>{system.name}</h3>
                <p>{system.description || 'Custom agent system'}</p>
                <div className="crew-meta">
                  <span>{system.config.agents.length} agents</span>
                  <span>{system.config.topology}</span>
                  <span>{timeAgo(system.updatedAt)}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="crew-empty">
            <div className="crew-empty-art" aria-hidden="true">
              <span>R</span>
              <span>B</span>
              <span>V</span>
            </div>
            <div className="crew-empty-copy">
              <h3>Build a crew with clear roles.</h3>
              <p>
                Give agents identities, tools and review rules. Then run them in sequence,
                parallel or as a coordinated team.
              </p>
              <Link className="btn" to="/systems">
                <Boxes size={14} /> Build your first system
              </Link>
            </div>
            <div className="crew-roles">
              <span>Researcher</span>
              <span>Builder</span>
              <span>Reviewer</span>
            </div>
          </div>
        )}
      </section>

      <div className="home-lower">
        <section className="work-panel" aria-label="Recent work">
          <div className="section-heading">
            <div>
              <span className="section-kicker">Recent work</span>
              <h2>Pick up where you left off</h2>
            </div>
            <Link className="text-link" to="/chat">
              Open chat <ArrowRight size={13} />
            </Link>
          </div>
          {workItems.length ? (
            <div className="work-list">
              {workItems.map((item) => {
                const Icon =
                  item.kind === 'chat' ? MessagesSquare : item.kind === 'run' ? Workflow : Columns3;
                return (
                  <Link key={item.id} to={item.to} className="work-row">
                    <span className={`work-icon ${item.kind}`}>
                      <Icon size={15} />
                    </span>
                    <span className="work-copy">
                      <strong>{item.title}</strong>
                      <small>{item.meta}</small>
                    </span>
                    <ArrowRight size={14} className="work-arrow" />
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="work-empty">
              <MessagesSquare size={24} />
              <p>No conversations or runs yet. Start above and your work will appear here.</p>
            </div>
          )}
        </section>

        <aside className="status-panel" aria-label="Workspace status">
          <span className="section-kicker">Workspace</span>
          <h2>At a glance</h2>
          <div className="status-list">
            <div>
              <span>Runtime</span>
              <strong className={servicesLive ? 'status-ok' : 'status-warn'}>
                {services ? (servicesLive ? 'All services live' : 'Attention needed') : 'Unknown'}
              </strong>
            </div>
            <div>
              <span>Credentialed providers</span>
              <strong>{providers.filter((provider) => provider.hasCredential).length}</strong>
            </div>
            <div>
              <span>Enabled models</span>
              <strong>{enabledModels.length}</strong>
            </div>
            <div>
              <span>Pending approvals</span>
              <strong>{pendingApprovals}</strong>
            </div>
            <div>
              <span>Total messages</span>
              <strong>{formatNumber(counts?.messages ?? 0)}</strong>
            </div>
          </div>
          <div className="status-actions">
            <Link className="btn btn-sm" to="/providers">
              <Plug size={13} /> Providers
            </Link>
            <Link className="btn btn-sm" to="/usage">
              <Gauge size={13} /> Usage
            </Link>
            <Link className="btn btn-sm" to="/terminal">
              <TerminalSquare size={13} /> Terminal
            </Link>
          </div>
        </aside>
      </div>

      <section className="quick-grid" aria-label="Workspace shortcuts">
        {QUICK_LINKS.map((link) => {
          const Icon = link.icon;
          return (
            <Link key={link.to} to={link.to} className="quick-card">
              <Icon size={17} />
              <span>
                <strong>{link.title}</strong>
                <small>{link.description}</small>
              </span>
              <ArrowRight size={13} />
            </Link>
          );
        })}
      </section>
    </div>
  );
}
