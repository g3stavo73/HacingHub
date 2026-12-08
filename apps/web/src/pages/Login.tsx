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
  Plug,
  ShieldCheck,
  Sparkles,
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
    label: 'Continuar com o Google',
    busyLabel: 'Entrando com o Google…',
    provider: googleProvider,
    icon: <GoogleMark />,
  },
  {
    id: 'microsoft',
    label: 'Continuar com a Microsoft',
    busyLabel: 'Entrando com a Microsoft…',
    provider: microsoftProvider,
    icon: <MicrosoftMark />,
  },
  {
    id: 'github',
    label: 'Continuar com o GitHub',
    busyLabel: 'Entrando com o GitHub…',
    provider: githubProvider,
    icon: <Github className="brand-icon" aria-hidden="true" />,
  },
];

/** Turn Firebase Auth (and API) errors into something a user can act on. */
function friendlySocialError(error: unknown): string {
  const code = (error as { code?: string }).code;
  switch (code) {
    case 'auth/account-exists-with-different-credential':
      return 'Já existe uma conta com este e-mail usando outro método de login. Entre com esse método primeiro e depois vincule esta conta.';
    case 'auth/popup-closed-by-user':
      return 'A janela de login foi fechada antes de concluir. Tente novamente.';
    case 'auth/cancelled-popup-request':
      return 'Já existe outra janela de login aberta. Feche-a e tente novamente.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela de login. Permita pop-ups para este site e tente novamente.';
    case 'auth/operation-not-allowed':
      return 'Este provedor ainda não está ativado no Firebase Authentication. Ative-o no console do Firebase e tente novamente.';
    case 'auth/unauthorized-domain':
      return 'Este domínio não está autorizado para login com o Firebase. Adicione-o em Authentication > Configurações > Domínios autorizados no console do Firebase.';
    case 'auth/network-request-failed':
      return 'Falha de rede ao falar com o provedor. Verifique sua conexão e tente novamente.';
    case 'auth/user-disabled':
      return 'Esta conta foi desativada. Fale com o administrador desta instalação.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'E-mail ou senha inválidos. Confira os dados e tente novamente.';
    case 'auth/invalid-email':
      return 'Digite um e-mail válido.';
    case 'auth/email-already-in-use':
      return 'Já existe uma conta com este e-mail. Faça login em vez de criar outra.';
    case 'auth/weak-password':
      return 'A senha precisa ter pelo menos 10 caracteres.';
    default:
      if (error instanceof ApiError) return friendlyApiError(error.message);
      return error instanceof Error ? error.message : 'Não foi possível concluir o login. Tente novamente.';
  }
}

/** Hugging Face sign-in errors returned by the API callback. */
function friendlyHuggingFaceError(code: string): string {
  switch (code) {
    case 'access_denied':
      return 'O login com Hugging Face foi cancelado.';
    case 'account_exists':
      return 'Já existe uma conta com este e-mail. Entre nessa conta e conecte o Hugging Face em Provedores.';
    case 'email_unavailable':
      return 'O Hugging Face não retornou um e-mail verificado. Verifique seu e-mail no Hugging Face e tente novamente.';
    case 'not_configured':
      return 'O login com Hugging Face não está configurado neste servidor.';
    case 'missing_code':
      return 'O Hugging Face não retornou um código de autorização. Tente novamente.';
    case 'hf_denied':
      return 'O Hugging Face recusou a autorização.';
    default:
      return 'Não foi possível concluir o login com Hugging Face. Tente novamente.';
  }
}

/** Backend messages are in English; show the Portuguese equivalent. */
function friendlyApiError(message: string): string {
  switch (message) {
    case 'Invalid email or password':
      return 'E-mail ou senha inválidos. Confira os dados e tente novamente.';
    case 'Invalid Firebase ID token':
      return 'A sessão do provedor expirou ou é inválida. Tente entrar novamente.';
    case 'An account with that email already exists':
      return 'Já existe uma conta com este e-mail. Faça login em vez de criar outra.';
    default:
      return message;
  }
}

