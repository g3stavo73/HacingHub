import type {
  ChatMessage,
  ChatParams,
  ChatStreamEvent,
  MessageView,
  ProviderKind,
  Usage,
} from '@hacinghub/shared';
import { estimateTokens } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { Database } from '../db/database.js';
import { parseJson } from '../db/database.js';
import type { ConversationRow, MessageRow, ModelRow, ProviderRow } from '../db/rows.js';
import { clip, newId, now, truncate } from '../lib/util.js';
import { adapterFor, adapterContextFor } from '../providers/index.js';
import type { AdapterResult } from '../providers/types.js';
import { costForModel, getModelForUser } from './models.js';
import { recordUsage } from './usage.js';

export function toMessageView(row: MessageRow): MessageView {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role as MessageView['role'],
    content: row.content,
    model: row.model,
    modelName: row.model_name,
    provider: row.provider,
    providerKind: (row.provider_kind as MessageView['providerKind']) ?? null,
    usage: parseJson<Usage | null>(row.usage, null),
    usageEstimated: Boolean(row.usage_estimated),
    costUsd: row.cost_usd,
    latencyMs: row.latency_ms,
    error: row.error,
    createdAt: row.created_at,
  };
}

export function appendUserMessage(
  db: Database,
  conversation: ConversationRow,
  content: string,
): MessageRow {
  const id = newId('msg');
  const createdAt = now();
  db.run(
    'INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)',
    id,
    conversation.id,
    'user',
    content,
    createdAt,
  );
  const title =
    conversation.title.trim() === '' || conversation.title === 'New conversation'
      ? clip(content, 60)
      : conversation.title;
  db.run('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?', title, createdAt, conversation.id);
  return {
    id,
    conversation_id: conversation.id,
    role: 'user',
    content,
    model: null,
    model_name: null,
    provider: null,
    provider_kind: null,
    usage: null,
    usage_estimated: 0,
    cost_usd: null,
    latency_ms: null,
    error: null,
    created_at: createdAt,
  };
}

export function buildHistory(
  db: Database,
  conversation: ConversationRow,
  model: ModelRow,
  params: ChatParams,
): ChatMessage[] {
  const rows = db.all<MessageRow>(
    'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC',
    conversation.id,
  );
  const messages: ChatMessage[] = [];
  if (conversation.system_prompt.trim()) {
    messages.push({ role: 'system', content: conversation.system_prompt });
  }
  for (const row of rows) {
    if (row.error && !row.content) continue;
    messages.push({ role: row.role as ChatMessage['role'], content: row.content });
  }
  if (model.context_window > 0) {
    const reserve =
      (params.maxTokens ?? model.max_output_tokens ?? 0) + estimateTokens(conversation.system_prompt) + 200;
    let total = messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
    let firstDroppable = conversation.system_prompt.trim() ? 1 : 0;
    while (total > model.context_window - reserve && messages.length - firstDroppable > 1) {
      const removed = messages[firstDroppable];
      if (!removed) break;
      total -= estimateTokens(removed.content);
      messages.splice(firstDroppable, 1);
    }
  }
  return messages;
}

export function resolveChatTarget(
  db: Database,
  userId: string,
  conversation: ConversationRow,
  overrideModelRecordId?: string,
): { model: ModelRow; provider: ProviderRow } {
  const modelRecordId = overrideModelRecordId ?? conversation.model_record_id;
  if (!modelRecordId) throw new Error('Conversation has no model selected');
  return getModelForUser(db, userId, modelRecordId);
}

export function mergedParams(conversation: ConversationRow, override?: ChatParams): ChatParams {
  return { ...parseJson<ChatParams>(conversation.params, {}), ...(override ?? {}) };
}

