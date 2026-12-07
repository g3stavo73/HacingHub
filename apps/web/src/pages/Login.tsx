import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Boxes,
  Columns3,
  Cpu,
  Github,
  MessagesSquare,
  Plug,
  ShieldCheck,
  Sparkles,
  Workflow,
} from 'lucide-react';
import type { AuthProvidersView } from '@hacinghub/shared';
import { useAuth, useToast } from '../store';
import { ApiError, api, getApiBase, setApiBase } from '../api';
import { getGithubBinding, githubErrorMessage } from '../lib/github';

const FEATURES = [
  { icon: MessagesSquare, label: 'Multi-model conversations' },
  { icon: Columns3, label: 'Side-by-side comparisons' },
  { icon: Workflow, label: 'Multi-agent orchestration' },
  { icon: Boxes, label: 'Custom agent graph builder' },
  { icon: Plug, label: 'Extensible provider adapters' },
  { icon: ShieldCheck, label: 'Approval-gated tools' },
];

function cleanGithubErrorParam(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('github_error')) return;
  url.searchParams.delete('github_error');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

export function Login() {
  const standalone = __HACINGHUB_STANDALONE__;
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState(getApiBase());
  const [githubEnabled, setGithubEnabled] = useState(false);
  const { login, register } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  const refreshProviders = useCallback(async () => {
    try {
      const providers = await api<AuthProvidersView>('/auth/providers', { auth: false });
      setGithubEnabled(providers.github.enabled);
    } catch {
      setGithubEnabled(false);
    }
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('github_error');
    if (code) {
      setError(githubErrorMessage(code));
      cleanGithubErrorParam();
    }
  }, []);

  useEffect(() => {
    if (!standalone || getApiBase()) void refreshProviders();
  }, [standalone, refreshProviders]);

  const rememberServer = (): string | null => {
    const value = server.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/.+/i.test(value)) {
      setError('Enter the full http:// or https:// address of your HacingHub server.');
      return null;
    }
    setApiBase(value);
    return value;
  };

  const startGithub = async () => {
    setError(null);
    if (standalone && !rememberServer()) return;
    setBusy(true);
    try {
      const providers = await api<AuthProvidersView>('/auth/providers', { auth: false });
      if (!providers.github.enabled) {
        setGithubEnabled(false);
        setError('GitHub sign-in is not configured on this server.');
        return;
      }
      const started = await api<{ url: string }>('/auth/github/start', {
        method: 'POST',
        body: { redirect: window.location.href, binding: getGithubBinding() },
        auth: false,
      });
      window.location.assign(started.url);
    } catch (caught) {
      const message =
        caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : 'Request failed';
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (standalone && !rememberServer()) return;
    setBusy(true);
    try {
      if (mode === 'login') await login(email, password);
      else await register(name, email, password);
      push('success', mode === 'login' ? 'Welcome back' : 'Workspace created');
      navigate('/');
    } catch (caught) {
      const message =
        caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : 'Request failed';
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="row" style={{ gap: 11 }}>
          <div className="brand-mark">HH</div>
          <div>
            <div className="brand-name">HacingHub</div>
            <div className="brand-sub">Multi-model AI control room</div>
          </div>
        </div>
        <div>
          <div className="eyebrow">Connect · Compare · Coordinate · Compose</div>
          <h1>
            Operate every model.
            <br />
            Coordinate <span>every agent.</span>
          </h1>
          <p>
            One platform for independent conversations, model comparisons, multi-agent orchestration,
            provider integrations and fully custom agent architectures.
          </p>
          <div className="login-features">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div className="login-feature" key={feature.label}>
                  <Icon />
                  {feature.label}
                </div>
              );
            })}
          </div>
        </div>
        <div className="row tiny dim" style={{ gap: 8 }}>
          <Cpu size={13} /> React 19.3.1 · ASP.NET web host · Python evaluation worker · PHP provider gateway · .NET policy engine
        </div>
      </div>

      <div className="login-panel">
        <div className="login-card">
          <div className="eyebrow">
            <Sparkles size={12} style={{ display: 'inline', marginRight: 4 }} />
            {mode === 'login' ? 'Sign in' : 'Create workspace'}
          </div>
          <h2>{mode === 'login' ? 'Enter the control room' : 'Start your HacingHub workspace'}</h2>
          <p className="sub">
            {mode === 'login'
              ? 'Use the account you created on this instance.'
              : 'Accounts and data stay inside this HacingHub deployment. Use a password of at least 10 characters.'}
          </p>
          {githubEnabled && (
            <>
              <button
                type="button"
                className="btn btn-lg"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => void startGithub()}
                disabled={busy}
              >
                <Github size={16} /> Continue with GitHub
              </button>
              <div className="row" style={{ gap: 10, margin: '16px 0' }}>
                <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                <span className="tiny dim">or use a password</span>
                <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
              </div>
            </>
          )}
          <form onSubmit={submit} className="col" style={{ gap: 13 }}>
            {standalone && (
              <div className="field">
                <label>HacingHub server</label>
                <input
                  className="input"
                  type="url"
                  value={server}
                  onChange={(event) => setServer(event.target.value)}
                  onBlur={() => {
                    const value = server.trim().replace(/\/+$/, '');
                    if (/^https?:\/\/.+/i.test(value)) {
                      setApiBase(value);
                      void refreshProviders();
                    }
                  }}
                  placeholder="https://hub.example.com"
                  required
                  autoComplete="url"
                />
                <div className="tiny dim" style={{ marginTop: 6 }}>
                  This standalone build connects to a HacingHub API you control. Enter its origin; the app calls /api.
                </div>
              </div>
            )}
            {mode === 'register' && (
              <div className="field">
                <label>Name</label>
                <input
                  className="input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ada Lovelace"
                  required
                  maxLength={80}
                  autoComplete="name"
                />
              </div>
            )}
            <div className="field">
              <label>Email</label>
              <input
                className="input"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
                autoComplete="email"
              />
            </div>
            <div className="field">
              <label>Password</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === 'register' ? 'At least 10 characters' : 'Your password'}
                required
                minLength={mode === 'register' ? 10 : 1}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>
            {error && <div className="error-text">{error}</div>}
            <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
              {busy ? <span className="spinner" /> : mode === 'login' ? 'Sign in' : 'Create workspace'}
            </button>
          </form>
          <div className="login-switch">
            {mode === 'login' ? 'New to this instance?' : 'Already have an account?'}{' '}
            <button
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
            >
              {mode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
