import type { DiscoveredModel, Usage } from '@hacinghub/shared';
import { createHash } from 'node:crypto';
import { sleep } from '../lib/util.js';
import type {
  AdapterChatRequest,
  AdapterContext,
  AdapterEvent,
  AdapterResult,
  ProviderAdapter,
  ProviderTestResult,
} from './types.js';

/**
 * Deterministic local provider. It never contacts a network and always reports
 * itself as a mock so that simulated output is never mistaken for a real model.
 */

/**
 * The fixed demo catalog: the two demo models every fresh account is seeded
 * with. Discovery returns exactly these — the mock adapter has no upstream
 * model list to query, and returning [] made "Discover models" a dead end
 * for the demo provider. Both entries are labelled demo in their metadata;
 * their responses are canned, not real model output.
 */
export const DEMO_CATALOG: DiscoveredModel[] = [
  {
    modelId: 'demo-general',
    displayName: 'Demo General',
    capabilities: ['streaming'],
    metadata: { demo: true, purpose: 'general' },
  },
  {
    modelId: 'demo-coder',
    displayName: 'Demo Coder',
    capabilities: ['streaming'],
    metadata: { demo: true, purpose: 'coding' },
  },
];
export class MockAdapter implements ProviderAdapter {
  readonly kind = 'mock';

  private compose(ctx: AdapterContext, request: AdapterChatRequest): string {
    const digest = createHash('sha256')
      .update(`${request.model}:${request.messages.map((m) => `${m.role}:${m.content}`).join('|')}`)
      .digest('hex')
      .slice(0, 8);
    const lastUser = [...request.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const excerpt = lastUser.length > 280 ? `${lastUser.slice(0, 280)}…` : lastUser;
    return [
      `[mock:${ctx.providerName}/${request.model} id=${digest}]`,
      '',
      'This is a deterministic local response generated without contacting any external service.',
      '',
      `Request excerpt: ${excerpt || '(empty)'}`,
      '',
      'Structure check:',
      '1. The mock provider exercises the full streaming, persistence and usage pipeline.',
      '2. Token counts shown for this provider are estimates, not vendor-reported values.',
      '3. Configure a real provider to compare actual model behaviour.',
    ].join('\n');
  }

  async chat(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): Promise<AdapterResult> {
    const content = this.compose(ctx, request);
    const inputTokens = Math.max(1, Math.ceil(request.messages.reduce((n, m) => n + m.content.length, 0) / 4));
    const outputTokens = Math.max(1, Math.ceil(content.length / 4));
    if (signal.aborted) throw new Error('aborted');
    await sleep(Number(ctx.config.latencyMs ?? 120), signal);
    return {
      content,
      usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
      usageEstimated: true,
      finishReason: 'stop',
    };
  }

  async *chatStream(
    ctx: AdapterContext,
    request: AdapterChatRequest,
    signal: AbortSignal,
  ): AsyncGenerator<AdapterEvent, void, unknown> {
    const content = this.compose(ctx, request);
    const inputTokens = Math.max(1, Math.ceil(request.messages.reduce((n, m) => n + m.content.length, 0) / 4));
    const words = content.split(/(\s+)/);
    let emitted = '';
    for (const word of words) {
      if (signal.aborted) throw new Error('aborted');
      emitted += word;
      if (word.trim()) yield { type: 'text', text: word };
      await sleep(Number(ctx.config.chunkDelayMs ?? 12), signal);
    }
    const outputTokens = Math.max(1, Math.ceil(emitted.length / 4));
    const usage: Usage = { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
    yield { type: 'usage', usage };
    yield { type: 'finish', reason: 'stop' };
    yield {
      type: 'done',
      result: { content: emitted, usage, usageEstimated: true, finishReason: 'stop' },
    };
  }

  async listModels(): Promise<DiscoveredModel[]> {
    return DEMO_CATALOG.map((model) => ({ ...model, metadata: { ...model.metadata } }));
  }

  async test(): Promise<ProviderTestResult> {
    return { ok: true, latencyMs: 0, detail: 'Local deterministic mock provider is always available' };
  }
}