function persistAssistant(
  db: Database,
  input: {
    conversationId: string;
    content: string;
    model: string;
    modelName: string;
    provider: string;
    providerKind: string;
    usage: Usage | null;
    usageEstimated: boolean;
    costUsd: number | null;
    latencyMs: number;
    error: string | null;
  },
): MessageRow {
  const id = newId('msg');
  const createdAt = now();
  db.run(
    `INSERT INTO messages
      (id, conversation_id, role, content, model, model_name, provider, provider_kind, usage, usage_estimated, cost_usd, latency_ms, error, created_at)
     VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.conversationId,
    input.content,
    input.model,
    input.modelName,
    input.provider,
    input.providerKind,
    input.usage ? JSON.stringify(input.usage) : null,
    input.usageEstimated ? 1 : 0,
    input.costUsd,
    input.latencyMs,
    input.error,
    createdAt,
  );
  db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', createdAt, input.conversationId);
  return {
    id,
    conversation_id: input.conversationId,
    role: 'assistant',
    content: input.content,
    model: input.model,
    model_name: input.modelName,
    provider: input.provider,
    provider_kind: input.providerKind,
    usage: input.usage ? JSON.stringify(input.usage) : null,
    usage_estimated: input.usageEstimated ? 1 : 0,
    cost_usd: input.costUsd,
    latency_ms: input.latencyMs,
    error: input.error,
    created_at: createdAt,
  };
}

export async function* streamAssistant(
  ctx: AppContext,
  userId: string,
  conversation: ConversationRow,
  options: { modelRecordId?: string; params?: ChatParams; signal: AbortSignal },
): AsyncGenerator<ChatStreamEvent, void, unknown> {
  const { model, provider } = resolveChatTarget(ctx.db, userId, conversation, options.modelRecordId);
  const params = mergedParams(conversation, options.params);
  const messages = buildHistory(ctx.db, conversation, model, params);
  if (messages.length === 0) {
    yield { event: 'error', data: { message: 'Conversation has no messages', code: 'empty' } };
    return;
  }
  const adapter = adapterFor(provider.kind);
  const adapterCtx = await adapterContextFor(ctx, provider);
  const assistantId = newId('msg');
  const startedAt = Date.now();
  let firstTokenAt: number | null = null;
  let content = '';
  let usage: Usage | null = null;
  let usageEstimated = false;
  let finishReason: string | null = null;

  yield {
    event: 'start',
    data: {
      messageId: assistantId,
      model: model.model_id,
      modelName: model.display_name,
      provider: provider.name,
      providerKind: provider.kind as ProviderKind,
    },
  };

  try {
    const stream = adapter.chatStream(
      adapterCtx,
      {
        model: model.model_id,
        messages,
        temperature: params.temperature,
        topP: params.topP,
        maxTokens: params.maxTokens,
        stop: params.stop,
      },
      options.signal,
    );
    for await (const event of stream) {
      if (event.type === 'text') {
        if (firstTokenAt === null) firstTokenAt = Date.now();
        content += event.text;
        yield { event: 'delta', data: { text: event.text } };
      } else if (event.type === 'usage') {
        usage = event.usage;
      } else if (event.type === 'finish') {
        finishReason = event.reason;
      } else if (event.type === 'done') {
        content = event.result.content || content;
        usage = event.result.usage ?? usage;
        usageEstimated = event.result.usageEstimated;
        finishReason = event.result.finishReason ?? finishReason;
      }
    }
    const latencyMs = Date.now() - startedAt;
    if (!usage) {
      usage = {
        inputTokens: estimateTokens(messages.map((m) => m.content).join('\n')),
        outputTokens: estimateTokens(content),
        totalTokens:
          estimateTokens(messages.map((m) => m.content).join('\n')) + estimateTokens(content),
      };
      usageEstimated = true;
    }
    const costUsd = costForModel(usage, model);
    const row = persistAssistant(ctx.db, {
      conversationId: conversation.id,
      content,
      model: model.model_id,
      modelName: model.display_name,
      provider: provider.name,
      providerKind: provider.kind,
      usage,
      usageEstimated,
      costUsd,
      latencyMs,
      error: null,
    });
    recordUsage(ctx.db, {
      userId,
      providerId: provider.id,
      modelRecordId: model.id,
      providerName: provider.name,
      modelName: model.display_name,
      source: 'chat',
      sourceId: conversation.id,
      usage,
      costUsd,
      latencyMs,
    });
    yield { event: 'usage', data: { usage, costUsd: costUsd ?? 0, latencyMs } };
    yield { event: 'done', data: { message: toMessageView(row) } };
    void finishReason;
    void firstTokenAt;
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : String(error);
    const aborted = options.signal.aborted;
    const row = persistAssistant(ctx.db, {
      conversationId: conversation.id,
      content,
      model: model.model_id,
      modelName: model.display_name,
      provider: provider.name,
      providerKind: provider.kind,
      usage: usage ?? null,
      usageEstimated: usageEstimated || !usage,
      costUsd: null,
      latencyMs,
      error: aborted ? 'Request cancelled' : truncate(message, 1000),
    });
    yield {
      event: 'error',
      data: { message: aborted ? 'Request cancelled' : message, code: aborted ? 'cancelled' : 'provider_error' },
    };
    void row;
  }
}

export async function completeAssistant(
  ctx: AppContext,
  userId: string,
  conversation: ConversationRow,
  options: { modelRecordId?: string; params?: ChatParams; signal: AbortSignal },
): Promise<MessageView> {
  const { model, provider } = resolveChatTarget(ctx.db, userId, conversation, options.modelRecordId);
  const params = mergedParams(conversation, options.params);
  const messages = buildHistory(ctx.db, conversation, model, params);
  const adapter = adapterFor(provider.kind);
  const adapterCtx = await adapterContextFor(ctx, provider);
  const startedAt = Date.now();
  const result: AdapterResult = await adapter.chat(
    adapterCtx,
    {
      model: model.model_id,
      messages,
      temperature: params.temperature,
      topP: params.topP,
      maxTokens: params.maxTokens,
      stop: params.stop,
    },
    options.signal,
  );
  const latencyMs = Date.now() - startedAt;
  const usage =
    result.usage ??
    ({
      inputTokens: estimateTokens(messages.map((m) => m.content).join('\n')),
      outputTokens: estimateTokens(result.content),
      totalTokens: estimateTokens(messages.map((m) => m.content).join('\n')) + estimateTokens(result.content),
    } satisfies Usage);
  const costUsd = costForModel(usage, model);
  const row = persistAssistant(ctx.db, {
    conversationId: conversation.id,
    content: result.content,
    model: model.model_id,
    modelName: model.display_name,
    provider: provider.name,
    providerKind: provider.kind,
    usage,
    usageEstimated: result.usageEstimated,
    costUsd,
    latencyMs,
    error: null,
  });
  recordUsage(ctx.db, {
    userId,
    providerId: provider.id,
    modelRecordId: model.id,
    providerName: provider.name,
    modelName: model.display_name,
    source: 'chat',
    sourceId: conversation.id,
    usage,
    costUsd,
    latencyMs,
  });
  return toMessageView(row);
}
