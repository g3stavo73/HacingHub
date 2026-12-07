import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  conversationInputSchema,
  conversationPatchSchema,
  sendMessageSchema,
  type ConversationDetail,
} from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { ConversationRow, MessageRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { notFound } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import {
  appendUserMessage,
  completeAssistant,
  streamAssistant,
  toMessageView,
} from '../services/chat.js';
import {
  conversationAggregate,
  toConversationView,
} from '../services/conversations.js';
import { listModelsForUser } from '../services/models.js';

function conversationOrThrow(ctx: AppContext, userId: string, id: string): ConversationRow {
  const row = ctx.db.get<ConversationRow>(
    'SELECT * FROM conversations WHERE id = ? AND user_id = ?',
    id,
    userId,
  );
  if (!row) throw notFound('Conversation not found');
  return row;
}

function initSse(reply: FastifyReply): void {
  reply.hijack();
  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  reply.raw.write(': connected\n\n');
}

function sendSse(reply: FastifyReply, event: string, data: unknown): void {
  if (reply.raw.writableEnded) return;
  reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function registerConversationRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/conversations', async (request) => {
    const query = request.query as { archived?: string; search?: string; limit?: string };
    const archived = query.archived === 'true' ? 1 : 0;
    const limit = Math.min(200, Math.max(1, Number(query.limit ?? 100) || 100));
    const params: unknown[] = [request.user!.id, archived];
    let sql = `SELECT c.*,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
        (SELECT COALESCE(SUM(m.cost_usd),0) FROM messages m WHERE m.conversation_id = c.id) AS total_cost_usd,
        (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS last_message_at
      FROM conversations c WHERE c.user_id = ? AND c.archived = ?`;
    if (query.search) {
      sql += ' AND c.title LIKE ?';
      params.push(`%${query.search.slice(0, 100)}%`);
    }
    sql += ' ORDER BY c.pinned DESC, COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id), c.updated_at) DESC LIMIT ?';
    params.push(limit);
    const rows = ctx.db.all<Parameters<typeof toConversationView>[2]>(sql, ...params);
    return rows.map((row) => toConversationView(ctx.db, request.user!.id, row));
  });

  app.post('/conversations', async (request, reply) => {
    const input = parseBody(conversationInputSchema, request.body);
    const models = listModelsForUser(ctx.db, request.user!.id);
    const settings = ctx.db.get<{ data: string }>('SELECT data FROM settings WHERE user_id = ?', request.user!.id);
    let defaultModel: string | null = null;
    try {
      const parsed = settings ? (JSON.parse(settings.data) as { defaultModelRecordId?: string }) : {};
      if (parsed.defaultModelRecordId && models.some((m) => m.id === parsed.defaultModelRecordId)) {
        defaultModel = parsed.defaultModelRecordId;
      }
    } catch {
      defaultModel = null;
    }
    const modelRecordId = input.modelRecordId ?? defaultModel ?? models[0]?.id ?? null;
    const id = newId('cnv');
    const createdAt = now();
    ctx.db.run(
      `INSERT INTO conversations
        (id, user_id, title, model_record_id, system_prompt, params, pinned, archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      id,
      request.user!.id,
      input.title ?? 'New conversation',
      modelRecordId,
      input.systemPrompt ?? '',
      JSON.stringify(input.params ?? {}),
      input.pinned ? 1 : 0,
      createdAt,
      createdAt,
    );
    audit(ctx.db, request.user!.id, 'conversation.create', 'conversation', id, null, request.ip);
    const aggregate = conversationAggregate(ctx.db, request.user!.id, id);
    if (!aggregate) throw new Error('Failed to create conversation');
    return reply.code(201).send(toConversationView(ctx.db, request.user!.id, aggregate));
  });

  app.get('/conversations/:id', async (request) => {
    const { id } = request.params as { id: string };
    conversationOrThrow(ctx, request.user!.id, id);
    const aggregate = conversationAggregate(ctx.db, request.user!.id, id);
    if (!aggregate) throw notFound('Conversation not found');
    const messages = ctx.db.all<MessageRow>(
      'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC',
      id,
    );
    const detail: ConversationDetail = {
      ...toConversationView(ctx.db, request.user!.id, aggregate),
      messages: messages.map(toMessageView),
    };
    return detail;
  });

  app.patch('/conversations/:id', async (request) => {
    const { id } = request.params as { id: string };
    const current = conversationOrThrow(ctx, request.user!.id, id);
    const input = parseBody(conversationPatchSchema, request.body);
    ctx.db.run(
      `UPDATE conversations SET title = ?, model_record_id = ?, system_prompt = ?, params = ?,
         pinned = ?, archived = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      input.title ?? current.title,
      input.modelRecordId === undefined ? current.model_record_id : input.modelRecordId,
      input.systemPrompt === undefined ? current.system_prompt : input.systemPrompt,
      input.params === undefined ? current.params : JSON.stringify(input.params),
      input.pinned === undefined ? current.pinned : input.pinned ? 1 : 0,
      input.archived === undefined ? current.archived : input.archived ? 1 : 0,
      now(),
      id,
      request.user!.id,
    );
    const aggregate = conversationAggregate(ctx.db, request.user!.id, id);
    if (!aggregate) throw notFound('Conversation not found');
    return toConversationView(ctx.db, request.user!.id, aggregate);
  });

  app.delete('/conversations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    conversationOrThrow(ctx, request.user!.id, id);
    ctx.db.run('DELETE FROM conversations WHERE id = ? AND user_id = ?', id, request.user!.id);
    audit(ctx.db, request.user!.id, 'conversation.delete', 'conversation', id, null, request.ip);
    return reply.code(204).send();
  });

  app.post('/conversations/:id/messages', async (request) => {
    const { id } = request.params as { id: string };
    const conversation = conversationOrThrow(ctx, request.user!.id, id);
    const input = parseBody(sendMessageSchema, request.body);
    if (input.modelRecordId) {
      ctx.db.run('UPDATE conversations SET model_record_id = ? WHERE id = ?', input.modelRecordId, id);
    }
    const userMessage = appendUserMessage(ctx.db, conversation, input.content);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300_000);
    try {
      const assistant = await completeAssistant(ctx, request.user!.id, conversation, {
        modelRecordId: input.modelRecordId,
        params: input.params,
        signal: controller.signal,
      });
      return { userMessage: toMessageView(userMessage), assistantMessage: assistant };
    } finally {
      clearTimeout(timeout);
    }
  });

  app.post('/conversations/:id/messages/stream', async (request, reply) => {
    const { id } = request.params as { id: string };
    const conversation = conversationOrThrow(ctx, request.user!.id, id);
    const input = parseBody(sendMessageSchema, request.body);
    if (input.modelRecordId) {
      ctx.db.run('UPDATE conversations SET model_record_id = ? WHERE id = ?', input.modelRecordId, id);
    }
    const userMessage = appendUserMessage(ctx.db, conversation, input.content);
    initSse(reply);
    sendSse(reply, 'user', { message: toMessageView(userMessage) });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300_000);
    reply.raw.on('close', () => controller.abort());
    try {
      for await (const event of streamAssistant(ctx, request.user!.id, conversation, {
        modelRecordId: input.modelRecordId,
        params: input.params,
        signal: controller.signal,
      })) {
        sendSse(reply, event.event, event.data);
      }
    } finally {
      clearTimeout(timeout);
      if (!reply.raw.writableEnded) reply.raw.end();
    }
  });

  app.post('/conversations/:id/regenerate/stream', async (request, reply) => {
    const { id } = request.params as { id: string };
    const conversation = conversationOrThrow(ctx, request.user!.id, id);
    const body = (request.body ?? {}) as { modelRecordId?: string; params?: Record<string, unknown> };
    const last = ctx.db.get<MessageRow>(
      "SELECT * FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY created_at DESC LIMIT 1",
      id,
    );
    if (!last) throw notFound('No assistant message to regenerate');
    ctx.db.run('DELETE FROM messages WHERE id = ?', last.id);
    initSse(reply);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300_000);
    reply.raw.on('close', () => controller.abort());
    try {
      for await (const event of streamAssistant(ctx, request.user!.id, conversation, {
        modelRecordId: body.modelRecordId,
        params: body.params,
        signal: controller.signal,
      })) {
        sendSse(reply, event.event, event.data);
      }
    } finally {
      clearTimeout(timeout);
      if (!reply.raw.writableEnded) reply.raw.end();
    }
  });

  app.get('/conversations/:id/export', async (request) => {
    const { id } = request.params as { id: string };
    const conversation = conversationOrThrow(ctx, request.user!.id, id);
    const messages = ctx.db.all<MessageRow>(
      'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC',
      id,
    );
    return {
      format: 'hacinghub.conversation/v1',
      exportedAt: now(),
      conversation: {
        id: conversation.id,
        title: conversation.title,
        systemPrompt: conversation.system_prompt,
        params: JSON.parse(conversation.params),
        createdAt: conversation.created_at,
      },
      messages: messages.map(toMessageView),
    };
  });
}
