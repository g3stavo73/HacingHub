import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { SettingsView } from '@hacinghub/shared';
import { api } from './api';
import { AuthProvider, PlatformProvider, ToastProvider, useAuth } from './store';
import { applyThemeChoice, getStoredAccent, getStoredTheme } from './lib/theme';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { MultiChat } from './pages/MultiChat';
import { Comparison } from './pages/Comparison';
import { Orchestration } from './pages/Orchestration';
import { AgentSystems } from './pages/AgentSystems';
import { AgentSystemEditor } from './pages/AgentSystemEditor';
import { Providers } from './pages/Providers';
import { IDE } from './pages/IDE';
import { Terminal } from './pages/Terminal';
import { Tools } from './pages/Tools';
import { Usage } from './pages/Usage';
import { Settings } from './pages/Settings';
import { DownloadApp } from './pages/DownloadApp';
import { DownloadCli } from './pages/DownloadCli';

function Splash() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--bg)',
        position: 'relative',
        zIndex: 1,
      }}
    >
      <div className="col" style={{ alignItems: 'center', gap: 14 }}>
        <div className="brand-mark" style={{ width: 52, height: 52, fontSize: 19 }}>
          HH
        </div>
        <div className="brand-name" style={{ fontSize: 18 }}>
          HacingHub
        </div>
        <span className="spinner" />
        <span className="tiny dim">Connecting to the control room…</span>
      </div>
    </div>
  );
}

function ThemeSync() {
  const { user } = useAuth();
  // Reconciliation: an explicitly stored choice on this device wins, so a
  // theme picked on the login page is never wiped by the logged-out
  // default. When signed in, a stored local choice is pushed to the server
  // when it differs; only when no local choice exists does the server
  // theme (then 'light') apply, and it is remembered locally.
  useEffect(() => {
    const storedTheme = getStoredTheme();
    const storedAccent = getStoredAccent() ?? 'mint';
    if (storedTheme) {
      applyThemeChoice(storedTheme, storedAccent);
    } else {
      applyThemeChoice('light', storedAccent);
    }
    if (!user) return;
    let cancelled = false;
    void api<SettingsView>('/settings')
      .then((settings) => {
        if (cancelled) return;
        if (storedTheme) {
          if (settings.theme !== storedTheme) {
            void api<SettingsView>('/settings', {
              method: 'PUT',
              body: { theme: storedTheme },
            }).catch(() => undefined);
          }
          applyThemeChoice(storedTheme, storedAccent);
        } else {
          applyThemeChoice(settings.theme, storedAccent);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  // A 'system' choice follows the OS while the app is open.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const handler = () => {
      if (getStoredTheme() === 'system') {
        applyThemeChoice('system', getStoredAccent() ?? 'mint');
      }
    };
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);
  return null;
}

function Protected({ children }: { children: ReactNode }) {
  const { user, socialProfile, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Splash />;
  // A Firebase-only session (social sign-in without a server yet) is a
  // real login: it lands on home in the "no server connected yet" state
  // instead of bouncing back to /login.
  if (!user && !socialProfile) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, socialProfile, ready } = useAuth();
  if (!ready) return <Splash />;
  if (user || socialProfile) return <Navigate to="/" replace />;
  return <>{children}</>;
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('HacingHub UI error', error, info);
  }

  override render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
          <div className="card card-pad" style={{ maxWidth: 520 }}>
            <div className="eyebrow">Interface error</div>
            <h2 style={{ fontSize: 18 }}>Something broke while rendering this view</h2>
            <p className="small muted mt-8">{this.state.error.message}</p>
            <button className="btn btn-primary mt-16" onClick={() => window.location.reload()}>
              Reload HacingHub
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const Router = __HACINGHUB_STANDALONE__ ? HashRouter : BrowserRouter;
  return (
    <ErrorBoundary>
      <Router>
        <ToastProvider>
          <AuthProvider>
            <PlatformProvider>
              <ThemeSync />
              <Routes>
                <Route
                  path="/login"
                  element={
                    <PublicOnly>
                      <Login />
                    </PublicOnly>
                  }
                />
                <Route
                  element={
                    <Protected>
                      <Layout />
                    </Protected>
                  }
                >
                  <Route index element={<Dashboard />} />
                  <Route path="chat" element={<MultiChat />} />
                  <Route path="compare" element={<Comparison />} />
                  <Route path="orchestrate" element={<Orchestration />} />
                  <Route path="systems" element={<AgentSystems />} />
                  <Route path="systems/:id" element={<AgentSystemEditor />} />
                  <Route path="providers" element={<Providers />} />
                  {/* 0.6.0: /integrations is gone — Agent Tools owns it
                      now (Tools reads ?section=integrations). Old links
                      land there instead of a dead page. */}
                  <Route
                    path="integrations"
                    element={<Navigate to="/tools?section=integrations" replace />}
                  />
                  <Route path="ide" element={<IDE />} />
                  <Route path="terminal" element={<Terminal />} />
                  <Route path="tools" element={<Tools />} />
                  <Route path="usage" element={<Usage />} />
                  <Route path="download" element={<Navigate to="/download/app" replace />} />
                  <Route path="download/app" element={<DownloadApp />} />
                  <Route path="download/cli" element={<DownloadCli />} />
                  <Route path="settings" element={<Settings />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </PlatformProvider>
          </AuthProvider>
        </ToastProvider>
      </Router>
    </ErrorBoundary>
  );
}
