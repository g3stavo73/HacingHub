import type { ChatMessage, DiscoveredModel, Usage } from '@hacinghub/shared';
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

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    finishReason?: string | null;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function headers(ctx: AdapterContext): Record<string, string> {
  return {
    ...(ctx.apiKey ? { 'x-goog-api-key': ctx.apiKey } : {}),
    ...ctx.headers,
  };
}

function modelPath(model: string): string {
  return model.startsWith('models/') ? model : `models/${model}`;
}

function usageOf(meta: GeminiResponse['usageMetadata']): Usage | null {
  if (!meta) return null;
  const input = Number(meta.promptTokenCount ?? 0);
  const output = Number(meta.candidatesTokenCount ?? 0);
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: Number(meta.totalTokenCount ?? input + output),
  };
}

function buildPayload(
  request: AdapterChatRequest,
  includeThoughts = false,
): Record<string, unknown> {
  const system = request.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const contents = request.messages
    .filter((m) => m.role !== 'system')
    .map((m: ChatMessage) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
  return {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    generationConfig: {
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.topP !== undefined ? { topP: request.topP } : {}),
      ...(request.maxTokens !== undefined ? { maxOutputTokens: request.maxTokens } : {}),
      ...(request.stop?.length ? { stopSequences: request.stop } : {}),
      ...(includeThoughts ? { thinkingConfig: { includeThoughts: true } } : {}),
    },
  };
}

function partsOf(response: GeminiResponse): Array<{ text?: string; thought?: boolean }> {
  return response.candidates?.[0]?.content?.parts ?? [];
}

function textOf(response: GeminiResponse, thought = false): string {
  return partsOf(response)
    .filter((part) => Boolean(part.thought) === thought)
    .map((part) => part.text ?? '')
    .join('');
}

export class GeminiAdapter implements ProviderAdapter {
  readonly kind = 'gemini';

  async chat(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): Promise<AdapterResult> {
    const { body } = await requestJson(
      `${ctx.baseUrl}/v1beta/${modelPath(request.model)}:generateContent`,
      {
        method: 'POST',
        headers: headers(ctx),
        body: buildPayload(request, Boolean(ctx.config.thinking)),
        signal,
      },
    );
    const response = body as GeminiResponse;
    return {
      content: textOf(response),
      reasoning: textOf(response, true) || null,
      usage: usageOf(response.usageMetadata),
      usageEstimated: !response.usageMetadata,
      finishReason: response.candidates?.[0]?.finishReason ?? null,
    };
  }

  async *chatStream(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): AsyncGenerator<AdapterEvent, void, unknown> {
    const response = await requestStream(
      `${ctx.baseUrl}/v1beta/${modelPath(request.model)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: headers(ctx),
        body: buildPayload(request, Boolean(ctx.config.thinking)),
        signal,
      },
    );
    let content = '';
    let reasoning = '';
    let usage: Usage | null = null;
    let finishReason: string | null = null;
    for await (const message of parseSse(response.body as ReadableStream<Uint8Array>)) {
      let chunk: GeminiResponse;
      try {
        chunk = JSON.parse(message.data) as GeminiResponse;
      } catch {
        continue;
      }
      for (const part of partsOf(chunk)) {
        if (!part.text) continue;
        if (part.thought) {
          reasoning += part.text;
          yield { type: 'reasoning', text: part.text };
        } else {
          content += part.text;
          yield { type: 'text', text: part.text };
        }
      }
      const maybeUsage = usageOf(chunk.usageMetadata);
      if (maybeUsage) {
        usage = maybeUsage;
        yield { type: 'usage', usage: maybeUsage };
      }
      if (chunk.candidates?.[0]?.finishReason) {
        finishReason = chunk.candidates[0].finishReason ?? null;
      }
    }
    yield { type: 'finish', reason: finishReason };
    yield {
      type: 'done',
      result: { content, reasoning: reasoning || null, usage, usageEstimated: !usage, finishReason },
    };
  }

  async listModels(ctx: AdapterContext): Promise<DiscoveredModel[]> {
    const { body } = await requestJson(`${ctx.baseUrl}/v1beta/models`, {
      headers: headers(ctx),
      signal: AbortSignal.timeout(30_000),
    });
    const data =
      (body as { models?: Array<{ name?: string; displayName?: string; inputTokenLimit?: number; outputTokenLimit?: number }> })
        .models ?? [];
    return data
      .filter((item) => typeof item.name === 'string')
      .map((item) => ({
        modelId: (item.name as string).replace(/^models\//, ''),
        displayName: item.displayName ?? (item.name as string),
        contextWindow: item.inputTokenLimit,
        maxOutputTokens: item.outputTokenLimit,
        capabilities: ['streaming'],
      }));
  }

  async test(ctx: AdapterContext): Promise<ProviderTestResult> {
    const started = Date.now();
    const { body } = await requestJson(`${ctx.baseUrl}/v1beta/models`, {
      headers: headers(ctx),
      signal: AbortSignal.timeout(20_000),
    });
    const count = (body as { models?: unknown[] }).models?.length ?? 0;
    return {
      ok: true,
      latencyMs: Date.now() - started,
      detail: `Reachable; ${count} models reported`,
    };
  }
}
