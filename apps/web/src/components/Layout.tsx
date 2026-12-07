import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Boxes,
  Columns3,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Plug,
  Settings,
  Sparkles,
  Wrench,
  Workflow,
  X,
} from 'lucide-react';
import { useAuth, usePlatform, useToast } from '../store';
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
    label: 'Build',
    items: [
      { to: '/orchestrate', label: 'Orchestration', icon: Workflow },
      { to: '/systems', label: 'Customized', icon: Boxes },
      { to: '/tools', label: 'Tool ecosystem', icon: Wrench },
    ],
  },
  {
    label: 'Platform',
    items: [
      { to: '/providers', label: 'Providers', icon: Plug },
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
  if (pathname.startsWith('/tools')) return 'Tool ecosystem';
  if (pathname.startsWith('/providers')) return 'Providers';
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
  const entries: Array<[string, { ok: boolean; detail: string }]> = [
    ['API', services.services.api],
    ['DB', services.services.database],
    ['AI worker', services.services.aiWorker],
    ['Policy', services.services.policyEngine],
  ];
  return (
    <div className="row" style={{ gap: 5 }}>
      {entries.map(([label, status]) => (
        <span
          key={label}
          className={`badge ${status.ok ? 'badge-ok' : 'badge-danger'}`}
          title={`${label}: ${status.detail}`}
        >
          <span className="dot" /> {label}
        </span>
      ))}
    </div>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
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

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">HH</div>
          <div>
            <div className="brand-name">HacingHub</div>
            <div className="brand-sub">AI control room</div>
          </div>
          <button className="icon-btn mobile-only" style={{ marginLeft: 'auto' }} onClick={() => setOpen(false)}>
            <X />
          </button>
        </div>

        <nav className="col" style={{ gap: 18 }}>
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
          <div className="row-between">
            <span className="tiny dim">Platform</span>
            <span className="tiny mono" style={{ color: 'var(--accent)' }}>
              v{services?.version ?? '0.2.0'}
            </span>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {(services ? Object.entries(services.services) : []).map(([name, status]) => (
              <span
                key={name}
                className={`badge ${status.ok ? 'badge-ok' : 'badge-danger'}`}
                title={`${name}: ${status.detail}`}
              >
                <span className="dot" />
                {name.replace(/([A-Z])/g, ' $1').toLowerCase()}
              </span>
            ))}
          </div>
          <div className="divider" style={{ margin: '2px 0' }} />
          <div className="row" style={{ gap: 9 }}>
            <UserAvatar name={displayName} photoUrl={socialProfile?.photoUrl} size={28} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="small truncate" style={{ fontWeight: 620 }}>
                {displayName}
              </div>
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
          <div className="row" style={{ gap: 12 }}>
            <button className="icon-btn mobile-only" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu />
            </button>
            <div className="crumbs">
              <Sparkles size={13} style={{ color: 'var(--accent)' }} />
              <span>HacingHub</span>
              <span>/</span>
              <strong>{sectionFor(location.pathname)}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <ServiceCluster />
            <div className="row" style={{ gap: 8 }}>
              <UserAvatar name={displayName} photoUrl={socialProfile?.photoUrl} size={28} />
            </div>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>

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
