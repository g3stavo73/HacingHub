export interface ApiClientOptions {
  baseUrl: string;
  token?: string;
  apiKey?: string;
  timeoutMs?: number;
  apiPrefix?: string;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface SseEvent {
  event: string;
  data: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly token?: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly apiPrefix: string;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    if (options.token) this.token = options.token;
    if (options.apiKey) this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    const configuredPrefix = options.apiPrefix ?? '/api';
    this.apiPrefix = /\/api$/.test(this.baseUrl) ? '' : configuredPrefix.replace(/\/+$/, '');
  }

  private url(path: string, query?: RequestOptions['query']): URL {
    const rootPath = path.startsWith('/healthz') || path.startsWith('/readyz') || path.startsWith('/metrics');
    const apiPath = path.startsWith('/api/') || path === '/api';
    const resolved = rootPath || apiPath ? path : `${this.apiPrefix}${path.startsWith('/') ? path : `/${path}`}`;
    const url = new URL(`${this.baseUrl}${resolved.startsWith('/') ? resolved : `/${resolved}`}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      accept: 'application/json',
      ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      ...(this.apiKey ? { 'x-api-key': this.apiKey } : {}),
      ...extra,
    };
  }

  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const timeout = AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const response = await fetch(this.url(path, options.query), {
      method,
      headers: this.headers(
        options.body === undefined ? undefined : { 'content-type': 'application/json' },
      ),
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal,
    });
    if (!response.ok) throw await this.toError(response);
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as T;
    }
  }

  async stream(
    path: string,
    body: unknown,
    onEvent: (event: SseEvent) => void,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<void> {
    const timeout = AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const response = await fetch(this.url(path), {
      method: 'POST',
      headers: this.headers({ 'content-type': 'application/json', accept: 'text/event-stream' }),
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw await this.toError(response);
    if (!response.body) throw new ApiError(502, 'no_stream', 'The server returned an empty stream');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseSseBlock(block);
        if (parsed) onEvent(parsed);
        boundary = buffer.indexOf('\n\n');
      }
    }
    const tail = parseSseBlock(buffer);
    if (tail) onEvent(tail);
  }

  private async toError(response: Response): Promise<ApiError> {
    const text = await response.text().catch(() => '');
    let code = `http_${response.status}`;
    let message = text || response.statusText;
    let details: unknown;
    try {
      const parsed = JSON.parse(text) as {
        error?: { code?: string; message?: string; details?: unknown };
        message?: string;
      };
      if (parsed.error) {
        code = parsed.error.code ?? code;
        message = parsed.error.message ?? message;
        details = parsed.error.details;
      } else if (parsed.message) {
        message = parsed.message;
      }
    } catch {
      // Keep the raw text when the server did not return JSON.
    }
    return new ApiError(response.status, code, message, details);
  }
}

function parseSseBlock(block: string): SseEvent | null {
  const trimmed = block.trim();
  if (!trimmed) return null;
  let event = 'message';
  const data: string[] = [];
  for (const rawLine of trimmed.split('\n')) {
    if (rawLine.startsWith('event:')) event = rawLine.slice(6).trim();
    else if (rawLine.startsWith('data:')) data.push(rawLine.slice(5).trimStart());
  }
  if (!data.length) return null;
  const payload = data.join('\n');
  try {
    return { event, data: JSON.parse(payload) as unknown };
  } catch {
    return { event, data: payload };
  }
}
