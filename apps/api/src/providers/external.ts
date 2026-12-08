import type { DiscoveredModel, Usage } from '@hacinghub/shared';
import { requestJson, requestStream } from './http.js';
import { parseSse } from './sse.js';
import type {
  AdapterChatRequest,
  AdapterContext,
  AdapterEvent,
  AdapterResult,
  ProviderAdapter,
  ProviderTestResult,
} from './types.js';

/**
 * Delegates provider wire-format work to an external adapter host.
 * The contract is documented in docs/adapter-protocol.md.
 */
export class ExternalAdapter implements ProviderAdapter {
  readonly kind = 'external';

  private endpoint(ctx: AdapterContext, path: string): string {
    const base = ctx.baseUrl.replace(/\/$/, '');
    return `${base}${path}`;
  }

  private envelope(ctx: AdapterContext, request: AdapterChatRequest): Record<string, unknown> {
    return {
      provider: {
        kind: String(ctx.config.remoteKind ?? ctx.config.adapter ?? 'openai'),
        baseUrl: ctx.config.remoteBaseUrl ?? '',
        apiKey: ctx.apiKey ?? '',
        headers: ctx.headers,
        config: ctx.config,
      },
      request,
    };
  }

  async chat(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): Promise<AdapterResult> {
    const { body } = await requestJson(this.endpoint(ctx, '/v1/chat'), {
      method: 'POST',
      body: this.envelope(ctx, request),
      signal,
    });
    const response = body as {
      content?: string;
      reasoning?: string | null;
      usage?: Usage | null;
      usageEstimated?: boolean;
      finishReason?: string | null;
    };
    return {
      content: response.content ?? '',
      reasoning: response.reasoning ?? null,
      usage: response.usage ?? null,
      usageEstimated: response.usageEstimated ?? !response.usage,
      finishReason: response.finishReason ?? null,
    };
  }

  async *chatStream(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): AsyncGenerator<AdapterEvent, void, unknown> {
    const response = await requestStream(this.endpoint(ctx, '/v1/chat/stream'), {
      method: 'POST',
      body: this.envelope(ctx, request),
      signal,
    });
    let content = '';
    let reasoning = '';
    let usage: Usage | null = null;
    let finishReason: string | null = null;
    for await (const message of parseSse(response.body as ReadableStream<Uint8Array>)) {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(message.data) as Record<string, unknown>;
      } catch {
        continue;
      }
      const type = String(event.type ?? '');
      if (type === 'text' && typeof event.text === 'string') {
        content += event.text;
        yield { type: 'text', text: event.text };
      } else if (type === 'reasoning' && typeof event.text === 'string') {
        reasoning += event.text;
        yield { type: 'reasoning', text: event.text };
      } else if (type === 'usage' && event.usage) {
        usage = event.usage as Usage;
        yield { type: 'usage', usage };
      } else if (type === 'finish') {
        finishReason = (event.reason as string | null) ?? null;
      } else if (type === 'error') {
        throw new Error(String(event.message ?? 'External adapter error'));
      }
    }
    yield { type: 'finish', reason: finishReason };
    yield {
      type: 'done',
      result: { content, reasoning: reasoning || null, usage, usageEstimated: !usage, finishReason },
    };
  }

  async listModels(ctx: AdapterContext): Promise<DiscoveredModel[]> {
    const { body } = await requestJson(this.endpoint(ctx, '/v1/models'), {
      method: 'POST',
      body: this.envelope(ctx, {
        model: '',
        messages: [],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const models = (body as { models?: DiscoveredModel[] }).models ?? [];
    return models;
  }

  async test(ctx: AdapterContext): Promise<ProviderTestResult> {
    const started = Date.now();
    const { body } = await requestJson(this.endpoint(ctx, '/v1/test'), {
      method: 'POST',
      body: this.envelope(ctx, { model: '', messages: [] }),
      signal: AbortSignal.timeout(20_000),
    });
    const result = body as { ok?: boolean; detail?: string };
    return {
      ok: result.ok ?? true,
      latencyMs: Date.now() - started,
      detail: result.detail ?? 'External adapter responded',
    };
  }
}
