import type { ChatMessage, DiscoveredModel, Usage } from '@hacinghub/shared';
import { firstText } from '../lib/util.js';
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

const ANTHROPIC_VERSION = '2023-06-01';

function headers(ctx: AdapterContext): Record<string, string> {
  return {
    ...(ctx.apiKey ? { 'x-api-key': ctx.apiKey } : {}),
    'anthropic-version': String(ctx.config.anthropicVersion ?? ANTHROPIC_VERSION),
    ...ctx.headers,
  };
}

function buildPayload(
  request: AdapterChatRequest,
  stream: boolean,
  thinking?: { budgetTokens: number },
): Record<string, unknown> {
  const system = request.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const messages = request.messages
    .filter((m) => m.role !== 'system')
    .map((m: ChatMessage) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    }));
  return {
    model: request.model,
    // Extended thinking requires max_tokens > budget_tokens and rejects
    // temperature/top_p, so raise the limit and drop sampling when enabled.
    max_tokens: thinking
      ? Math.max(request.maxTokens ?? 1024, thinking.budgetTokens + 1024)
      : request.maxTokens ?? 1024,
    ...(system ? { system } : {}),
    messages,
    ...(!thinking && request.temperature !== undefined ? { temperature: request.temperature } : {}),
    ...(!thinking && request.topP !== undefined ? { top_p: request.topP } : {}),
    ...(request.stop?.length ? { stop_sequences: request.stop } : {}),
    ...(thinking ? { thinking: { type: 'enabled', budget_tokens: thinking.budgetTokens } } : {}),
    stream,
  };
}

/**
 * Extended thinking is opt-in per provider (`config.thinking` = true, or an
 * object with `budgetTokens`) because models that do not support it reject
 * the request. When the provider emits thinking anyway, the adapter still
 * surfaces it — nothing is invented when there is none.
 */
function thinkingConfig(ctx: AdapterContext): { budgetTokens: number } | undefined {
  const raw = ctx.config.thinking;
  if (raw === true) return { budgetTokens: 4096 };
  if (raw && typeof raw === 'object') {
    const budget = Number((raw as { budgetTokens?: unknown }).budgetTokens ?? 4096);
    return { budgetTokens: Number.isFinite(budget) && budget >= 1024 ? budget : 4096 };
  }
  return undefined;
}

function usageOf(input?: number, output?: number): Usage | null {
  if (input === undefined && output === undefined) return null;
  const i = Number(input ?? 0);
  const o = Number(output ?? 0);
  return { inputTokens: i, outputTokens: o, totalTokens: i + o };
}

export class AnthropicAdapter implements ProviderAdapter {
  readonly kind = 'anthropic';

  async chat(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): Promise<AdapterResult> {
    const { body } = await requestJson(`${ctx.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: headers(ctx),
      body: buildPayload(request, false, thinkingConfig(ctx)),
      signal,
    });
    const response = body as {
      content?: Array<{ type?: string; text?: string; thinking?: string }>;
      stop_reason?: string | null;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const content = (response.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    const reasoning = (response.content ?? [])
      .filter((block) => block.type === 'thinking')
      .map((block) => block.thinking ?? '')
      .join('');
    return {
      content,
      reasoning: reasoning || null,
      usage: usageOf(response.usage?.input_tokens, response.usage?.output_tokens),
      usageEstimated: !response.usage,
      finishReason: response.stop_reason ?? null,
    };
  }

  async *chatStream(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): AsyncGenerator<AdapterEvent, void, unknown> {
    const response = await requestStream(`${ctx.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: headers(ctx),
      body: buildPayload(request, true, thinkingConfig(ctx)),
      signal,
    });
    let content = '';
    let reasoning = '';
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;
    let finishReason: string | null = null;
    for await (const message of parseSse(response.body as ReadableStream<Uint8Array>)) {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(message.data) as Record<string, unknown>;
      } catch {
        continue;
      }
      const type = String(event.type ?? message.event ?? '');
      if (type === 'message_start') {
        const usage = (event.message as { usage?: { input_tokens?: number } } | undefined)?.usage;
        if (usage?.input_tokens !== undefined) inputTokens = usage.input_tokens;
      } else if (type === 'content_block_delta') {
        const delta = event.delta as
          | { type?: string; text?: string; thinking?: string }
          | undefined;
        if (delta?.type === 'text_delta' && delta.text) {
          content += delta.text;
          yield { type: 'text', text: delta.text };
        } else if (delta?.type === 'thinking_delta' && delta.thinking) {
          reasoning += delta.thinking;
          yield { type: 'reasoning', text: delta.thinking };
        }
      } else if (type === 'message_delta') {
        const usage = event.usage as { output_tokens?: number } | undefined;
        if (usage?.output_tokens !== undefined) outputTokens = usage.output_tokens;
        const delta = event.delta as { stop_reason?: string | null } | undefined;
        if (delta?.stop_reason) finishReason = delta.stop_reason;
      } else if (type === 'error') {
        const error = event.error as { message?: string } | undefined;
        throw new Error(error?.message ?? 'Anthropic stream error');
      }
    }
    const usage = usageOf(inputTokens, outputTokens);
    if (usage) yield { type: 'usage', usage };
    yield { type: 'finish', reason: finishReason };
    yield {
      type: 'done',
      result: { content, reasoning: reasoning || null, usage, usageEstimated: !usage, finishReason },
    };
  }

  async listModels(ctx: AdapterContext): Promise<DiscoveredModel[]> {
    const { body } = await requestJson(`${ctx.baseUrl}/v1/models`, {
      headers: headers(ctx),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (body as { data?: Array<{ id?: string; display_name?: string }> }).data ?? [];
    return data
      .filter((item) => typeof item.id === 'string')
      .map((item) => ({
        modelId: item.id as string,
        displayName: item.display_name ?? (item.id as string),
        capabilities: ['streaming'],
      }));
  }

  async test(ctx: AdapterContext): Promise<ProviderTestResult> {
    const started = Date.now();
    const { body } = await requestJson(`${ctx.baseUrl}/v1/models`, {
      headers: headers(ctx),
      signal: AbortSignal.timeout(20_000),
    });
    const count = (body as { data?: unknown[] }).data?.length ?? 0;
    return {
      ok: true,
      latencyMs: Date.now() - started,
      detail: `Reachable; ${count} models reported`,
    };
  }
}
