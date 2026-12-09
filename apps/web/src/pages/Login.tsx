import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  type AuthProvider as FirebaseAuthProvider,
} from 'firebase/auth';
import {
  Boxes,
  BrainCircuit,
  Columns3,
  Cpu,
  Github,
  Link2,
  Lock,
  Mail,
  MessagesSquare,
  Moon,
  Plug,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Workflow,
} from 'lucide-react';
import type { AuthProvidersView } from '@hacinghub/shared';
import { useAuth, useToast } from '../store';
import { Input, Tabs } from '../components/ui';
import { ApiError, api, getApiBase, hasServer, setApiBase } from '../api';
import { getGithubBinding } from '../lib/github';
import { applyTheme, resolveTheme, type ThemeChoice } from '../lib/theme';
import {
  firebaseAuth,
  githubProvider,
  googleProvider,
  microsoftProvider,
} from '../firebase';

/** Brand marks for the social buttons (Google "G" and Microsoft tiles). */
function GoogleMark() {
  return (
    <svg className="brand-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg className="brand-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect width="11" height="11" fill="#f35325" />
      <rect x="13" width="11" height="11" fill="#81bc06" />
      <rect y="13" width="11" height="11" fill="#05a6f0" />
      <rect x="13" y="13" width="11" height="11" fill="#ffba08" />
    </svg>
  );
}

const SOCIAL_PROVIDERS: Array<{
  id: string;
  label: string;
  busyLabel: string;
  provider: FirebaseAuthProvider;
  icon: ReactNode;
}> = [
  {
    id: 'google',
    label: 'Continue with Google',
    busyLabel: 'Signing in with Google…',
    provider: googleProvider,
    icon: <GoogleMark />,
  },
  {
    id: 'microsoft',
    label: 'Continue with Microsoft',
    busyLabel: 'Signing in with Microsoft…',
    provider: microsoftProvider,
    icon: <MicrosoftMark />,
  },
  {
    id: 'github',
    label: 'Continue with GitHub',
    busyLabel: 'Signing in with GitHub…',
    provider: githubProvider,
    icon: <Github className="brand-icon" aria-hidden="true" />,
  },
];

/** Turn Firebase Auth (and API) errors into something a user can act on. */
function friendlySocialError(error: unknown): string {
  const code = (error as { code?: string }).code;
  switch (code) {
    case 'auth/account-exists-with-different-credential':
      return 'An account with this email already exists using another sign-in method. Sign in with that method first, then link this account.';
    case 'auth/popup-closed-by-user':
      return 'The sign-in window closed before finishing. Try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open. Close it and try again.';
    case 'auth/popup-blocked':
      return 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/operation-not-allowed':
      return 'This provider is not enabled in Firebase Authentication yet. Enable it in the Firebase console and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Firebase sign-in. Add it under Authentication > Settings > Authorized domains in the Firebase console.';
    case 'auth/network-request-failed':
      return 'Network failure while contacting the provider. Check your connection and try again.';
    case 'auth/user-disabled':
      return 'This account is disabled. Contact the administrator of this installation.';
    case 'auth/too-many-requests':
      return 'Too many attempts in a short time. Wait a few minutes and try again.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Invalid email or password. Check the details and try again.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in instead of creating another.';
    case 'auth/weak-password':
      return 'The password must be at least 10 characters.';
    default:
      if (error instanceof ApiError) return friendlyApiError(error.message);
      return error instanceof Error ? error.message : 'Could not complete sign-in. Try again.';
  }
}

/** Hugging Face sign-in errors returned by the API callback. */
function friendlyHuggingFaceError(code: string): string {
  switch (code) {
    case 'access_denied':
      return 'Hugging Face sign-in was cancelled.';
    case 'account_exists':
      return 'An account with this email already exists. Sign in and connect Hugging Face under Providers.';
    case 'email_unavailable':
      return 'Hugging Face did not return a verified email. Verify your email on Hugging Face and try again.';
    case 'not_configured':
      return 'Hugging Face sign-in is not configured on this server.';
    case 'missing_code':
      return 'Hugging Face did not return an authorization code. Try again.';
    case 'hf_denied':
      return 'Hugging Face refused the authorization.';
    default:
      return 'Could not complete Hugging Face sign-in. Try again.';
  }
}

