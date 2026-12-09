import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  BrainCircuit,
  Cpu,
  Github,
  Globe,
  KeyRound,
  Languages,
  Link2Off,
  Lock,
  LogOut,
  Palette,
  Plus,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { ApiKeyView, AuthProvidersView, SettingsView } from '@hacinghub/shared';
import { DEFAULT_TEAM_INSTRUCTIONS } from '@hacinghub/shared';
import { api, getApiBase } from '../api';
import { useAuth, usePlatform, useToast } from '../store';
import { Badge, CopyButton, EmptyState, ErrorBanner, Field, Modal, PageHead, Spinner, UserAvatar } from '../components/ui';
import { ServerConnect } from '../components/ServerConnect';
import {
  applyThemeChoice,
  getStoredAccent,
  getStoredLanguage,
  getStoredNotifications,
  getStoredTheme,
  shouldNotify,
  storeAccent,
  storeLanguage,
  storeNotifications,
  type AccentChoice,
  type LanguageChoice,
  type NotificationKind,
  type NotificationPrefs,
  type ThemeChoice,
} from '../lib/theme';
import { timeAgo } from '../lib/format';
import { getGithubBinding } from '../lib/github';

interface SettingsForm {
  theme: ThemeChoice;
  accent: AccentChoice;
  language: LanguageChoice;
  notifications: NotificationPrefs;
  defaultModelRecordId: string;
  webSearchKind: 'none' | 'tavily' | 'searxng';
  webSearchUrl: string;
  webSearchKey: string;
  retentionDays: string;
  teamInstructions: string;
  terminalThinkingEnabled: boolean;
  terminalThinkingRequireInvestigation: boolean;
}

const CATEGORIES = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'theme', label: 'Theme', icon: Palette },
  { id: 'language', label: 'Language', icon: Languages },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'agents', label: 'Agent behavior', icon: BrainCircuit },
  { id: 'websearch', label: 'Web search', icon: Globe },
  { id: 'runtime', label: 'Runtime services', icon: Server },
  { id: 'apikeys', label: 'API access', icon: KeyRound },
  { id: 'security', label: 'Security & architecture', icon: ShieldCheck },
] as const;

const ACCENT_OPTIONS: Array<{ id: AccentChoice; label: string; swatch: string }> = [
  { id: 'mint', label: 'Mint (default)', swatch: '#34e0a8' },
  { id: 'blue', label: 'Blue', swatch: '#5ea9f2' },
  { id: 'violet', label: 'Violet', swatch: '#a586f5' },
  { id: 'amber', label: 'Amber', swatch: '#e8b34c' },
];

function AppearanceCard({
  theme,
  accent,
  onTheme,
  onAccent,
}: {
  theme: ThemeChoice;
  accent: AccentChoice;
  onTheme: (theme: ThemeChoice) => void;
  onAccent: (accent: AccentChoice) => void;
}) {
  return (
    <div className="card" id="settings-theme">
      <div className="card-head">
        <h3>
          <Palette size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Appearance
        </h3>
      </div>
      <div className="card-body col" style={{ gap: 13 }}>
        <Field label="Theme">
          <div className="segmented">
            {(['dark', 'light', 'system'] as ThemeChoice[]).map((option) => (
              <button
                key={option}
                className={theme === option ? 'active' : ''}
                onClick={() => onTheme(option)}
              >
                {option === 'dark' ? 'Dark' : option === 'light' ? 'Light' : 'System'}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Accent color" hint="applies to buttons, highlights and links, in light and dark">
          <div className="accent-swatches">
            {ACCENT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`accent-swatch ${accent === option.id ? 'active' : ''}`}
                style={{ background: option.swatch }}
                onClick={() => onAccent(option.id)}
                title={option.label}
                aria-label={`Accent color: ${option.label}`}
                aria-pressed={accent === option.id}
              />
            ))}
          </div>
        </Field>
        <p className="tiny dim">
          Theme and accent apply immediately and are saved on this device. The light/dark choice is
          also sent to the server when you save settings.
        </p>
      </div>
    </div>
  );
}

