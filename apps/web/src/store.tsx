import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import type { AuthSession, ModelView, ProviderView, PublicUser, ToolView } from '@hacinghub/shared';
import { api, getApiBase, getToken, hasServer, isStandaloneBuild, setApiBase, setToken } from './api';
import { firebaseAuth, socialProfileFromFirebaseUser, type SocialProfile } from './firebase';
import { readGithubBinding } from './lib/github';

interface AuthState {
  user: PublicUser | null;
  token: string | null;
  ready: boolean;
  /** Social account behind the current Firebase session, if any. */
  socialProfile: SocialProfile | null;
  /** True when API calls have a server to reach (see api.hasServer). */
  serverConnected: boolean;
  /** Save a HacingHub server origin (persisted in this browser). */
  setServer: (origin: string) => void;
  /** Drop the saved server override; the HacingHub session is cleared, the Firebase session stays. */
  disconnectServer: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  /**
   * Exchange a Firebase ID token for a HacingHub session (social sign-in).
   * Returns true when the exchange ran. When no server is configured the
   * token is NOT exchanged — the Firebase session itself is the login and
   * the caller lands on home in the "no server connected yet" state.
   */
  loginWithFirebase: (idToken: string) => Promise<boolean>;
  /** Exchange the current Firebase session's token, if there is a server. */
  exchangeFirebaseSession: () => Promise<boolean>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

function rewriteGithubQuery(mutate: (params: URLSearchParams) => void): void {
  const url = new URL(window.location.href);
  mutate(url.searchParams);
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [token, setTokenState] = useState<string | null>(getToken());
  const [sessionReady, setSessionReady] = useState(false);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [socialProfile, setSocialProfile] = useState<SocialProfile | null>(null);
  const [apiBase, setApiBaseState] = useState<string>(getApiBase());
  // `ready` waits for both the HacingHub session bootstrap and the first
  // Firebase auth state, so a returning social user is not bounced to
  // /login while the Firebase session is still loading.
  const ready = sessionReady && firebaseReady;
  const serverConnected = !isStandaloneBuild() || apiBase.trim() !== '';

  const setServer = useCallback((origin: string) => {
    setApiBase(origin);
    setApiBaseState(getApiBase());
  }, []);

  const disconnectServer = useCallback(() => {
    setApiBase(null);
    setApiBaseState(getApiBase());
    // The HacingHub session belongs to the old server; the Firebase
    // session stays, so the user lands back in the no-server home state.
    setToken(null);
    setTokenState(null);
    setUser(null);
  }, []);

  // Keep the social profile in sync with the Firebase session, so the
  // home page can show the provider and avatar that actually signed in.
  // A local email/password login has no Firebase user, so the profile
  // stays null and the UI falls back to the HacingHub account.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth, (firebaseUser) => {
      setSocialProfile(socialProfileFromFirebaseUser(firebaseUser));
      setFirebaseReady(true);
    });
    return unsubscribe;
  }, []);

  // The API origin can change from the connect card (home/settings) while
  // the app is running; re-read it so `serverConnected` follows.
  useEffect(() => {
    const onApiBaseChanged = () => setApiBaseState(getApiBase());
    window.addEventListener('hacinghub:api-base-changed', onApiBaseChanged);
    return () => window.removeEventListener('hacinghub:api-base-changed', onApiBaseChanged);
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      setTokenState(null);
      setUser(null);
      setSocialProfile(null);
      // The HacingHub session is stale/expired: drop the Firebase session
      // too, so a later visit does not silently re-authenticate as the
      // previous social account.
      void signOut(firebaseAuth).catch(() => undefined);
    };
    window.addEventListener('hacinghub:unauthorized', onUnauthorized);
    return () => window.removeEventListener('hacinghub:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      if (!hasServer()) {
        // A token belongs to a server. In the standalone demo there is no
        // server, so a stale token must not trigger /api calls that the
        // static host answers with its HTML 404 page.
        if (!cancelled) {
          setToken(null);
          setTokenState(null);
          setUser(null);
          setSessionReady(true);
        }
        return;
      }
      const githubCode = new URLSearchParams(window.location.search).get('github_code');
      if (githubCode) {
        try {
          const binding = readGithubBinding();
          if (!binding) throw new Error('Missing GitHub sign-in binding');
          const session = await api<AuthSession>('/auth/github/exchange', {
            method: 'POST',
            body: { code: githubCode, binding },
            auth: false,
          });
          if (!cancelled) {
            setToken(session.token);
            setTokenState(session.token);
            setUser(session.user);
            rewriteGithubQuery((params) => params.delete('github_code'));
          }
        } catch {
          if (!cancelled) {
            rewriteGithubQuery((params) => {
              params.delete('github_code');
              params.set('github_error', 'exchange_failed');
            });
          }
        } finally {
          if (!cancelled) setSessionReady(true);
        }
        return;
      }

      const huggingFaceCode = new URLSearchParams(window.location.search).get('hf_code');
      if (huggingFaceCode) {
        try {
          const binding = readGithubBinding();
          if (!binding) throw new Error('Missing Hugging Face sign-in binding');
          const session = await api<AuthSession>('/auth/huggingface/exchange', {
            method: 'POST',
            body: { code: huggingFaceCode, binding },
            auth: false,
          });
          if (!cancelled) {
            setToken(session.token);
            setTokenState(session.token);
            setUser(session.user);
            rewriteGithubQuery((params) => params.delete('hf_code'));
          }
        } catch {
          if (!cancelled) {
            rewriteGithubQuery((params) => {
              params.delete('hf_code');
              params.set('hf_error', 'exchange_failed');
            });
          }
        } finally {
          if (!cancelled) setSessionReady(true);
        }
        return;
      }

      const existing = getToken();
      if (new URLSearchParams(window.location.search).has('github_linked')) {
        rewriteGithubQuery((params) => params.delete('github_linked'));
      }
      if (!existing) {
        setSessionReady(true);
        return;
      }
      try {
        const me = await api<PublicUser>('/auth/me');
        if (!cancelled) {
          setUser(me);
          setTokenState(existing);
        }
      } catch {
        if (!cancelled) {
          setToken(null);
          setTokenState(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setSessionReady(true);
      }
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    if (!hasServer()) {
      throw new Error(
        'O login com e-mail e senha precisa de um servidor HacingHub conectado. Conecte um servidor em “Avançado — trocar servidor” ou entre com Google, Microsoft ou GitHub, que funcionam sem servidor.',
      );
    }
    const session = await api<AuthSession>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    });
    setToken(session.token);
    setTokenState(session.token);
    setUser(session.user);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    if (!hasServer()) {
      throw new Error(
        'Criar uma conta com e-mail e senha precisa de um servidor HacingHub conectado. Conecte um servidor em “Avançado — trocar servidor” ou entre com Google, Microsoft ou GitHub, que funcionam sem servidor.',
      );
    }
    const session = await api<AuthSession>('/auth/register', {
      method: 'POST',
      body: { name, email, password },
      auth: false,
    });
    setToken(session.token);
    setTokenState(session.token);
    setUser(session.user);
  }, []);

  const loginWithFirebase = useCallback(async (idToken: string): Promise<boolean> => {
    // No server yet: the Firebase session IS the login. Do not block or
    // error — capture the social profile and let the home page offer the
    // server connect step. The exchange runs later, once a server exists.
    setSocialProfile(socialProfileFromFirebaseUser(firebaseAuth.currentUser));
    if (!hasServer()) return false;
    const session = await api<AuthSession>('/auth/firebase', {
      method: 'POST',
      body: { idToken },
      auth: false,
    });
    setToken(session.token);
    setTokenState(session.token);
    setUser(session.user);
    return true;
  }, []);

  const exchangeFirebaseSession = useCallback(async (): Promise<boolean> => {
    const firebaseUser = firebaseAuth.currentUser;
    if (!firebaseUser) return false;
    const idToken = await firebaseUser.getIdToken();
    return loginWithFirebase(idToken);
  }, [loginWithFirebase]);

  const logout = useCallback(() => {
    setToken(null);
    setTokenState(null);
    setUser(null);
    setSocialProfile(null);
    // Drop the Firebase session too, so the next visit does not silently
    // re-authenticate as the previous social account.
    void signOut(firebaseAuth).catch(() => undefined);
  }, []);

  const refresh = useCallback(async () => {
    setUser(await api<PublicUser>('/auth/me'));
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      ready,
      socialProfile,
      serverConnected,
      setServer,
      disconnectServer,
      login,
      register,
      loginWithFirebase,
      exchangeFirebaseSession,
      logout,
      refresh,
    }),
    [
      user,
      token,
      ready,
      socialProfile,
      serverConnected,
      setServer,
      disconnectServer,
      login,
      register,
      loginWithFirebase,
      exchangeFirebaseSession,
      logout,
      refresh,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

export type ToastKind = 'info' | 'success' | 'error';
interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

interface ToastState {
  toasts: Toast[];
  push: (kind: ToastKind, title: string, message?: string) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastState | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, message?: string) => {
      counter.current += 1;
      const id = counter.current;
      setToasts((current) => [...current.slice(-4), { id, kind, title, message }]);
      window.setTimeout(() => dismiss(id), 4800);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toasts, push, dismiss }), [toasts, push, dismiss]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastState {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}