/** Backend messages are in English; show the Portuguese equivalent. */
function friendlyApiError(message: string): string {
  switch (message) {
    case 'Invalid email or password':
      return 'Invalid email or password. Check the details and try again.';
    case 'Invalid Firebase ID token':
      return 'The provider session expired or is invalid. Sign in again.';
    case 'An account with that email already exists':
      return 'An account with this email already exists. Sign in instead of creating another.';
    default:
      return message;
  }
}

const FEATURES = [
  { icon: MessagesSquare, label: 'Multi-model conversations' },
  { icon: Columns3, label: 'Side-by-side arena' },
  { icon: Workflow, label: 'Multi-agent orchestration' },
  { icon: Boxes, label: 'Custom agent systems' },
  { icon: Plug, label: 'Provider adapters' },
  { icon: ShieldCheck, label: 'Approval-gated tools' },
];

export function Login() {
  const standalone = __HACINGHUB_STANDALONE__;
  const location = useLocation();
  // The landing page links Sign up to ./app/#/login?mode=register (HashRouter),
  // so the initial tab follows the hash query. Tab clicks still switch
  // locally; only a navigation that changes the query re-syncs the tab.
  const [mode, setMode] = useState<'login' | 'register'>(() =>
    new URLSearchParams(location.search).get('mode') === 'register' ? 'register' : 'login',
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [socialBusy, setSocialBusy] = useState<string | null>(null);
  const [hfEnabled, setHfEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [server, setServer] = useState(getApiBase());
  const { login, register, loginWithFirebase } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  // Login-page theme toggle. The stored choice lives in localStorage under
  // 'hacinghub.theme' (a ThemeChoice); a missing or invalid value means
  // 'light' here. ThemeSync in App.tsx forces light for signed-out users,
  // but it runs before this effect, so the stored choice wins on this page.
  const [loginTheme, setLoginTheme] = useState<'light' | 'dark'>('light');
  useEffect(() => {
    let stored: ThemeChoice = 'light';
    try {
      const raw = localStorage.getItem('hacinghub.theme');
      if (raw === 'dark' || raw === 'light' || raw === 'system') stored = raw;
    } catch {
      stored = 'light';
    }
    const resolved = resolveTheme(stored);
    setLoginTheme(resolved);
    applyTheme(stored);
  }, []);

  const toggleLoginTheme = () => {
    const next: 'light' | 'dark' = loginTheme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('hacinghub.theme', next);
    } catch {
      /* Storage unavailable: the theme still switches for this visit. */
    }
    setLoginTheme(next);
    applyTheme(next);
  };

  useEffect(() => {
    const next = new URLSearchParams(location.search).get('mode');
    if (next === 'register' || next === 'login') setMode(next);
  }, [location.search]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hfError = params.get('hf_error');
    if (hfError) {
      setError(friendlyHuggingFaceError(hfError));
      params.delete('hf_error');
      const query = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
    if (!hasServer()) return;
    let cancelled = false;
    void api<AuthProvidersView>('/auth/providers', { auth: false })
      .then((providers) => {
        if (!cancelled) setHfEnabled(providers.huggingface.enabled);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Complete a redirect-based social sign-in (used when the popup was
  // blocked or the browser does not support popups).
  useEffect(() => {
    let cancelled = false;
    void getRedirectResult(firebaseAuth)
      .then(async (result) => {
        if (!result || cancelled) return;
        setBusy(true);
        setStatus('Returning from the provider… finishing your sign-in.');
        try {
          const idToken = await result.user.getIdToken();
          const exchanged = await loginWithFirebase(idToken);
          if (!exchanged) {
            push('info', 'Social sign-in complete', 'You entered the browser demo. Connect your own server to use real models.');
          } else {
            push('success', 'Welcome back');
          }
          navigate('/');
        } catch (caught) {
          if (!cancelled) setError(friendlySocialError(caught));
        } finally {
          if (!cancelled) {
            setBusy(false);
            setStatus(null);
          }
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(friendlySocialError(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [loginWithFirebase, navigate, push]);

  const startHuggingFace = async () => {
    setError(null);
    setStatus(null);
    setBusy(true);
    setSocialBusy('huggingface');
    try {
      const started = await api<{ url: string }>('/auth/huggingface/start', {
        method: 'POST',
        body: { redirect: window.location.href, binding: getGithubBinding() },
        auth: false,
      });
      window.location.assign(started.url);
    } catch (caught) {
      setError(friendlySocialError(caught));
      setBusy(false);
      setSocialBusy(null);
    }
  };

  const handleSocial = async (provider: FirebaseAuthProvider, id: string) => {
    setError(null);
    setStatus(null);
    // Social sign-in never needs a server first: Firebase authenticates
    // the user, and the HacingHub token exchange only runs when a server
    // is configured (see store.loginWithFirebase). Without one, the user
    // lands on home in the "no server connected yet" state.
    setBusy(true);
    setSocialBusy(id);
    try {
      let credential;
      try {
        credential = await signInWithPopup(firebaseAuth, provider);
      } catch (popupError) {
        const code = (popupError as { code?: string }).code;
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported') {
          // Fall back to a full-page redirect; the result is picked up by
          // the getRedirectResult effect above when Firebase returns.
          setStatus('The window was blocked — redirecting to the provider in full screen…');
          await signInWithRedirect(firebaseAuth, provider);
          return;
        }
        throw popupError;
      }
      const idToken = await credential.user.getIdToken();
      const exchanged = await loginWithFirebase(idToken);
      if (!exchanged) {
        push('info', 'Social sign-in complete', 'You entered the browser demo. Connect your own server to use real models.');
      } else {
        push('success', 'Welcome back');
      }
      navigate('/');
    } catch (caught) {
      setError(friendlySocialError(caught));
    } finally {
      setBusy(false);
      setSocialBusy(null);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setStatus(null);
    // The server field lives in the collapsed "advanced" section; if the
    // user typed one there, save it first. Email/password accounts only
    // exist on a backend, so without a server that login cannot work —
    // say so plainly instead of a generic error.
    if (standalone && server.trim()) {
      const value = server.trim().replace(/\/+$/, '');
      if (!/^https?:\/\/.+/i.test(value)) {
        setError('Enter the full address (http:// or https://) of your HacingHub server.');
        return;
      }
      setApiBase(value);
    }
    if (!hasServer()) {
      setError(
        'Email and password sign-in only exists on this installation’s server. To use the demo without a server, continue with Google, Microsoft or GitHub. Or connect your own server under “Advanced” below if you host HacingHub.',
      );
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') await login(email, password);
      else await register(name, email, password);
      push('success', mode === 'login' ? 'Welcome back' : 'Account created');
      navigate('/');
    } catch (caught) {
      const message =
        caught instanceof ApiError
          ? friendlyApiError(caught.message)
          : caught instanceof Error
            ? caught.message
            : 'Could not complete the request. Try again.';
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-studio">
      <header className="login-topbar">
        <div className="login-brand">
          <img
            className="brand-mark"
            src="hacinghub-logo.webp"
            alt="HacingHub logo"
            width={38}
            height={38}
          />
          <div>
            <div className="brand-name">HacingHub</div>
            <div className="brand-sub">Agent workspace</div>
          </div>
        </div>
        <button
          type="button"
          className="login-theme-pill"
          onClick={toggleLoginTheme}
          aria-pressed={loginTheme === 'dark'}
          aria-label={
            loginTheme === 'dark'
              ? 'Theme: Dark — switch to light'
              : 'Theme: Light — switch to dark'
          }
          title={loginTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {loginTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          <span>{loginTheme === 'dark' ? 'Theme: Dark' : 'Theme: Light'}</span>
        </button>
      </header>

      <div className="login-stage">
        <section className="login-story">
          <div className="login-kicker">
            <span className="live-led on" /> Sign in <span>/</span> Workspace access
          </div>
          <h1>
            Every model.
            <br />
            Every agent.
            <br />
            <em>One room.</em>
          </h1>
          <p>
            Ask a model, compare answers, launch an agent crew or build a custom system — all
            from the same workspace.
          </p>
          <div className="login-feature-grid">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div className="login-feature" key={feature.label}>
                  <Icon size={15} />
                  {feature.label}
                </div>
              );
            })}
          </div>
          <div className="login-stack">
            <Cpu size={13} /> React 19 · ASP.NET host · Python worker · PHP gateway · .NET policy engine
          </div>
        </section>

        <section className="login-auth">
          <div className="login-card">
            <div className="eyebrow">
              <Sparkles size={12} />
              {mode === 'login' ? 'Access' : 'Create account'}
            </div>
            <h2>{mode === 'login' ? 'Welcome back' : 'Create your HacingHub account'}</h2>
            <p className="sub">
              {mode === 'login'
                ? `Continue with ${hfEnabled ? 'Google, Microsoft, GitHub or Hugging Face' : 'Google, Microsoft or GitHub'} — social sign-in needs no server — or use this installation’s email and password.`
                : `Your accounts and data stay inside this HacingHub installation. Use a password with at least 10 characters, or continue with ${hfEnabled ? 'Google, Microsoft, GitHub or Hugging Face' : 'Google, Microsoft or GitHub'}.`}
            </p>

            <div className="login-tabs">
              <Tabs
                ariaLabel="Sign in or create account"
                value={mode}
                onChange={(next) => {
                  setMode(next);
                  setError(null);
                  setStatus(null);
                }}
                options={[
                  { value: 'login', label: 'Sign in' },
                  { value: 'register', label: 'Create account' },
                ]}
              />
            </div>

            <div className="login-social" role="group" aria-label="Sign in with a social account">
              {SOCIAL_PROVIDERS.map(({ id, label, busyLabel, provider, icon }) => (
                <button
                  key={id}
                  type="button"
                  className="btn btn-lg social-btn"
                  disabled={busy}
                  aria-busy={socialBusy === id}
                  onClick={() => void handleSocial(provider, id)}
                >
                  {socialBusy === id ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span className="social-btn-label">{busyLabel}</span>
                    </>
                  ) : (
                    <>
                      {icon}
                      <span className="social-btn-label">{label}</span>
                    </>
                  )}
                </button>
              ))}
              {hfEnabled && (
                <button
                  type="button"
                  className="btn btn-lg social-btn"
                  disabled={busy}
                  aria-busy={socialBusy === 'huggingface'}
                  onClick={() => void startHuggingFace()}
                >
                  {socialBusy === 'huggingface' ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span className="social-btn-label">Signing in with Hugging Face…</span>
                    </>
                  ) : (
                    <>
                      <BrainCircuit className="brand-icon" aria-hidden="true" />
                      <span className="social-btn-label">Continue with Hugging Face</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {status && !error && (
              <div className="login-status" role="status">
                <span className="spinner" aria-hidden="true" />
                {status}
              </div>
            )}
            {error && (
              <div className="login-alert" role="alert">
                {error}
              </div>
            )}

            <div className="login-divider" aria-hidden="true">
              <span>or continue with email</span>
            </div>

            <form onSubmit={submit} className="col" style={{ gap: 13 }}>
              {standalone && (
                <details className="login-advanced">
                  <summary>Advanced — use my own server (optional)</summary>
                  <div className="field" style={{ marginTop: 10 }}>
                    <label htmlFor="login-server">HacingHub server</label>
                    <Input
                      id="login-server"
                      icon={<Link2 size={14} />}
                      type="url"
                      value={server}
                      onChange={(event) => setServer(event.target.value)}
                      placeholder="https://hub.example.com"
                      autoComplete="url"
                    />
                    <div className="tiny dim" style={{ marginTop: 6 }}>
                      This app is running without a server. The demo works in the browser; this
                      field is only for people hosting their own HacingHub server. There is no
                      public hosted API. Email and password accounts only exist on this
                      installation’s server; the app calls /api at the origin you provide.
                    </div>
                  </div>
                </details>
              )}
              {mode === 'register' && (
                <div className="field">
                  <label htmlFor="login-name">Name</label>
                  <Input
                    id="login-name"
                    icon={<User size={14} />}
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
                <label htmlFor="login-email">Email</label>
                <Input
                  id="login-email"
                  icon={<Mail size={14} />}
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                  aria-invalid={error ? true : undefined}
                />
              </div>
              <div className="field">
                <label htmlFor="login-password">Password</label>
                <Input
                  id="login-password"
                  icon={<Lock size={14} />}
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === 'register' ? 'At least 10 characters' : 'Your password'}
                  required
                  minLength={mode === 'register' ? 10 : 1}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  aria-invalid={error ? true : undefined}
                />
              </div>
              <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
                {busy && socialBusy === null ? (
                  <span className="spinner" aria-hidden="true" />
                ) : null}
                {mode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            </form>

            <p className="login-note">
              Social sign-in uses Firebase Authentication (hacinghub project). When Hugging Face
              OAuth is configured, it can also create the session and connect the provider. No
              provider password is stored by HacingHub; AI tokens are encrypted on the server.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
