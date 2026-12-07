import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Blocks,
  Boxes,
  Columns3,
  Command,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Plug,
  Search,
  Settings,
  Sparkles,
  TerminalSquare,
  Wrench,
  Workflow,
  X,
} from 'lucide-react';
import { useAuth, usePlatform, useToast } from '../store';
import { initials } from '../lib/format';
import { CommandPalette } from './CommandPalette';
import { KeyboardShortcuts } from './KeyboardShortcuts';
import { UserAvatar } from './ui';

const NAV = [
  {
    label: 'Workspace',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/chat', label: 'Multi-chat', icon: MessagesSquare },
      { to: '/compare', label: 'Comparison', icon: Columns3 },
    ],
  },
  {
    label: 'Compose',
    items: [
      { to: '/orchestrate', label: 'Orchestration', icon: Workflow },
      { to: '/systems', label: 'Customized', icon: Boxes },
      { to: '/tools', label: 'Agent tools', icon: Wrench },
    ],
  },
  {
    label: 'Connect',
    items: [
      { to: '/providers', label: 'Providers', icon: Plug },
      { to: '/integrations', label: 'Integrations', icon: Blocks },
      { to: '/terminal', label: 'Terminal', icon: TerminalSquare },
    ],
  },
  {
    label: 'Platform',
    items: [
      { to: '/usage', label: 'Usage & cost', icon: BarChart3 },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

function sectionFor(pathname: string): string {
  if (pathname === '/') return 'Overview';
  if (pathname.startsWith('/chat')) return 'Multi-chat';
  if (pathname.startsWith('/compare')) return 'Comparison';
  if (pathname.startsWith('/orchestrate')) return 'Orchestration';
  if (pathname.startsWith('/systems')) return 'Customized';
  if (pathname.startsWith('/tools')) return 'Agent tools';
  if (pathname.startsWith('/providers')) return 'Providers';
  if (pathname.startsWith('/integrations')) return 'Integrations';
  if (pathname.startsWith('/terminal')) return 'Terminal';
  if (pathname.startsWith('/usage')) return 'Usage & cost';
  if (pathname.startsWith('/settings')) return 'Settings';
  return 'Workspace';
}

function ServiceCluster() {
  const { services } = usePlatform();
  if (!services) {
    return (
      <span className="badge badge-warn" title="Service status unavailable">
        <span className="dot" /> status unknown
      </span>
    );
  }
  const entries = [
    ['API', services.services.api],
    ['DB', services.services.database],
    ['Worker', services.services.aiWorker],
    ['Policy', services.services.policyEngine],
  ] as const;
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

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const { user, socialProfile, logout } = useAuth();
  const { services } = usePlatform();
  const { toasts, dismiss } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  // Social-only session (no server yet): fall back to the Firebase account.
  const displayName = user?.name ?? socialProfile?.displayName ?? 'Operator';
  const displayEmail = user?.email ?? socialProfile?.email ?? '';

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
    <div className="app-shell">
      <div className={`sidebar-scrim ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">HH</div>
          <div className="grow">
            <div className="brand-name">HacingHub</div>
            <div className="brand-sub">AI operating surface</div>
          </div>
          <button className="icon-btn mobile-only" onClick={() => setOpen(false)} aria-label="Close navigation">
            <X />
          </button>
        </div>

        <button className="workspace-switcher" onClick={() => setPaletteOpen(true)}>
          <span className="workspace-avatar">{initials(user?.name ?? 'HH')}</span>
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="workspace-name">Personal workspace</span>
            <span className="workspace-sub">Models · agents · tools</span>
          </span>
          <Command size={14} />
        </button>

        <nav className="side-nav">
          {NAV.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  >
                    <Icon />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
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
            <div className="runtime-services">
              {(services ? Object.entries(services.services) : []).map(([name, status]) => (
                <span
                  key={name}
                  className={`service-dot ${status.ok ? 'ok' : 'down'}`}
                  title={`${name}: ${status.detail}`}
                >
                  <span className="dot" />
                  {name.replace(/([A-Z])/g, ' $1').toLowerCase()}
                </span>
              ))}
              {!services && <span className="tiny dim">Connecting to services…</span>}
            </div>
          </div>
          <div className="divider" style={{ margin: '2px 0' }} />
          <div className="row" style={{ gap: 9 }}>
            <UserAvatar name={displayName} photoUrl={socialProfile?.photoUrl} size={28} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="small truncate strong">{displayName}</div>
              <div className="tiny dim truncate">{displayEmail}</div>
            </div>
            <button
              className="icon-btn"
              title="Sign out"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="row" style={{ gap: 10, minWidth: 0 }}>
            <button className="icon-btn mobile-only" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu />
            </button>
            <div className="crumbs">
              <Sparkles size={13} className="accent-text" />
              <span>HacingHub</span>
              <span>/</span>
              <strong>{sectionFor(location.pathname)}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <button className="command-trigger" onClick={() => setPaletteOpen(true)}>
              <Search size={14} />
              <span>Search or run a command</span>
              <kbd>⌘K</kbd>
            </button>
            <ServiceCluster />
            <button
              className="icon-btn"
              title="Keyboard shortcuts (?)"
              aria-label="Show keyboard shortcuts"
              onClick={() => setShortcutsOpen(true)}
            >
              <HelpCircle size={16} />
            </button>
            <UserAvatar name={displayName} photoUrl={socialProfile?.photoUrl} size={28} />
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
