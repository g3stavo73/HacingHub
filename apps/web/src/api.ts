const TOKEN_KEY = 'hacinghub.token';
const API_BASE_KEY = 'hacinghub.apiBase';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

/**
 * Where the API origin comes from. `demo` means the standalone build has no
 * saved address and no build-time origin, so the app runs in the labelled
 * in-browser demo instead of calling `/api` on the static host (which would
 * return the host's HTML 404 page).
 */
export type ServerSource = 'saved' | 'build' | 'same-origin' | 'demo';

export interface ServerPlan {
  base: string;
  source: ServerSource;
  connected: boolean;
}

/**
 * Resolve the API origin, in priority order: saved address, build-time
 * origin, then same-origin for the web-host build. A standalone build with
 * neither address is `demo` — no request is attempted and the user is never
 * trapped in a server form.
 */
export function resolveServerPlan(
  saved: string | null,
  envDefault: string | null | undefined,
  standalone: boolean,
): ServerPlan {
  const fromSaved = normalizeApiBase(saved);
  if (fromSaved) return { base: fromSaved, source: 'saved', connected: true };
  const fromBuild = normalizeApiBase(envDefault ?? null);
  if (fromBuild) return { base: fromBuild, source: 'build', connected: true };
  if (!standalone) return { base: '', source: 'same-origin', connected: true };
  return { base: '', source: 'demo', connected: false };
}

export function getServerPlan(): ServerPlan {
  return resolveServerPlan(
    localStorage.getItem(API_BASE_KEY),
    import.meta.env.VITE_HACINGHUB_API_URL as string | undefined,
    isStandaloneBuild(),
  );
}

export function resolveApiBase(saved: string | null, envDefault?: string | null): string {
  return resolveServerPlan(saved, envDefault, isStandaloneBuild()).base;
}

export function getApiBase(): string {
  return resolveApiBase(
    localStorage.getItem(API_BASE_KEY),
    import.meta.env.VITE_HACINGHUB_API_URL as string | undefined,
  );
}

/** True when an API origin is configured (saved override or build-time default). */
export function hasConfiguredApiBase(): boolean {
  return getApiBase().trim() !== '';
}

/** True for the standalone / GitHub Pages build (see apps/web/vite.config.ts). */
export function isStandaloneBuild(): boolean {
  try {
    return typeof __HACINGHUB_STANDALONE__ !== 'undefined' && __HACINGHUB_STANDALONE__;
  } catch {
    return false;
  }
}

/**
 * True when API calls have somewhere to go: the non-standalone web-host
 * build always serves `/api` itself, while a standalone build needs a
 * configured origin (saved override or `VITE_HACINGHUB_API_URL`).
 */
export function hasServer(): boolean {
  return getServerPlan().connected;
}

export function normalizeApiBase(base: string | null): string {
  return base?.trim().replace(/\/+$/, '').replace(/\/api$/, '') ?? '';
}

export function setApiBase(base: string | null): void {
  const normalized = normalizeApiBase(base);
  if (normalized) localStorage.setItem(API_BASE_KEY, normalized);
  else localStorage.removeItem(API_BASE_KEY);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hacinghub:api-base-changed'));
  }
}

/** Validate a server origin typed by the user; returns a PT-BR error or null. */
export function validateServerOrigin(value: string): string | null {
  const normalized = normalizeApiBase(value);
  if (!normalized) return 'Informe o endereço do servidor HacingHub.';
  try {
    const url = new URL(normalized);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) {
      return 'Informe o endereço completo (http:// ou https://) do seu servidor HacingHub.';
    }
  } catch {
    return 'Informe o endereço completo (http:// ou https://) do seu servidor HacingHub.';
  }
  return null;
}

function apiUrl(path: string): string {
  const base = getApiBase();
  return `${base}/api${path}`;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  auth?: boolean;
}

async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  if (!hasServer()) {
    throw new ApiError(
      0,
      'server_unavailable',
      'No HacingHub server is connected. The demo runs in your browser; connect a server to use this feature.',
    );
  }
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.auth !== false) {
    const token = getToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(apiUrl(path), {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
  if (!response.ok) {
    let code = 'request_failed';
    let message = `Request failed with HTTP ${response.status}`;
    let details: unknown;
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string; details?: unknown } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
      details = body.error?.details;
    } catch {
      /* non-JSON error body */
    }
    if (response.status === 401) {
      setToken(null);
      window.dispatchEvent(new CustomEvent('hacinghub:unauthorized'));
    }
    throw new ApiError(response.status, code, message, details);
  }
  return response;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(path, options);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function downloadFile(path: string, filename: string): Promise<void> {
  const response = await request(path);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export interface SseHandlers {
  onEvent: (event: string, data: unknown) => void;
  onError?: (error: Error) => void;
}

export async function streamSse(
  path: string,
  options: RequestOptions,
  handlers: SseHandlers,
): Promise<void> {
  try {
    const response = await request(path, {
      ...options,
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    });
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Streaming is not supported by this browser');
    const decoder = new TextDecoder();
    let buffer = '';
    let closed = false;
    while (!closed) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let separator = buffer.indexOf('\n\n');
      while (separator !== -1) {
        const block = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf('\n\n');
        if (!block.trim() || block.startsWith(':')) continue;
        let event = 'message';
        const dataLines: string[] = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        }
        if (dataLines.length === 0) continue;
        let data: unknown = dataLines.join('\n');
        try {
          data = JSON.parse(dataLines.join('\n'));
        } catch {
          /* keep raw string */
        }
        handlers.onEvent(event, data);
        if (event === 'done' || event === 'error' || event === 'run_finished') {
          // The server closes these streams itself; keep reading until EOF.
        }
      }
    }
    closed = true;
    await reader.cancel().catch(() => undefined);
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
    handlers.onError?.(error as Error);
    throw error;
  }
}