/* ------------------------------------------------------------------ */
/* Platform, providers and models                                      */
/* ------------------------------------------------------------------ */

export interface ServiceStatus {
  ok: boolean;
  detail: string;
  role?: string;
}

export interface PlatformServices {
  version: string;
  services: {
    api: ServiceStatus;
    database: ServiceStatus;
    aiWorker: ServiceStatus;
    policyEngine: ServiceStatus;
    eventBus: ServiceStatus;
  };
  time: string;
}

export interface PlatformStats {
  counts: {
    conversations: number;
    messages: number;
    comparisons: number;
    orchestrations: number;
    agent_systems: number;
    agent_runs: number;
    providers: number;
    models: number;
    tools_calls: number;
    pending_approvals: number;
    integrations: number;
    integration_runs: number;
    terminal_commands: number;
  };
  today: { tokens: number; cost: number; requests: number };
  recentConversations: Array<{ id: string; title: string; updated_at: string }>;
}

interface PlatformState {
  services: PlatformServices | null;
  stats: PlatformStats | null;
  models: ModelView[];
  providers: ProviderView[];
  tools: ToolView[];
  refreshServices: () => Promise<void>;
  refreshStats: () => Promise<void>;
  refreshModels: () => Promise<void>;
  refreshTools: () => Promise<void>;
}