function LanguageCard({
  language,
  onLanguage,
}: {
  language: LanguageChoice;
  onLanguage: (language: LanguageChoice) => void;
}) {
  return (
    <div className="card" id="settings-language">
      <div className="card-head">
        <h3>
          <Languages size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Language
        </h3>
      </div>
      <div className="card-body col" style={{ gap: 13 }}>
        <Field label="Language">
          <select
            className="select"
            value={language}
            onChange={(event) => onLanguage(event.target.value as LanguageChoice)}
          >
            <option value="en">English</option>
            <option value="pt">Português</option>
          </select>
        </Field>
        <p className="tiny dim">
          Changes the guidance text on the Overview page. Most of the interface is in English today
          — a full translation is not available yet.
        </p>
      </div>
    </div>
  );
}

const NOTIFICATION_ROWS: Array<{ kind: NotificationKind; title: string; description: string }> = [
  {
    kind: 'runCompletion',
    title: 'Run completion',
    description: 'Comparisons, orchestrations and agent runs that finish.',
  },
  { kind: 'errors', title: 'Errors', description: 'Failed generations, commands and other errors.' },
  { kind: 'approvals', title: 'Approvals', description: 'Tool runs waiting for your approval.' },
  {
    kind: 'activity',
    title: 'Activity',
    description: 'Confirmations such as saved settings and created items.',
  },
];

function NotificationsCard({
  prefs,
  onChange,
}: {
  prefs: NotificationPrefs;
  onChange: (prefs: NotificationPrefs) => void;
}) {
  return (
    <div className="card" id="settings-notifications">
      <div className="card-head">
        <h3>
          <Bell size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Notifications
        </h3>
      </div>
      <div className="card-body col" style={{ gap: 4 }}>
        {NOTIFICATION_ROWS.map((row) => (
          <label key={row.kind} className="settings-toggle-row">
            <span className="grow" style={{ minWidth: 0 }}>
              <span className="small strong" style={{ display: 'block' }}>
                {row.title}
              </span>
              <span className="tiny dim">{row.description}</span>
            </span>
            <input
              type="checkbox"
              checked={prefs[row.kind]}
              onChange={(event) => onChange({ ...prefs, [row.kind]: event.target.checked })}
              aria-label={row.title}
            />
          </label>
        ))}
        <p className="tiny dim" style={{ marginTop: 8 }}>
          Notifications appear as pop-up toasts while you work. Turn a type off to hide those
          pop-ups; errors and approval notices still appear inline on the page where they happened.
        </p>
      </div>
    </div>
  );
}

/**
 * How agents behave as a team and how they use the terminal. These are real
 * server settings: they are injected into every agent run's system prompt.
 * The team-instructions editor shows the built-in rules when nothing custom
 * was saved; saving an empty field restores the built-in rules.
 */
