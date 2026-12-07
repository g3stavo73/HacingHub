import { ProviderError } from './types.js';

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal: AbortSignal;
  timeoutMs?: number;
}

export function combinedSignal(signal: AbortSignal, timeoutMs: number): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
}

export async function requestJson(
  url: string,
  options: FetchOptions,
): Promise<{ status: number; headers: Headers; body: unknown; text: string }> {
  const signal = combinedSignal(options.signal, options.timeoutMs ?? 120_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ProviderError('network_error', `Network error: ${message}`, null, true, { url });
  }
  const text = await response.text();
  if (!response.ok) {
    throw new ProviderError(
      response.status === 429
        ? 'rate_limited'
        : response.status === 401 || response.status === 403
          ? 'auth_failed'
          : 'provider_error',
      `HTTP ${response.status}: ${text.slice(0, 500)}`,
      response.status,
      response.status === 429 || response.status >= 500,
      { url, body: text.slice(0, 2000) },
    );
  }
  let body: unknown = null;
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      throw new ProviderError(
        'invalid_response',
        'Provider returned non-JSON response',
        response.status,
        true,
        { excerpt: text.slice(0, 500) },
      );
    }
  }
  return { status: response.status, headers: response.headers, body, text };
}

export async function requestStream(url: string, options: FetchOptions): Promise<Response> {
  const signal = combinedSignal(options.signal, options.timeoutMs ?? 300_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'POST',
      headers: {
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ProviderError('network_error', `Network error: ${message}`, null, true, { url });
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new ProviderError(
      response.status === 429
        ? 'rate_limited'
        : response.status === 401 || response.status === 403
          ? 'auth_failed'
          : 'provider_error',
      `HTTP ${response.status}: ${text.slice(0, 500)}`,
      response.status,
      response.status === 429 || response.status >= 500,
      { url },
    );
  }
  return response;
}