const PlatformContext = createContext<PlatformState | null>(null);

export function PlatformProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const [services, setServices] = useState<PlatformServices | null>(null);
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [models, setModels] = useState<ModelView[]>([]);
  const [providers, setProviders] = useState<ProviderView[]>([]);
  const [tools, setTools] = useState<ToolView[]>([]);

  const refreshServices = useCallback(async () => {
    if (!hasServer()) {
      setServices(null);
      return;
    }
    try {
      setServices(await api<PlatformServices>('/platform/services'));
    } catch {
      setServices(null);
    }
  }, []);

  const refreshStats = useCallback(async () => {
    if (!hasServer()) {
      setStats(null);
      return;
    }
    try {
      setStats(await api<PlatformStats>('/platform/stats'));
    } catch {
      setStats(null);
    }
  }, []);

  const refreshModels = useCallback(async () => {
    if (!hasServer()) {
      setModels([]);
      setProviders([]);
      return;
    }
    try {
      const [modelList, providerList] = await Promise.all([
        api<ModelView[]>('/models'),
        api<ProviderView[]>('/providers'),
      ]);
      setModels(modelList);
      setProviders(providerList);
    } catch {
      setModels([]);
      setProviders([]);
    }
  }, []);

  const refreshTools = useCallback(async () => {
    if (!hasServer()) {
      setTools([]);
      return;
    }
    try {
      setTools(await api<ToolView[]>('/tools'));
    } catch {
      setTools([]);
    }
  }, []);

  useEffect(() => {
    if (!token || !hasServer()) {
      setServices(null);
      setStats(null);
      setModels([]);
      setProviders([]);
      setTools([]);
      return;
    }
    void refreshServices();
    void refreshStats();
    void refreshModels();
    void refreshTools();
    const servicesTimer = window.setInterval(() => void refreshServices(), 20_000);
    const statsTimer = window.setInterval(() => void refreshStats(), 30_000);
    return () => {
      window.clearInterval(servicesTimer);
      window.clearInterval(statsTimer);
    };
  }, [token, refreshServices, refreshStats, refreshModels, refreshTools]);

  const value = useMemo(
    () => ({
      services,
      stats,
      models,
      providers,
      tools,
      refreshServices,
      refreshStats,
      refreshModels,
      refreshTools,
    }),
    [services, stats, models, providers, tools, refreshServices, refreshStats, refreshModels, refreshTools],
  );

  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
}

export function usePlatform(): PlatformState {
  const context = useContext(PlatformContext);
  if (!context) throw new Error('usePlatform must be used inside PlatformProvider');
  return context;
}