const FEATURES = [
  { icon: MessagesSquare, label: 'Conversas multi-modelo' },
  { icon: Columns3, label: 'Comparações lado a lado' },
  { icon: Workflow, label: 'Orquestração multi-agente' },
  { icon: Boxes, label: 'Construtor de grafos de agentes' },
  { icon: Plug, label: 'Adaptadores de provedores' },
  { icon: ShieldCheck, label: 'Ferramentas com aprovação' },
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
        setStatus('Voltando do provedor… concluindo seu login.');
        try {
          const idToken = await result.user.getIdToken();
          const exchanged = await loginWithFirebase(idToken);
          if (!exchanged) {
            push('info', 'Login social concluído', 'Você já está no HacingHub Cloud — conectar um servidor próprio é opcional, só para quem hospeda o HacingHub.');
          } else {
            push('success', 'Bem-vindo(a) de volta');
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
          setStatus('A janela foi bloqueada — voltando para o provedor em tela cheia…');
          await signInWithRedirect(firebaseAuth, provider);
          return;
        }
        throw popupError;
      }
      const idToken = await credential.user.getIdToken();
      const exchanged = await loginWithFirebase(idToken);
      if (!exchanged) {
        push('info', 'Login social concluído', 'Você já está no HacingHub Cloud — conectar um servidor próprio é opcional, só para quem hospeda o HacingHub.');
      } else {
        push('success', 'Bem-vindo(a) de volta');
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
        setError('Informe o endereço completo (http:// ou https://) do seu servidor HacingHub.');
        return;
      }
      setApiBase(value);
    }
    if (!hasServer()) {
      setError(
        'O login com e-mail e senha só existe no servidor desta instalação. Para usar o HacingHub Cloud, entre com Google, Microsoft ou GitHub — sem servidor. Ou conecte seu próprio servidor em “Avançado” abaixo, se você hospeda o HacingHub.',
      );
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') await login(email, password);
      else await register(name, email, password);
      push('success', mode === 'login' ? 'Bem-vindo(a) de volta' : 'Conta criada');
      navigate('/');
    } catch (caught) {
      const message =
        caught instanceof ApiError
          ? friendlyApiError(caught.message)
          : caught instanceof Error
            ? caught.message
            : 'Não foi possível concluir. Tente novamente.';
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      {/* Theme toggle: top-right corner of the login layout, visible without
          scrolling on desktop and mobile. The label always states the
          current theme in words ("Tema: Claro" / "Tema: Escuro") — never an
          icon alone. Colors come from the theme variables, so it reads in
          both light and dark. */}
      <button
        type="button"
        className="login-theme-toggle"
        onClick={toggleLoginTheme}
        aria-pressed={loginTheme === 'dark'}
        aria-label={
          loginTheme === 'dark'
            ? 'Tema: Escuro — trocar para o tema claro'
            : 'Tema: Claro — trocar para o tema escuro'
        }
        title={loginTheme === 'dark' ? 'Trocar para o tema claro' : 'Trocar para o tema escuro'}
        style={{
          position: 'absolute',
          top: 14,
          right: 14,
          zIndex: 10,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 7,
          minHeight: 34,
          padding: '0 12px',
          borderRadius: 999,
          border: '1px solid var(--line-strong)',
          background: 'var(--panel)',
          color: 'var(--text)',
          fontSize: 12.5,
          fontWeight: 600,
          cursor: 'pointer',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <span aria-hidden="true">{loginTheme === 'dark' ? '☀' : '☾'}</span>
        {loginTheme === 'dark' ? 'Tema: Escuro' : 'Tema: Claro'}
      </button>
      <div className="login-art">
        <div className="row" style={{ gap: 11 }}>
          {/* Square logo tile (apps/web/public/hacinghub-logo.webp, copied
              to the dist root). Relative src so it resolves under the Vite
              base, whether / or /HacingHub/app/ on GitHub Pages. The
              .brand-mark class sizes it square; the image is never
              stretched or recolored. */}
          <img className="brand-mark" src="hacinghub-logo.webp" alt="HacingHub logo" width={38} height={38} />
          <div>
            <div className="brand-name">HacingHub</div>
            <div className="brand-sub">Sala de controle de IA multi-modelo</div>
          </div>
        </div>
        <div>
          <div className="eyebrow">Conectar · Comparar · Coordenar · Compor</div>
          <h1>
            Opere todos os modelos.
            <br />
            Coordene <span>todos os agentes.</span>
          </h1>
          <p>
            Uma só plataforma para conversas independentes, comparação de modelos, orquestração
            multi-agente, integração com provedores e arquiteturas de agentes totalmente personalizadas.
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
          <Cpu size={13} /> React 19 · Host ASP.NET · Worker Python · Gateway PHP · Motor de políticas .NET
        </div>
      </div>

      <div className="login-panel">
        <div className="login-card">
          <div className="eyebrow">
            <Sparkles size={12} style={{ display: 'inline', marginRight: 4 }} />
            {mode === 'login' ? 'Entrar' : 'Criar conta'}
          </div>
          <h2>{mode === 'login' ? 'Acesse sua conta' : 'Crie sua conta no HacingHub'}</h2>
          <p className="sub">
            {mode === 'login'
              ? `Continue com ${hfEnabled ? 'Google, Microsoft, GitHub ou Hugging Face' : 'Google, Microsoft ou GitHub'} — o login social não precisa de servidor — ou use a conta de e-mail e senha desta instalação.`
              : `Suas contas e seus dados ficam dentro desta instalação do HacingHub. Use uma senha com pelo menos 10 caracteres, ou continue com ${hfEnabled ? 'Google, Microsoft, GitHub ou Hugging Face' : 'Google, Microsoft ou GitHub'}.`}
          </p>
          <div className="login-tabs">
            <Tabs
              ariaLabel="Entrar ou criar conta"
              value={mode}
              onChange={(next) => {
                setMode(next);
                setError(null);
                setStatus(null);
              }}
              options={[
                { value: 'login', label: 'Entrar' },
                { value: 'register', label: 'Criar conta' },
              ]}
            />
          </div>
          <div className="col" style={{ gap: 9 }} role="group" aria-label="Entrar com uma conta social">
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
                    <span className="social-btn-label">Entrando com Hugging Face…</span>
                  </>
                ) : (
                  <>
                    <BrainCircuit className="brand-icon" aria-hidden="true" />
                    <span className="social-btn-label">Continuar com Hugging Face</span>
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
            <span>ou continue com e-mail</span>
          </div>
          <form onSubmit={submit} className="col" style={{ gap: 13 }}>
            {standalone && (
              <details className="login-advanced">
                <summary>Avançado — usar meu próprio servidor (opcional)</summary>
                <div className="field" style={{ marginTop: 10 }}>
                  <label htmlFor="login-server">Servidor HacingHub</label>
                  <Input
                    id="login-server"
                    icon={<Link2 size={14} />}
                    type="url"
                    value={server}
                    onChange={(event) => setServer(event.target.value)}
                    placeholder="https://hub.exemplo.com"
                    autoComplete="url"
                  />
                  <div className="tiny dim" style={{ marginTop: 6 }}>
                    Você já está no HacingHub Cloud — a maioria das pessoas não precisa mexer
                    aqui. Este campo só serve para quem hospeda o próprio servidor HacingHub
                    (self-hosted): a nuvem não depende dele nem do CLI. A conta de e-mail e senha
                    só existe no servidor desta instalação; o app chama /api na origem informada.
                  </div>
                </div>
              </details>
            )}
            {mode === 'register' && (
              <div className="field">
                <label htmlFor="login-name">Nome</label>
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
              <label htmlFor="login-email">E-mail</label>
              <Input
                id="login-email"
                icon={<Mail size={14} />}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="voce@exemplo.com"
                required
                autoComplete="email"
                aria-invalid={error ? true : undefined}
              />
            </div>
            <div className="field">
              <label htmlFor="login-password">Senha</label>
              <Input
                id="login-password"
                icon={<Lock size={14} />}
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === 'register' ? 'Pelo menos 10 caracteres' : 'Sua senha'}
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
              {mode === 'login' ? 'Entrar' : 'Criar conta'}
            </button>
          </form>
          <p className="login-note">
            O login social usa o Firebase Authentication (projeto hacinghub). Quando o OAuth do
            Hugging Face está configurado, ele também pode criar a sessão e conectar o provedor.
            Nenhuma senha de provedor é guardada no HacingHub; tokens de IA ficam criptografados
            no servidor.
          </p>
        </div>
      </div>
    </div>
  );
}
