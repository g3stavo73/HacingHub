import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  type AuthProvider as FirebaseAuthProvider,
} from 'firebase/auth';
import {
  Boxes,
  Columns3,
  Cpu,
  MessagesSquare,
  Plug,
  ShieldCheck,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { useAuth, useToast } from '../store';
import { ApiError, getApiBase, setApiBase } from '../api';
import {
  firebaseAuth,
  githubProvider,
  googleProvider,
  microsoftProvider,
} from '../firebase';

const SOCIAL_PROVIDERS: Array<{ label: string; provider: FirebaseAuthProvider }> = [
  { label: 'Continue with Google', provider: googleProvider },
  { label: 'Continue with Microsoft', provider: microsoftProvider },
  { label: 'Continue with GitHub', provider: githubProvider },
];

/** Turn Firebase Auth (and API) errors into something a user can act on. */
function friendlySocialError(error: unknown): string {
  const code = (error as { code?: string }).code;
  switch (code) {
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Sign in with that method first.';
    case 'auth/popup-closed-by-user':
      return 'The sign-in window was closed before completing. Try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open.';
    case 'auth/popup-blocked':
      return 'The browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Firebase sign-in. Add it under Firebase Authentication > Settings > Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled in Firebase Authentication yet.';
    case 'auth/network-request-failed':
      return 'Network error while contacting the sign-in provider. Check your connection and try again.';
    default:
      if (error instanceof ApiError) return error.message;
      return error instanceof Error ? error.message : 'Social sign-in failed';
  }
}

const FEATURES = [
  { icon: MessagesSquare, label: 'Multi-model conversations' },
  { icon: Columns3, label: 'Side-by-side comparisons' },
  { icon: Workflow, label: 'Multi-agent orchestration' },
  { icon: Boxes, label: 'Custom agent graph builder' },
  { icon: Plug, label: 'Extensible provider adapters' },
  { icon: ShieldCheck, label: 'Approval-gated tools' },
];

export function Login() {
  const standalone = __HACINGHUB_STANDALONE__;
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [socialBusy, setSocialBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState(getApiBase());
  const { login, register, loginWithFirebase } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  // Complete a redirect-based social sign-in (used when the popup was
  // blocked or the browser does not support popups).
  useEffect(() => {
    let cancelled = false;
    void getRedirectResult(firebaseAuth)
      .then(async (result) => {
        if (!result || cancelled) return;
        setBusy(true);
        try {
          const idToken = await result.user.getIdToken();
          await loginWithFirebase(idToken);
          push('success', 'Welcome back');
          navigate('/');
        } catch (caught) {
          if (!cancelled) setError(friendlySocialError(caught));
        } finally {
          if (!cancelled) setBusy(false);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(friendlySocialError(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [loginWithFirebase, navigate, push]);

  const handleSocial = async (provider: FirebaseAuthProvider, label: string) => {
    setError(null);
    if (standalone && !getApiBase().trim()) {
      setError('Enter your HacingHub server address below first, then use a social sign-in.');
      return;
    }
    setBusy(true);
    setSocialBusy(label);
    try {
      let credential;
      try {
        credential = await signInWithPopup(firebaseAuth, provider);
      } catch (popupError) {
        const code = (popupError as { code?: string }).code;
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported') {
          // Fall back to a full-page redirect; the result is picked up by
          // the getRedirectResult effect above when Firebase returns.
          await signInWithRedirect(firebaseAuth, provider);
          return;
        }
        throw popupError;
      }
      const idToken = await credential.user.getIdToken();
      await loginWithFirebase(idToken);
      push('success', 'Welcome back');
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
    if (standalone) {
      const value = server.trim().replace(/\/+$/, '');
      if (!/^https?:\/\/.+/i.test(value)) {
        setError('Enter the full http:// or https:// address of your HacingHub server.');
        return;
      }
      setApiBase(value);
    }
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
              ? 'Use the account you created on this instance, or continue with Google, Microsoft or GitHub.'
              : 'Accounts and data stay inside this HacingHub deployment. Use a password of at least 10 characters, or continue with Google, Microsoft or GitHub.'}
          </p>
          <div className="col" style={{ gap: 9 }}>
            {SOCIAL_PROVIDERS.map(({ label, provider }) => (
              <button
                key={label}
                type="button"
                className="btn btn-lg social-btn"
                disabled={busy}
                onClick={() => void handleSocial(provider, label)}
              >
                {socialBusy === label ? <span className="spinner" /> : label}
              </button>
            ))}
          </div>
          {error && <div className="error-text" style={{ marginTop: 13 }}>{error}</div>}
          <div className="login-divider" aria-hidden="true">
            <span>or continue with email</span>
          </div>
          <form onSubmit={submit} className="col" style={{ gap: 13 }}>
            {standalone && (
              <div className="field">
                <label>HacingHub server</label>
                <input
                  className="input"
                  type="url"
                  value={server}
                  onChange={(event) => setServer(event.target.value)}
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
