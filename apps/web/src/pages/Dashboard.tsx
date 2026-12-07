import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Boxes,
  Columns3,
  Gauge,
  LogOut,
  MessagesSquare,
  Plug,
  ShieldAlert,
  Sparkles,
  Workflow,
  Wrench,
} from 'lucide-react';
import { useAuth, usePlatform } from '../store';
import { Badge, PageHead, Stat, StatusBadge, UserAvatar } from '../components/ui';
import { ServerConnect } from '../components/ServerConnect';
import { formatCost, formatNumber, timeAgo } from '../lib/format';

const EXPERIENCES = [
  {
    to: '/chat',
    icon: MessagesSquare,
    title: 'Multi-chat',
    description: 'Independent conversations with per-thread model, parameters, history and usage.',
    accent: 'var(--accent)',
  },
  {
    to: '/compare',
    icon: Columns3,
    title: 'Comparison',
    description: 'One prompt, many models. Measure latency, tokens, cost and deterministic response metrics.',
    accent: 'var(--blue)',
  },
  {
    to: '/orchestrate',
    icon: Workflow,
    title: 'Orchestration',
    description: 'Sequential, parallel, coordinator, collaborative and review strategies with live execution.',
    accent: 'var(--accent-2)',
  },
  {
    to: '/systems',
    icon: Boxes,
    title: 'Customized',
    description: 'Design arbitrary agent graphs: identities, edges, tools, review loops and budgets.',
    accent: 'var(--accent-3)',
  },
  {
    to: '/providers',
    icon: Plug,
    title: 'Providers',
    description: 'Register OpenAI, Anthropic, Gemini, local mocks and external adapter hosts.',
    accent: 'var(--warn)',
  },
  {
    to: '/tools',
    icon: Wrench,
    title: 'Tools',
    description: 'Calculators, web research, HTTP, workspace files, Python sandbox and data analysis.',
    accent: 'var(--ok)',
  },
];