function AgentBehaviorCard({
  teamInstructions,
  terminalThinkingEnabled,
  terminalThinkingRequireInvestigation,
  onTeamInstructions,
  onTerminalThinkingEnabled,
  onTerminalThinkingRequireInvestigation,
}: {
  teamInstructions: string;
  terminalThinkingEnabled: boolean;
  terminalThinkingRequireInvestigation: boolean;
  onTeamInstructions: (value: string) => void;
  onTerminalThinkingEnabled: (value: boolean) => void;
  onTerminalThinkingRequireInvestigation: (value: boolean) => void;
}) {
  return (
    <div className="card" id="settings-agents">
      <div className="card-head">
        <h3>
          <BrainCircuit size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Agent behavior
        </h3>
        <Badge tone={terminalThinkingEnabled ? 'accent' : 'neutral'}>
          {terminalThinkingEnabled ? 'thinking loop on' : 'thinking loop off'}
        </Badge>
      </div>
      <div className="card-body col" style={{ gap: 13 }}>
        <Field
          label="Team instructions"
          hint="rules for agents working together — role boundaries, turn-taking, no redundant corrections, no silent overwrites"
        >
          <textarea
            className="textarea"
            rows={9}
            value={teamInstructions}
            onChange={(event) => onTeamInstructions(event.target.value)}
            aria-label="Team instructions"
          />
        </Field>
        <div className="row" style={{ gap: 8 }}>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => onTeamInstructions(DEFAULT_TEAM_INSTRUCTIONS)}
          >
            Reset to default rules
          </button>
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onClick={() => onTeamInstructions('')}
            title="Clearing the field restores the built-in rules on the next load"
          >
            Clear (use built-in rules)
          </button>
        </div>
        <div className="divider" />
        <label className="settings-toggle-row">
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="small strong" style={{ display: 'block' }}>
              Terminal thinking loop
            </span>
            <span className="tiny dim">
              When an agent uses the terminal it must think first, run the command, then reflect
              on the output before the next step — never emit code without thinking.
            </span>
          </span>
          <input
            type="checkbox"
            checked={terminalThinkingEnabled}
            onChange={(event) => onTerminalThinkingEnabled(event.target.checked)}
            aria-label="Terminal thinking loop"
          />
        </label>
        <label className="settings-toggle-row">
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="small strong" style={{ display: 'block' }}>
              Require investigation before coding
            </span>
            <span className="tiny dim">
              Forbids writing or modifying code until the agent has gathered evidence: read the
              relevant files, check the current state, run diagnostics first.
            </span>
          </span>
          <input
            type="checkbox"
            checked={terminalThinkingRequireInvestigation}
            disabled={!terminalThinkingEnabled}
            onChange={(event) => onTerminalThinkingRequireInvestigation(event.target.checked)}
            aria-label="Require investigation before coding"
          />
        </label>
        <p className="tiny dim">
          These settings change what agents are told in their system prompt. They steer the model
          but cannot force it to reason — terminal commands still need your approval when the tool
          requires it.
        </p>
      </div>
    </div>
  );
}

/**
 * Appearance, language and notifications live on this device, so they are
 * editable without a server — unlike the server settings below.
 */
function LocalPreferences() {
  const [theme, setTheme] = useState<ThemeChoice>(() => getStoredTheme() ?? 'light');
  const [accent, setAccent] = useState<AccentChoice>(() => getStoredAccent() ?? 'mint');
  const [language, setLanguage] = useState<LanguageChoice>(() => getStoredLanguage() ?? 'en');
  const [notifications, setNotifications] = useState<NotificationPrefs>(() => getStoredNotifications());
  return (
    <div className="col" style={{ gap: 16 }}>
      <AppearanceCard
        theme={theme}
        accent={accent}
        onTheme={(next) => {
          setTheme(next);
          applyThemeChoice(next, accent);
        }}
        onAccent={(next) => {
          setAccent(next);
          storeAccent(next);
        }}
      />
      <LanguageCard
        language={language}
        onLanguage={(next) => {
          setLanguage(next);
          storeLanguage(next);
        }}
      />
      <NotificationsCard
        prefs={notifications}
        onChange={(next) => {
          setNotifications(next);
          storeNotifications(next);
        }}
      />
    </div>
  );
}

