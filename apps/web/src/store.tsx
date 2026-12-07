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
import type { AuthSession, ModelView, ProviderView, PublicUser, ToolView } from '@hacinghub/shared';
import { api, getToken, setToken } from './api';
import { readGithubBinding } from './lib/github';

interface AuthState {
  user: PublicUser | null;
  token: string | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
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
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const onUnauthorized = () => {
      setTokenState(null);
      setUser(null);
    };
    window.addEventListener('hacinghub:unauthorized', onUnauthorized);
    return () => window.removeEventListener('hacinghub:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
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
          if (!cancelled) setReady(true);
        }
        return;
      }

      const existing = getToken();
      if (new URLSearchParams(window.location.search).has('github_linked')) {
        rewriteGithubQuery((params) => params.delete('github_linked'));
      }
      if (!existing) {
        setReady(true);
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
        if (!cancelled) setReady(true);
      }
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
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
    const session = await api<AuthSession>('/auth/register', {
      method: 'POST',
      body: { name, email, password },
      auth: false,
    });
    setToken(session.token);
    setTokenState(session.token);
    setUser(session.user);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setTokenState(null);
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    setUser(await api<PublicUser>('/auth/me'));
  }, []);

  const value = useMemo(
    () => ({ user, token, ready, login, register, logout, refresh }),
    [user, token, ready, login, register, logout, refresh],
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
    try {
      setServices(await api<PlatformServices>('/platform/services'));
    } catch {
      setServices(null);
    }
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      setStats(await api<PlatformStats>('/platform/stats'));
    } catch {
      setStats(null);
    }
  }, []);

  const refreshModels = useCallback(async () => {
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
    try {
      setTools(await api<ToolView[]>('/tools'));
    } catch {
      setTools([]);
    }
  }, []);

  useEffect(() => {
    if (!token) {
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
