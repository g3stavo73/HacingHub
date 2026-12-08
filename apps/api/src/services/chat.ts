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
import { ConversationContextStore } from './conversationContext.js';

export function toMessageView(row: MessageRow): MessageView {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role as MessageView['role'],
    content: row.content,
    reasoning: row.reasoning ?? null,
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
    reasoning: null,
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
  const projectNote = conversation.project_slug
    ? `Project folder: projects/${conversation.project_slug} (relative to the user's workspace). Keep this conversation's files in that folder and refer to them by that relative path.`
    : '';
  const systemPrompt = [conversation.system_prompt.trim(), projectNote].filter(Boolean).join('\n\n');
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  for (const row of rows) {
    if (row.error && !row.content) continue;
    messages.push({ role: row.role as ChatMessage['role'], content: row.content });
  }
  if (model.context_window > 0) {
    const reserve =
      (params.maxTokens ?? model.max_output_tokens ?? 0) + estimateTokens(systemPrompt) + 200;
    let total = messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
    let firstDroppable = systemPrompt ? 1 : 0;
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
    reasoning: string | null;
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
      (id, conversation_id, role, content, reasoning, model, model_name, provider, provider_kind, usage, usage_estimated, cost_usd, latency_ms, error, created_at)
     VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.conversationId,
    input.content,
    input.reasoning,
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
    reasoning: input.reasoning,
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

/**
 * Best-effort mirror of one chat message into the conversation's
 * per-conversation context store (`ConversationContextStore`).
 *
 * Never throws and never delays the chat response: a store failure (unknown
 * or foreign conversation, unwritable data dir, corrupt file, ...) is
 * swallowed so the chat itself always succeeds. Only user and assistant
 * messages are mirrored — system prompts are never written to the store.
 * A missing/empty user id or conversation id is skipped silently.
 */
export function mirrorMessageToContext(
  ctx: AppContext,
  userId: string,
  conversationId: string,
  role: 'user' | 'assistant',
  content: string,
): void {
  if (!userId || !conversationId || typeof content !== 'string') return;
  try {
    const store = new ConversationContextStore(ctx.db, { dataDir: ctx.config.dataDir });
    store.append(userId, conversationId, role, content);
  } catch {
    // Best effort only: the chat response must never fail because the
    // context store is unavailable.
  }
}

/**
 * Mirror the conversation's latest saved user message into its context
 * store, unless it is already there.
 *
 * The send-message routes persist the user message and then call
 * `completeAssistant`/`streamAssistant`, so the latest user row is the one
 * that was just saved. The regenerate route calls `streamAssistant` without
 * saving a new user message — there the latest user message is already the
 * store's most recent user entry, and mirroring it again would duplicate
 * it, so it is skipped. (A user re-sending byte-identical text is skipped
 * the same way; the assistant reply is still mirrored.) Best effort only:
 * never throws.
 */
export function mirrorLatestUserMessage(
  ctx: AppContext,
  userId: string,
  conversation: ConversationRow,
): void {
  if (!userId || !conversation?.id) return;
  try {
    const latest = ctx.db.get<MessageRow>(
      "SELECT * FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY rowid DESC LIMIT 1",
      conversation.id,
    );
    if (!latest) return;
    const store = new ConversationContextStore(ctx.db, { dataDir: ctx.config.dataDir });
    const firstPage = store.read(userId, conversation.id, { limit: 500, offset: 0 });
    let entries = firstPage.entries;
    if (firstPage.totalEntries > entries.length) {
      // Long store: the most recent user entry lives in the tail, not the
      // first page. (The store caps reads at 500 entries per call.)
      entries = store.read(userId, conversation.id, {
        limit: 500,
        offset: firstPage.totalEntries - 500,
      }).entries;
    }
    for (let i = entries.length - 1; i >= 0; i--) {
      if (entries[i]!.role === 'user') {
        if (entries[i]!.content === latest.content) return; // Already mirrored.
        break;
      }
    }
    store.append(userId, conversation.id, 'user', latest.content);
  } catch {
    // Best effort only — see mirrorMessageToContext.
  }
}

export async function* streamAssistant(
  ctx: AppContext,
  userId: string,
  conversation: ConversationRow,
  options: { modelRecordId?: string; params?: ChatParams; signal: AbortSignal },
): AsyncGenerator<ChatStreamEvent, void, unknown> {
  // The send-message routes persist the user message just before calling
  // this, so mirror it into the conversation's context store up front: the
  // user turn is context even if the provider call then fails. Best effort
  // only — a store failure never fails the chat.
  mirrorLatestUserMessage(ctx, userId, conversation);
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
  let reasoning = '';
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
      } else if (event.type === 'reasoning') {
        reasoning += event.text;
        yield { event: 'reasoning', data: { text: event.text } };
      } else if (event.type === 'usage') {
        usage = event.usage;
      } else if (event.type === 'finish') {
        finishReason = event.reason;
      } else if (event.type === 'done') {
        content = event.result.content || content;
        reasoning = event.result.reasoning ?? reasoning;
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
      reasoning: reasoning || null,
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
    // Mirror the completed assistant reply into the conversation's context
    // store. Best effort only — it never changes the streamed events.
    mirrorMessageToContext(ctx, userId, conversation.id, 'assistant', content);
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
      reasoning: reasoning || null,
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
    // A failed/aborted stream may still have produced partial content; that
    // partial reply is real context, so mirror it when there is any.
    if (content) mirrorMessageToContext(ctx, userId, conversation.id, 'assistant', content);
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
  // See streamAssistant: mirror the just-saved user message up front, so
  // the user turn is recorded even if the provider call then fails.
  mirrorLatestUserMessage(ctx, userId, conversation);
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
    reasoning: result.reasoning ?? null,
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
  // Mirror the completed assistant reply into the conversation's context
  // store. Best effort only — it never changes the returned message.
  mirrorMessageToContext(ctx, userId, conversation.id, 'assistant', result.content);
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
