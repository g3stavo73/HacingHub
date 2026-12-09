import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Boxes,
  Building2,
  ChevronRight,
  Code2,
  Command,
  Ellipsis,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  PanelLeft,
  Plug,
  Plus,
  Search,
  Settings,
  Sun,
  Swords,
  TerminalSquare,
  UserRound,
  Workflow,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth, usePlatform, useToast } from '../store';
import type { PlatformServices } from '../store';
import { applyThemeChoice, getStoredAccent, getStoredTheme, resolveTheme } from '../lib/theme';
import { initials, timeAgo } from '../lib/format';
import { CommandPalette } from './CommandPalette';
import { KeyboardShortcuts } from './KeyboardShortcuts';
import { Dropdown, UserAvatar } from './ui';

interface NavItemDef {
  to: string;
  hash?: string;
  label: string;
  icon: typeof LayoutDashboard;
}

/** Primary navigation stays focused on recurring work. Secondary
    destinations live in the "More" menu next to the profile picture. */
const NAV_GROUPS: Array<{ label: string; items: NavItemDef[] }> = [
  {
    label: 'Create',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard },
      { to: '/chat', label: 'Multi-chat', icon: MessagesSquare },
      { to: '/compare', label: 'Arena', icon: Swords },
      { to: '/orchestrate', label: 'Orchestration', icon: Workflow },
      { to: '/systems', label: 'Agent Systems', icon: Boxes },
    ],
  },
  {
    label: 'Operate',
    items: [
      { to: '/providers', label: 'Providers', icon: Plug },
      { to: '/tools', label: 'Agent Tools', icon: Wrench },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const SECTION_LABELS: Array<[RegExp, string, string]> = [
  [/^\/$/, 'Create', 'Overview'],
  [/^\/chat/, 'Create', 'Multi-chat'],
  [/^\/compare/, 'Create', 'Arena'],
  [/^\/orchestrate/, 'Create', 'Orchestration'],
  [/^\/systems/, 'Create', 'Agent Systems'],
  [/^\/providers/, 'Operate', 'Providers'],
  [/^\/tools/, 'Operate', 'Agent Tools'],
  [/^\/terminal/, 'Operate', 'Terminal'],
  [/^\/ide/, 'Operate', 'IDE'],
  [/^\/usage/, 'Operate', 'Usage'],
  [/^\/settings/, 'Operate', 'Settings'],
];

function sectionFor(pathname: string, hash: string): { group: string; section: string } {
  if (pathname.startsWith('/settings')) {
    if (hash === '#account') return { group: 'Operate', section: 'Account' };
    if (hash === '#workspace') return { group: 'Operate', section: 'Workspace' };
  }
  for (const [pattern, group, section] of SECTION_LABELS) {
    if (pattern.test(pathname)) return { group, section };
  }
  return { group: 'Workspace', section: 'Overview' };
}

function isNavActive(item: NavItemDef, pathname: string, hash: string): boolean {
  if (item.hash) return pathname === item.to && hash === item.hash;
  if (item.to === '/') return pathname === '/';
  if (item.to === '/settings') {
    return pathname.startsWith('/settings') && hash !== '#account' && hash !== '#workspace';
  }
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

type ServiceEntry = readonly [label: string, status: { ok: boolean; detail: string }];

/** The four services the topbar cluster tracks. (PlatformServices also
    carries eventBus; the cluster has never shown it, so the badge matches
    the cluster rather than disagreeing with it.) */
function serviceEntries(services: PlatformServices | null): ServiceEntry[] | null {
  if (!services) return null;
  return [
    ['API', services.services.api],
    ['DB', services.services.database],
    ['Worker', services.services.aiWorker],
    ['Policy', services.services.policyEngine],
  ];
}

function ServiceCluster() {
  const { services } = usePlatform();
  const entries = serviceEntries(services);
  if (!entries) {
    return (
      <span className="badge badge-warn" title="Service status unavailable">
        <span className="dot" /> status unknown
      </span>
    );
  }
  return (
    <div className="service-cluster">
      {entries.map(([label, status]) => (
        <span
          key={label}
          className={`service-dot ${status.ok ? 'ok' : 'down'}`}
          title={`${label}: ${status.detail}`}
        >
          <span className="dot" />
          {label}
        </span>
      ))}
    </div>
  );
}

/** Compact worst-status badge for narrow screens (≤1040px). The full
    cluster is hidden there, so this single dot keeps service status
    visible in the topbar and links to Settings → Runtime services.
    Note: Settings does not scroll to the Runtime card from the #runtime
    hash yet — the link lands on Settings, where the "Runtime services"
    category button is one tap away. */
function ServiceStatusBadge() {
  const { services } = usePlatform();
  const entries = serviceEntries(services);
  const down = entries?.filter(([, status]) => !status.ok) ?? [];
  const tone = !entries ? 'unknown' : down.length > 0 ? 'down' : 'ok';
  const label = !entries
    ? 'Service status unknown'
    : down.length > 0
      ? `${down.map(([name]) => name).join(', ')} down`
      : 'All services live';
  const title = entries
    ? `${entries.map(([name, status]) => `${name}: ${status.detail}`).join('\n')}\nOpen Runtime services in Settings`
    : 'Service status unavailable — open Runtime services in Settings';
  return (
    <NavLink
      to={{ pathname: '/settings', hash: '#runtime' }}
      className={`service-status-compact ${tone}`}
      title={title}
      aria-label={`${label} — open Runtime services in Settings`}
    >
      <span className="dot" aria-hidden="true" />
    </NavLink>
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

const SIDEBAR_COLLAPSED_KEY = 'hh-sidebar-collapsed';
/** Conversations newer than this count as "Recent"; older ones go under "Older". */
const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function Layout() {
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => window.localStorage?.getItem(SIDEBAR_COLLAPSED_KEY) === '1',
  );
  // Resolved theme shown by the sidebar toggle. It tracks the applied
  // theme (not just this component's clicks): a MutationObserver picks up
  // changes made from Settings or the login page.
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() =>
    resolveTheme(getStoredTheme() ?? 'light'),
  );

  useEffect(() => {
    const sync = () => {
      setResolvedTheme(
        document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      );
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const toggleTheme = () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    applyThemeChoice(next, getStoredAccent() ?? 'mint');
    setResolvedTheme(next);
  };
  const { user, socialProfile, logout } = useAuth();
  const { services, stats } = usePlatform();
  const { toasts, dismiss } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  // Social-only session (no server yet): fall back to the Firebase account.
  const displayName = user?.name ?? socialProfile?.displayName ?? 'Operator';
  const displayEmail = user?.email ?? socialProfile?.email ?? '';
  const allRecent = stats?.recentConversations ?? [];
  const cutoff = Date.now() - RECENT_WINDOW_MS;
  const fresh = allRecent.filter((conversation) => {
    const updated = Date.parse(conversation.updated_at);
    return Number.isNaN(updated) || updated >= cutoff;
  });
  const stale = allRecent.filter((conversation) => {
    const updated = Date.parse(conversation.updated_at);
    return !Number.isNaN(updated) && updated < cutoff;
  });
  const recent = fresh.slice(0, 3);
  const older = [...fresh.slice(3), ...stale].slice(0, 5);
  const { group: crumbGroup, section: crumbSection } = sectionFor(location.pathname, location.hash);
  const moreActive = ['/ide', '/terminal', '/usage'].some((path) => location.pathname.startsWith(path));

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      window.localStorage?.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      return next;
    });
  };

  const renderNavItem = (item: NavItemDef) => {
    const Icon = item.icon;
    const active = isNavActive(item, location.pathname, location.hash);
    return (
      <NavLink
        key={`${item.to}${item.hash ?? ''}`}
        to={item.hash ? { pathname: item.to, hash: item.hash } : item.to}
        className={`nav-item ${active ? 'active' : ''}`}
        aria-current={active ? 'page' : undefined}
      >
        <Icon />
        <span>{item.label}</span>
      </NavLink>
    );
  };

  const renderRecentItem = (conversation: { id: string; title: string; updated_at: string }) => (
    <NavLink
      key={conversation.id}
      to={`/chat?c=${conversation.id}`}
      className="nav-item nav-recent-item"
      title={`${conversation.title} · ${timeAgo(conversation.updated_at)}`}
    >
      <MessagesSquare />
      <span className="truncate">{conversation.title}</span>
    </NavLink>
  );

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((current) => !current);
        return;
      }
      if (event.key === '?' && !isEditableTarget(event.target)) {
        event.preventDefault();
        setShortcutsOpen((current) => !current);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <div className={`app-shell ${collapsed ? 'collapsed' : ''}`}>
      <div className={`sidebar-scrim ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Primary">
        <div className="brand">
          {/* 0.6.0: home lives on the logo — there is no Overview nav item. */}
          <NavLink to="/" style={{ display: 'contents' }} title="Home" aria-label="HacingHub home">
            <img
              className="brand-mark brand-logo"
              src={`${import.meta.env.BASE_URL}hacinghub-logo.webp`}
              alt="HacingHub"
            />
            <div className="grow">
              <div className="brand-name">HacingHub</div>
            </div>
          </NavLink>
          <button className="icon-btn mobile-only" onClick={() => setOpen(false)} aria-label="Close navigation">
            <X />
          </button>
        </div>

        <button className="workspace-switcher" onClick={() => setPaletteOpen(true)} title="Switch workspace (⌘K)">
          <span className="workspace-avatar">{initials(user?.name ?? 'HH')}</span>
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="workspace-name">Personal workspace</span>
            <span className="workspace-sub">Models · agents · tools</span>
          </span>
          <Command size={14} />
        </button>

        <NavLink to="/chat?new=1" className="btn btn-primary new-chat-btn" title="Start a new conversation">
          <Plus size={15} />
          <span>New chat</span>
        </NavLink>

        <nav className="side-nav">
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map((item) => renderNavItem(item))}
            </div>
          ))}
          {recent.length > 0 && (
            <div className="nav-group">
              <div className="nav-label">Recent</div>
              {recent.map(renderRecentItem)}
            </div>
          )}
          {older.length > 0 && (
            <div className="nav-group">
              <div className="nav-label">Older</div>
              {older.map(renderRecentItem)}
            </div>
          )}
        </nav>

        <div className="sidebar-foot">
          <button
            type="button"
            className="theme-toggle"
            onClick={toggleTheme}
            title="Alternar entre tema claro e escuro"
            aria-label={`Tema atual: ${resolvedTheme === 'dark' ? 'escuro' : 'claro'}. Ativar tema ${resolvedTheme === 'dark' ? 'claro' : 'escuro'}.`}
          >
            {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            <span>Tema: {resolvedTheme === 'dark' ? 'Escuro' : 'Claro'}</span>
          </button>
          {/* Version only: live service status lives in the topbar
              (compact dots, every page) and in detail on Settings →
              Runtime services. Duplicating the service list here made
              three status surfaces saying the same thing. */}
          <div className="runtime-card">
            <div className="row-between">
              <span className="runtime-title">Runtime</span>
              <a
                className="tiny mono accent-text"
                href="https://github.com/g3stavo73/HacingHub/releases"
                target="_blank"
                rel="noreferrer noopener"
                title="Open HacingHub releases"
              >
                v{services?.version ?? __HACINGHUB_VERSION__}
              </a>
            </div>
          </div>
          <div className="divider" style={{ margin: '2px 0' }} />
          <div className="row sidebar-user" style={{ gap: 9 }}>
            <NavLink
              to={{ pathname: '/settings', hash: '#account' }}
              className="sidebar-user-link"
              title="Account settings"
            >
              <UserAvatar name={displayName} photoUrl={socialProfile?.photoUrl} size={28} />
              <div className="grow sidebar-user-meta" style={{ minWidth: 0 }}>
                <div className="small truncate strong">{displayName}</div>
                <div className="tiny dim truncate">{displayEmail}</div>
              </div>
            </NavLink>
            <button
              className="icon-btn sidebar-logout"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              <LogOut />
            </button>
          </div>
          <a
            className="sidebar-gh-link"
            href="https://github.com/g3stavo73/HacingHub"
            target="_blank"
            rel="noreferrer noopener"
            title="HacingHub on GitHub"
          >
            HacingHub on GitHub
          </a>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="row" style={{ gap: 10, minWidth: 0 }}>
            <button className="icon-btn mobile-only" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu />
            </button>
            <button
              className="icon-btn desktop-only"
              onClick={toggleCollapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
            >
              <PanelLeft />
            </button>
            <nav className="crumbs" aria-label="Breadcrumb">
              <span>HacingHub</span>
              <ChevronRight size={12} className="crumb-sep" aria-hidden="true" />
              <span className="crumb-group">{crumbGroup}</span>
              <ChevronRight size={12} className="crumb-sep" aria-hidden="true" />
              <strong>{crumbSection}</strong>
            </nav>
          </div>
          <div className="topbar-actions">
            <button className="command-trigger" onClick={() => setPaletteOpen(true)}>
              <Search size={14} />
              <span>Search or run a command</span>
              <kbd>⌘K</kbd>
            </button>
            <ServiceCluster />
            <ServiceStatusBadge />
            <Dropdown
              align="right"
              label="More options"
              trigger={
                <button
                  type="button"
                  className={`profile-more-trigger ${moreActive ? 'is-active' : ''}`}
                  aria-label="More options"
                  title="More options"
                  aria-current={moreActive ? 'page' : undefined}
                >
                  <UserAvatar name={displayName} photoUrl={socialProfile?.photoUrl} size={28} />
                  <span className="profile-more-label">More</span>
                  <Ellipsis size={15} />
                </button>
              }
              items={[
                { label: 'IDE', icon: <Code2 />, onSelect: () => navigate('/ide') },
                { label: 'Terminal', icon: <TerminalSquare />, onSelect: () => navigate('/terminal') },
                { label: 'Usage', icon: <BarChart3 />, onSelect: () => navigate('/usage') },
                {
                  label: 'Account settings',
                  icon: <UserRound />,
                  separatorBefore: true,
                  onSelect: () => navigate('/settings#account'),
                },
                { label: 'Workspace settings', icon: <Building2 />, onSelect: () => navigate('/settings#workspace') },
                {
                  label: 'Keyboard shortcuts',
                  icon: <HelpCircle />,
                  separatorBefore: true,
                  onSelect: () => setShortcutsOpen(true),
                },
                {
                  label: `Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`,
                  icon: resolvedTheme === 'dark' ? <Sun /> : <Moon />,
                  onSelect: toggleTheme,
                },
                {
                  label: 'Sign out',
                  icon: <LogOut />,
                  danger: true,
                  separatorBefore: true,
                  onSelect: () => {
                    logout();
                    navigate('/login');
                  },
                },
              ]}
            />
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onShortcuts={() => setShortcutsOpen(true)}
      />
      <KeyboardShortcuts open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <div className="toasts">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast ${toast.kind === 'error' ? 'error' : toast.kind === 'success' ? 'success' : ''}`}
            onClick={() => dismiss(toast.id)}
            role="status"
          >
            <div className="toast-title">{toast.title}</div>
            {toast.message && <div className="tiny muted">{toast.message}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
