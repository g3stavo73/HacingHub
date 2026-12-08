import type { ChatMessage, DiscoveredModel, Usage } from '@hacinghub/shared';
import { firstText } from '../lib/util.js';
import { requestJson, requestStream } from './http.js';
import { parseSse } from './sse.js';
import { ProviderError } from './types.js';
import type {
  AdapterChatRequest,
  AdapterContext,
  AdapterEvent,
  AdapterResult,
  ProviderAdapter,
  ProviderTestResult,
} from './types.js';

interface OpenAiChoice {
  message?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown };
  delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown };
  finish_reason?: string | null;
}

interface OpenAiResponse {
  choices?: OpenAiChoice[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string };
}

function usageOf(raw: OpenAiResponse['usage']): Usage | null {
  if (!raw) return null;
  const input = Number(raw.prompt_tokens ?? 0);
  const output = Number(raw.completion_tokens ?? 0);
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: Number(raw.total_tokens ?? input + output),
  };
}

function headers(ctx: AdapterContext): Record<string, string> {
  return {
    ...(ctx.apiKey ? { authorization: `Bearer ${ctx.apiKey}` } : {}),
    ...(ctx.organization ? { 'openai-organization': ctx.organization } : {}),
    ...ctx.headers,
  };
}

function streamUsageEnabled(ctx: AdapterContext): boolean {
  const configured = ctx.config.supportsStreamUsage;
  return configured === undefined ? ctx.providerKind === 'openai' : Boolean(configured);
}

function payload(
  request: AdapterChatRequest,
  stream: boolean,
  ctx: AdapterContext,
): Record<string, unknown> {
  return {
    model: request.model,
    messages: request.messages.map((m: ChatMessage) => ({
      role: m.role,
      content: m.content,
      ...(m.name ? { name: m.name } : {}),
    })),
    ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(request.topP !== undefined ? { top_p: request.topP } : {}),
    ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
    ...(request.stop?.length ? { stop: request.stop } : {}),
    stream,
    ...(stream && streamUsageEnabled(ctx) ? { stream_options: { include_usage: true } } : {}),
  };
}

function isMissingModelListing(error: unknown): boolean {
  return error instanceof ProviderError && (error.statusCode === 404 || error.statusCode === 405);
}

export class OpenAiAdapter implements ProviderAdapter {
  readonly kind = 'openai';

  async chat(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): Promise<AdapterResult> {
    const { body } = await requestJson(`${ctx.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: headers(ctx),
      body: payload(request, false, ctx),
      signal,
    });
    const response = body as OpenAiResponse;
    if (response.error) throw new Error(response.error.message ?? 'Provider returned an error');
    const choice = response.choices?.[0];
    return {
      content: firstText(choice?.message?.content),
      reasoning:
        firstText(choice?.message?.reasoning_content) ||
        firstText(choice?.message?.reasoning) ||
        null,
      usage: usageOf(response.usage),
      usageEstimated: !response.usage,
      finishReason: choice?.finish_reason ?? null,
    };
  }

  async *chatStream(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): AsyncGenerator<AdapterEvent, void, unknown> {
    const response = await requestStream(`${ctx.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: headers(ctx),
      body: payload(request, true, ctx),
      signal,
    });
    let content = '';
    let reasoning = '';
    let usage: Usage | null = null;
    let finishReason: string | null = null;
    for await (const message of parseSse(response.body as ReadableStream<Uint8Array>)) {
      if (message.data === '[DONE]') break;
      let chunk: OpenAiResponse;
      try {
        chunk = JSON.parse(message.data) as OpenAiResponse;
      } catch {
        continue;
      }
      if (chunk.error) throw new Error(chunk.error.message ?? 'Provider stream error');
      const choice = chunk.choices?.[0];
      const reasoningDelta =
        firstText(choice?.delta?.reasoning_content) || firstText(choice?.delta?.reasoning);
      if (reasoningDelta) {
        reasoning += reasoningDelta;
        yield { type: 'reasoning', text: reasoningDelta };
      }
      const delta = firstText(choice?.delta?.content);
      if (delta) {
        content += delta;
        yield { type: 'text', text: delta };
      }
      const maybeUsage = usageOf(chunk.usage);
      if (maybeUsage) {
        usage = maybeUsage;
        yield { type: 'usage', usage: maybeUsage };
      }
      if (choice?.finish_reason) {
        finishReason = choice.finish_reason ?? null;
      }
    }
    yield { type: 'finish', reason: finishReason };
    yield {
      type: 'done',
      result: { content, reasoning: reasoning || null, usage, usageEstimated: !usage, finishReason },
    };
  }

  async listModels(ctx: AdapterContext): Promise<DiscoveredModel[]> {
    try {
      const { body } = await requestJson(`${ctx.baseUrl}/models`, {
        headers: headers(ctx),
        signal: AbortSignal.timeout(30_000),
      });
      const data = (body as { data?: Array<{ id?: string; owned_by?: string }> }).data ?? [];
      return data
        .filter((item) => typeof item.id === 'string')
        .map((item) => ({
          modelId: item.id as string,
          displayName: item.id as string,
          capabilities: ['streaming'],
          metadata: item.owned_by ? { ownedBy: item.owned_by } : {},
        }));
    } catch (error) {
      if (isMissingModelListing(error)) return [];
      throw error;
    }
  }

  async test(ctx: AdapterContext): Promise<ProviderTestResult> {
    const started = Date.now();
    try {
      const { body } = await requestJson(`${ctx.baseUrl}/models`, {
        headers: headers(ctx),
        signal: AbortSignal.timeout(20_000),
      });
      const count = (body as { data?: unknown[] }).data?.length ?? 0;
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail: `Reachable; ${count} models reported`,
      };
    } catch (error) {
      if (!isMissingModelListing(error)) throw error;
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail: 'Reachable; this endpoint does not expose a model list',
      };
    }
  }
}