export function Dashboard() {
  const { stats, services, models, providers } = usePlatform();
  const { user, socialProfile, serverConnected, logout } = useAuth();
  const navigate = useNavigate();
  const counts = stats?.counts;
  const hasModels = models.some((model) => model.enabled);
  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })
    : null;
  // Without a HacingHub user there is no account card from the backend —
  // show the Firebase social account that actually signed in.
  const accountName = user?.name ?? socialProfile?.displayName ?? 'Conta social';
  const accountEmail = user?.email ?? socialProfile?.email ?? '';
  const showAccount = Boolean(user || socialProfile);

  return (
    <>
      <PageHead
        eyebrow="Sala de controle"
        title="Visão geral do HacingHub"
        description="Cinco experiências, um só runtime. Conecte provedores, rode conversas independentes, compare modelos, orquestre equipes e componha suas próprias arquiteturas de agentes."
        actions={
          <>
            <Link className="btn btn-primary" to="/chat">
              <MessagesSquare /> Nova conversa
            </Link>
            <Link className="btn" to="/compare">
              <Columns3 /> Comparar modelos
            </Link>
          </>
        }
      />

      {/* Signed-in account: only what the session actually proves. The
          provider and photo come from the Firebase session (see store.tsx);
          without one, the account is a local email/password account. With
          a social login and no server yet, the Firebase account is shown
          on its own — there is no HacingHub user to display. */}
      {showAccount && (
        <section className="card card-pad account-card" aria-label="Sua conta">
          <UserAvatar name={accountName} photoUrl={socialProfile?.photoUrl} size={52} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <h2 className="account-name">{accountName}</h2>
              {user && (
                <Badge tone={user.role === 'admin' ? 'violet' : 'neutral'}>
                  {user.role === 'admin' ? 'Administrador' : 'Usuário'}
                </Badge>
              )}
              <Badge tone={socialProfile ? 'accent' : 'neutral'} dot={Boolean(socialProfile)}>
                {socialProfile ? `Conta ${socialProfile.providerLabel}` : 'E-mail e senha'}
              </Badge>
              {!serverConnected && (
                <Badge tone="warn" dot>
                  Sem servidor
                </Badge>
              )}
            </div>
            <div className="small muted truncate">{accountEmail}</div>
            <div className="tiny dim">
              {socialProfile
                ? `Login social via Firebase (${socialProfile.providerLabel}) nesta sessão.`
                : 'Conta local desta instalação — nenhum login social ativo nesta sessão.'}
              {memberSince ? ` Membro desde ${memberSince}.` : ''}
              {!serverConnected &&
                ' Nenhum servidor HacingHub conectado — conecte um abaixo para liberar a plataforma.'}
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
            <LogOut /> Sair
          </button>
        </section>
      )}

      {/* No server yet: the connect step lives here, on home — not on the
          login screen. Until a server is connected, platform data is
          honestly absent (no stats, no fake zeros) and the page says what
          connecting unlocks. */}
      {!serverConnected && (
        <>
          <ServerConnect />
          <section className="card card-pad" style={{ marginTop: 16 }} aria-label="O que o servidor libera">
            <h3 style={{ fontSize: 14 }}>O que fica disponível depois de conectar</h3>
            <p className="tiny muted" style={{ marginTop: 4 }}>
              Sem servidor, esta página mostra apenas a sua conta. Depois de conectar, aparecem
              aqui os números reais da plataforma e as experiências abaixo.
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
      <section className="hero">
        <div className="eyebrow">Platform online</div>
        <h1>Every model, every provider, every agent — in one operating surface.</h1>
        <p>
          Conversations, comparisons, orchestration and custom agent systems share provider adapters,
          tool permissions, usage accounting and execution telemetry. Status and measured metrics come
          from the running services; local mock models are labeled as such.
        </p>
        <div className="hero-actions">
          <Link className="btn btn-primary btn-lg" to="/orchestrate">
            <Workflow /> Launch orchestration <ArrowRight />
          </Link>
          <Link className="btn btn-lg" to="/systems">
            <Boxes /> Build an agent system
          </Link>
          <Link className="btn btn-lg btn-ghost" to="/providers">
            <Plug /> Connect a provider
          </Link>
        </div>
      </section>

      <div className="grid grid-4">
        <Stat
          label="Conversations"
          value={formatNumber(counts?.conversations ?? 0)}
          sub={`${formatNumber(counts?.messages ?? 0)} ${counts?.messages === 1 ? 'message' : 'messages'}`}
        />
        <Stat
          label="Comparisons"
          value={formatNumber(counts?.comparisons ?? 0)}
          sub={`${formatNumber(counts?.models ?? 0)} ${counts?.models === 1 ? 'model' : 'models'} registered`}
        />
        <Stat
          label="Agent runs"
          value={formatNumber((counts?.orchestrations ?? 0) + (counts?.agent_runs ?? 0))}
          sub={`${formatNumber(counts?.agent_systems ?? 0)} custom ${counts?.agent_systems === 1 ? 'system' : 'systems'}`}
        />
        <Stat
          label="Tokens today"
          value={formatNumber(stats?.today.tokens ?? 0)}
          sub={`${formatCost(stats?.today.cost ?? 0)} · ${formatNumber(stats?.today.requests ?? 0)} ${stats?.today.requests === 1 ? 'request' : 'requests'}`}
        />
      </div>

      <div className="grid grid-2 mt-16">
        <div className="card">
          <div className="card-head">
            <h3>
              <Sparkles size={14} style={{ verticalAlign: -2, marginRight: 6, color: 'var(--accent)' }} />
              Service mesh
            </h3>
            <Badge tone={services ? 'ok' : 'warn'} dot>
              {services ? 'live status' : 'connecting'}
            </Badge>
          </div>
          <div className="card-body col" style={{ gap: 10 }}>
            {services ? (
              Object.entries(services.services).map(([name, status]) => (
                <div className="row-between" key={name}>
                  <div className="row" style={{ gap: 9 }}>
                    <Gauge size={14} style={{ color: status.ok ? 'var(--ok)' : 'var(--danger)' }} />
                    <div>
                      <div className="small" style={{ fontWeight: 620 }}>
                        {name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}
                      </div>
                      <div className="tiny dim">{status.role ?? status.detail}</div>
                    </div>
                  </div>
                  <Badge tone={status.ok ? 'ok' : 'danger'} dot>
                    {status.ok ? 'online' : 'offline'}
                  </Badge>
                </div>
              ))
            ) : (
              <div className="muted small">Fetching service status…</div>
            )}
            <div className="divider" />
            <div className="row-between">
              <div className="row" style={{ gap: 9 }}>
                <ShieldAlert size={14} style={{ color: 'var(--warn)' }} />
                <div>
                  <div className="small" style={{ fontWeight: 620 }}>
                    Pending approvals
                  </div>
                  <div className="tiny dim">Sensitive tool calls waiting for a human decision</div>
                </div>
              </div>
              {(counts?.pending_approvals ?? 0) > 0 ? (
                <Link className="btn btn-sm" to="/tools">
                  {counts?.pending_approvals} pending
                </Link>
              ) : (
                <Badge tone="ok">Queue clear</Badge>
              )}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Workspace state</h3>
            <Link className="btn btn-sm btn-ghost" to="/usage">
              Usage report <ArrowRight size={13} />
            </Link>
          </div>
          <div className="card-body col" style={{ gap: 12 }}>
            <div className="row-between">
              <span className="muted small">Providers connected</span>
              <span className="mono">{providers.length}</span>
            </div>
            <div className="row-between">
              <span className="muted small">Models registered</span>
              <span className="mono">{models.length}</span>
            </div>
            <div className="row-between">
              <span className="muted small">Tool invocations</span>
              <span className="mono">{formatNumber(counts?.tools_calls ?? 0)}</span>
            </div>
            <div className="row-between">
              <span className="muted small">Orchestration runs</span>
              <span className="mono">{formatNumber(counts?.orchestrations ?? 0)}</span>
            </div>
            <div className="glow-line" />
            {!hasModels ? (
              <div>
                <div className="small" style={{ fontWeight: 620, marginBottom: 4 }}>
                  Finish platform setup
                </div>
                <p className="tiny muted">
                  No enabled models yet. Register a provider, discover its models and then start a
                  conversation or comparison.
                </p>
                <Link className="btn btn-primary btn-sm mt-8" to="/providers">
                  <Plug /> Add a provider
                </Link>
              </div>
            ) : (
              <div>
                <div className="small" style={{ fontWeight: 620, marginBottom: 4 }}>
                  Ready to run
                </div>
                <p className="tiny muted">
                  {models.filter((m) => m.enabled).length} enabled{' '}
                  {models.filter((m) => m.enabled).length === 1 ? 'model' : 'models'} across {providers.length}{' '}
                  {providers.length === 1 ? 'provider' : 'providers'}. Choose a model in Multi-chat, Comparison or
                  an agent configuration.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="section-title mt-24">Experiences</div>
      <div className="grid grid-3">
        {EXPERIENCES.map((experience) => {
          const Icon = experience.icon;
          return (
            <Link to={experience.to} key={experience.title} className="card card-pad" style={{ display: 'block' }}>
              <div className="row-between" style={{ alignItems: 'flex-start' }}>
                <div
                  className="tool-icon"
                  style={{ color: experience.accent, borderColor: 'var(--line-soft)', background: 'var(--bg-soft)' }}
                >
                  <Icon />
                </div>
                <ArrowRight size={15} style={{ color: 'var(--dim)' }} />
              </div>
              <h3 style={{ marginTop: 12, fontSize: 14 }}>{experience.title}</h3>
              <p className="tiny muted mt-8">{experience.description}</p>
            </Link>
          );
        })}
      </div>

      <div className="grid grid-2 mt-24">
        <div className="card">
          <div className="card-head">
            <h3>Recent conversations</h3>
            <Link className="btn btn-sm btn-ghost" to="/chat">
              All conversations
            </Link>
          </div>
          <div className="card-body col" style={{ gap: 7 }}>
            {stats?.recentConversations.length ? (
              stats.recentConversations.map((conversation) => (
                <Link
                  key={conversation.id}
                  to={`/chat?c=${conversation.id}`}
                  className="row-between"
                  style={{ color: 'inherit', padding: '7px 0', borderBottom: '1px solid var(--line-soft)' }}
                >
                  <span className="small truncate">{conversation.title}</span>
                  <span className="tiny dim nowrap">{timeAgo(conversation.updated_at)}</span>
                </Link>
              ))
            ) : (
              <div className="muted small">No conversations yet. Start one in Multi-chat.</div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Runtime capabilities</h3>
            <StatusBadge status={services?.services.policyEngine.ok ? 'succeeded' : 'queued'} />
          </div>
          <div className="card-body">
            <div className="grid grid-2" style={{ gap: 10 }}>
              {[
                ['Streaming chat', 'SSE token deltas'],
                ['Sampling controls', 'temperature · top-p · max tokens'],
                ['Usage accounting', 'tokens · cost · latency'],
                ['Tool approvals', 'human-in-the-loop gates'],
                ['Budget enforcement', 'steps · tokens · time'],
                ['Run telemetry', 'task events · agent messages'],
              ].map(([title, detail]) => (
                <div key={title} className="card card-pad" style={{ background: 'var(--bg-soft)' }}>
                  <div className="small" style={{ fontWeight: 620 }}>
                    {title}
                  </div>
                  <div className="tiny dim">{detail}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
        </>
      )}
    </>
  );
}