export function Settings() {
  const { user, refresh, serverConnected, socialProfile, logout } = useAuth();
  const { models, services } = usePlatform();
  const { push } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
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
  const [activeCategory, setActiveCategory] = useState<string>('general');

  // Hash-driven sections (spec 6.12): /settings#account and
  // /settings#workspace open dedicated views; no hash = categories.
  const section = location.hash === '#account' ? 'account' : location.hash === '#workspace' ? 'workspace' : 'settings';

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
        accent: getStoredAccent() ?? 'mint',
        language: getStoredLanguage() ?? 'en',
        notifications: getStoredNotifications(),
        defaultModelRecordId: settings.defaultModelRecordId ?? '',
        webSearchKind: settings.webSearch.kind,
        webSearchUrl: settings.webSearch.url,
        webSearchKey: '',
        retentionDays: String(settings.retentionDays),
        teamInstructions: settings.teamInstructions || DEFAULT_TEAM_INSTRUCTIONS,
        terminalThinkingEnabled: settings.terminalThinking.enabled,
        terminalThinkingRequireInvestigation: settings.terminalThinking.requireInvestigation,
      });
      setKeys(keyList);
      applyThemeChoice(settings.theme, getStoredAccent() ?? 'mint');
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

  // Deep links (e.g. the narrow-screen service-status badge → /settings#runtime)
  // land on the Runtime services card once it exists.
  useEffect(() => {
    if (loading || !form) return;
    if (location.hash !== '#runtime') return;
    setActiveCategory('runtime');
    window.requestAnimationFrame(() => {
      document.getElementById('settings-runtime')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, [loading, form, location.hash]);

  useEffect(() => {
    if (!form || form.theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const handler = () => applyThemeChoice('system', form.accent);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [form?.theme, form?.accent]);

  // Toasts this page emits, gated by the notification preferences.
  const notify = (
    kind: NotificationKind,
    toastKind: 'success' | 'info' | 'error',
    title: string,
    message?: string,
  ) => {
    if (shouldNotify(kind)) push(toastKind, title, message);
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        theme: form.theme,
        defaultModelRecordId: form.defaultModelRecordId || null,
        retentionDays: Number(form.retentionDays) || 30,
        teamInstructions: form.teamInstructions,
        terminalThinking: {
          enabled: form.terminalThinkingEnabled,
          requireInvestigation: form.terminalThinkingRequireInvestigation,
        },
        webSearch: {
          kind: form.webSearchKind,
          url: form.webSearchUrl || undefined,
          ...(form.webSearchKey ? { apiKey: form.webSearchKey } : {}),
        },
      };
      const updated = await api<SettingsView>('/settings', { method: 'PUT', body });
      applyThemeChoice(updated.theme, form.accent);
      setForm((current) =>
        current
          ? {
              ...current,
              webSearchKey: '',
              webSearchUrl: updated.webSearch.url,
              webSearchKind: updated.webSearch.kind,
              teamInstructions: updated.teamInstructions || DEFAULT_TEAM_INSTRUCTIONS,
              terminalThinkingEnabled: updated.terminalThinking.enabled,
              terminalThinkingRequireInvestigation: updated.terminalThinking.requireInvestigation,
            }
          : current,
      );
      notify('activity', 'success', 'Settings saved');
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
      notify('activity', 'success', 'API key created', 'Copy it now — it is shown once');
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
      notify('activity', 'success', 'API key revoked');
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
      notify('activity', 'success', 'GitHub disconnected');
    } catch (caught) {
      setError(caught);
    } finally {
      setUnlinkingGithub(false);
    }
  };

  const scrollToCategory = (id: string) => {
    setActiveCategory(id);
    window.requestAnimationFrame(() => {
      document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // Without a server there is no settings API to load, but appearance,
  // language and notifications live on this device and stay editable.
  if (!serverConnected) {
    return (
      <>
        <PageHead
          eyebrow="Management · Settings"
          title="Workspace settings"
          description="Appearance, language and notifications are saved on this device. Connect a server below to change the server settings."
        />
        <LocalPreferences />
        <div style={{ marginTop: 16 }}>
          <ServerConnect />
        </div>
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

  const saveButton = (
    <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>
      {saving ? <span className="spinner" /> : 'Save settings'}
    </button>
  );

  const accountCard = (
    <div className="card">
      <div className="card-head">
        <h3>
          <UserRound size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Profile
        </h3>
        <Badge tone="violet">{user?.role ?? 'user'}</Badge>
      </div>
      <div className="card-body col" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 10, alignItems: 'center', marginBottom: 4 }}>
          <UserAvatar name={user?.name ?? 'HH'} photoUrl={socialProfile?.photoUrl} size={40} />
          <div>
            <div className="small" style={{ fontWeight: 650 }}>{user?.name}</div>
            <div className="tiny dim mono">{user?.email}</div>
          </div>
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
          <span>Signed in with</span>
          <span>{socialProfile ? socialProfile.providerLabel : 'email and password'}</span>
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
      </div>
    </div>
  );

  const apiKeysCard = (
    <div className="card" id="settings-apikeys">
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
  );

  // Derived from the live service list: the badge used to say "live"
  // unconditionally, even with a service down.
  const runtimeAllOk = services ? Object.values(services.services).every((status) => status.ok) : null;

  const runtimeCard = (
    <div className="card" id="settings-runtime">
      <div className="card-head">
        <h3>
          <Server size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Runtime services
        </h3>
        <Badge tone={runtimeAllOk === null ? 'neutral' : runtimeAllOk ? 'ok' : 'warn'} dot>
          {runtimeAllOk === null ? 'unknown' : runtimeAllOk ? 'live' : 'degraded'}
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
  );

  const architectureCard = (
    <div className="card" id="settings-security">
      <div className="card-head">
        <h3>
          <Cpu size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Architecture & security
        </h3>
        <Badge tone="accent">polyglot</Badge>
      </div>
      {/* Advanced detail, collapsed by default: most people never need it. */}
      <details className="settings-details">
        <summary>What runs where — and how secrets are handled</summary>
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
          <div className="row" style={{ gap: 6 }}>
            <ShieldCheck size={12} style={{ color: 'var(--ok)' }} />
            <span className="tiny muted">
              Sessions use signed bearer tokens. Provider keys are encrypted at rest and only decrypted
              inside the API process when a request is made.
            </span>
          </div>
        </div>
      </details>
    </div>
  );

  /* ------------------------- Account section ------------------------- */
  if (section === 'account') {
    return (
      <>
        <PageHead
          eyebrow="Management · Account"
          title="Your account"
          description="Profile, sign-in state and linked accounts. Account security follows the server: sessions are signed bearer tokens and provider credentials are never returned to the browser."
        />
        <Link to="/settings" className="infra-back-link">
          <ArrowLeft size={13} /> Back to settings
        </Link>
        {error && (
          <div style={{ marginBottom: 14 }}>
            <ErrorBanner error={error} onRetry={() => void load()} />
          </div>
        )}
        <div className="grid grid-2">
          <div className="col" style={{ gap: 16 }}>
            {accountCard}
            <div className="card card-pad">
              <div className="row" style={{ gap: 8 }}>
                <ShieldCheck size={15} style={{ color: 'var(--ok)' }} />
                <span className="strong small">Sessions</span>
              </div>
              <p className="tiny muted mt-8">
                This server does not expose a session list, so active sessions cannot be shown or revoked
                individually here. Signing out ends this browser&apos;s session immediately.
              </p>
              <button className="btn mt-8" onClick={() => logout()}>
                <LogOut size={13} /> Sign out
              </button>
            </div>
          </div>
          <div className="col" style={{ gap: 16 }}>
            {apiKeysCard}
            <div className="infra-note">
              API keys authenticate scripts and automations against this server. A key is shown only once,
              at creation; afterwards only its prefix and last use are visible. Revoking a key takes effect
              immediately.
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

  /* ------------------------ Workspace section ------------------------ */
  if (section === 'workspace') {
    return (
      <>
        <PageHead
          eyebrow="Management · Workspace"
          title="Workspace management"
          description="Identity, preferences and runtime of this HacingHub installation. The workspace is per server: changing the server below points this browser at a different installation."
          actions={saveButton}
        />
        <Link to="/settings" className="infra-back-link">
          <ArrowLeft size={13} /> Back to settings
        </Link>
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
                  <Server size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Workspace identity
                </h3>
                <Badge tone="ok" dot>connected</Badge>
              </div>
              <div className="card-body col" style={{ gap: 8 }}>
                <div className="kv">
                  <span>Server</span>
                  <span className="mono tiny">{getApiBase() || 'built-in (same origin)'}</span>
                </div>
                <div className="kv">
                  <span>Account</span>
                  <span>{user?.email}</span>
                </div>
                <div className="kv">
                  <span>Role</span>
                  <span>{user?.role ?? 'user'}</span>
                </div>
              </div>
            </div>
            <ServerConnect />
            <div className="card">
              <div className="card-head">
                <h3>
                  <SlidersHorizontal size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Workspace preferences
                </h3>
              </div>
              <div className="card-body col" style={{ gap: 13 }}>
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
                <Field label="Retention (days)" hint="1 – 3650 · how long usage and history data is kept">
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
          </div>
          <div className="col" style={{ gap: 16 }}>
            {runtimeCard}
            {architectureCard}
            <div className="infra-note">
              <strong>Members and roles.</strong> This server does not expose member or role management,
              so no member list is shown here. Access is governed by the server&apos;s own accounts; there
              is no shared-workspace invitation flow in this deployment.
            </div>
          </div>
        </div>
      </>
    );
  }

  /* --------------------------- Settings ------------------------------ */
  return (
    <>
      <PageHead
        eyebrow="Management · Settings"
        title="Workspace settings"
        description="Appearance, language, notifications, default model, web search integration, retention and API access. Provider credentials are encrypted with the instance key and never returned to the browser."
        actions={saveButton}
      />

      {error && (
        <div style={{ marginBottom: 14 }}>
          <ErrorBanner error={error} onRetry={() => void load()} />
        </div>
      )}

      <div className="infra-settings">
        <nav className="infra-settings-nav" aria-label="Settings categories">
          <span className="infra-nav-label">Settings</span>
          {CATEGORIES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={activeCategory === id ? 'active' : ''}
              onClick={() => scrollToCategory(id)}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
          <span className="infra-nav-label">Management</span>
          <button type="button" onClick={() => navigate('/settings#account')}>
            <UserRound size={14} /> Account
          </button>
          <button type="button" onClick={() => navigate('/settings#workspace')}>
            <Server size={14} /> Workspace
          </button>
        </nav>

        <select
          className="select settings-mobile-picker"
          aria-label="Settings category"
          value={activeCategory}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'account' || value === 'workspace') navigate(`/settings#${value}`);
            else scrollToCategory(value);
          }}
        >
          <optgroup label="Settings">
            {CATEGORIES.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Management">
            <option value="account">Account</option>
            <option value="workspace">Workspace</option>
          </optgroup>
        </select>

        <div className="col" style={{ gap: 16 }}>
          <div className={`settings-pane ${activeCategory === 'general' ? 'is-active' : ''}`}>
            <div className="card" id="settings-general">
              <div className="card-head">
                <h3>
                  <SlidersHorizontal size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> General
                </h3>
              </div>
              <div className="card-body col" style={{ gap: 13 }}>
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
          </div>

          <div className={`settings-pane ${activeCategory === 'theme' ? 'is-active' : ''}`}>
            <AppearanceCard
              theme={form.theme}
              accent={form.accent}
              onTheme={(next) => {
                setForm({ ...form, theme: next });
                applyThemeChoice(next, form.accent);
              }}
              onAccent={(next) => {
                setForm({ ...form, accent: next });
                storeAccent(next);
              }}
            />
          </div>

          <div className={`settings-pane ${activeCategory === 'language' ? 'is-active' : ''}`}>
            <LanguageCard
              language={form.language}
              onLanguage={(next) => {
                setForm({ ...form, language: next });
                storeLanguage(next);
              }}
            />
          </div>

          <div className={`settings-pane ${activeCategory === 'notifications' ? 'is-active' : ''}`}>
            <NotificationsCard
              prefs={form.notifications}
              onChange={(next) => {
                setForm({ ...form, notifications: next });
                storeNotifications(next);
              }}
            />
          </div>

          <div className={`settings-pane ${activeCategory === 'agents' ? 'is-active' : ''}`}>
            <AgentBehaviorCard
              teamInstructions={form.teamInstructions}
              terminalThinkingEnabled={form.terminalThinkingEnabled}
              terminalThinkingRequireInvestigation={form.terminalThinkingRequireInvestigation}
              onTeamInstructions={(value) => setForm({ ...form, teamInstructions: value })}
              onTerminalThinkingEnabled={(value) =>
                setForm({ ...form, terminalThinkingEnabled: value })
              }
              onTerminalThinkingRequireInvestigation={(value) =>
                setForm({ ...form, terminalThinkingRequireInvestigation: value })
              }
            />
          </div>

          <div className={`settings-pane ${activeCategory === 'websearch' ? 'is-active' : ''}`}>
            <div className="card" id="settings-websearch">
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
          </div>

          <div className={`settings-pane ${activeCategory === 'runtime' ? 'is-active' : ''}`}>
            {runtimeCard}
          </div>
          <div className={`settings-pane ${activeCategory === 'apikeys' ? 'is-active' : ''}`}>
            {apiKeysCard}
          </div>
          <div className={`settings-pane ${activeCategory === 'security' ? 'is-active' : ''}`}>
            {architectureCard}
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
