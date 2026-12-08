import type { ChatMessage, DiscoveredModel, Usage } from '@hacinghub/shared';

export interface AdapterContext {
  baseUrl: string;
  apiKey: string | null;
  organization: string | null;
  headers: Record<string, string>;
  config: Record<string, unknown>;
  providerName: string;
  providerKind: string;
}

export interface AdapterChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  stop?: string[];
}

export interface AdapterResult {
  content: string;
  /** Reasoning the model emitted before the answer, when the provider exposes it. */
  reasoning?: string | null;
  usage: Usage | null;
  usageEstimated: boolean;
  finishReason: string | null;
}

export type AdapterEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'usage'; usage: Usage }
  | { type: 'finish'; reason: string | null }
  | { type: 'done'; result: AdapterResult };

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export interface ProviderAdapter {
  readonly kind: string;
  chat(ctx: AdapterContext, request: AdapterChatRequest, signal: AbortSignal): Promise<AdapterResult>;
  chatStream(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): AsyncGenerator<AdapterEvent, void, unknown>;
  listModels?(ctx: AdapterContext): Promise<DiscoveredModel[]>;
  test(ctx: AdapterContext): Promise<ProviderTestResult>;
}

export class ProviderError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: number | null,
    readonly retryable: boolean,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function providerError(providerName: string, status: number, body: string): ProviderError {
  let message = body.slice(0, 500);
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const error = parsed.error;
    if (typeof error === 'string') message = error;
    else if (error && typeof error === 'object') {
      const record = error as Record<string, unknown>;
      message = String(record.message ?? record.type ?? message);
    } else if (typeof parsed.message === 'string') {
      message = parsed.message;
    }
  } catch {
    /* keep raw body excerpt */
  }
  const retryable = status === 408 || status === 409 || status === 429 || status >= 500;
  return new ProviderError(
    status === 429
      ? 'rate_limited'
      : status === 401 || status === 403
        ? 'auth_failed'
        : 'provider_error',
    `${providerName}: ${message}`,
    status,
    retryable,
    { status },
  );
}
