import type { ConversationDetail, ConversationView, MessageView } from '@hacinghub/shared';
import { flagBool, flagFalse, flagNumber, flagString, requireFlag } from '../args.js';
import {
  color,
  formatConversationMarkdown,
  formatCost,
  formatNumber,
  line,
  printJson,
  printKeyValues,
  printTable,
  timeAgo,
  truncate,
  type ConversationExport,
} from '../format.js';
import { readStdin, readTextFile, resolveConversation, resolveModel } from '../util.js';
import type { CommandContext } from './context.js';

async function resolveSystemPrompt(ctx: CommandContext): Promise<string | undefined> {
  const inline = flagString(ctx.flags, 'system');
  const file = flagString(ctx.flags, 'system-file');
  if (inline && file) throw new Error('Use either --system or --system-file, not both');
  if (file) return readTextFile(file, 'system prompt file') || undefined;
  return inline || undefined;
}

function messageLine(message: MessageView): string {
  const role = message.role === 'assistant' ? color.cyan('assistant') : color.green(message.role);
  const model = message.modelName ? color.dim(` [${message.modelName}]`) : '';
  const usage = message.usage ? color.dim(` · ${formatNumber(message.usage.totalTokens)} tok · ${formatCost(message.costUsd)}`) : '';
  return `${role}${model}${usage}\n${message.content}`;
}

export async function chatCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action === 'list') return listConversations(ctx);
  if (action === 'new') return newConversation(ctx);
  if (action === 'send' || action === 'ask') return sendMessage(ctx);
  if (action === 'show' || action === 'open') return showConversation(ctx);
  if (action === 'delete' || action === 'rm') return deleteConversation(ctx);
  if (action === 'export') return exportConversation(ctx);
  if (action === 'title' || action === 'rename') return renameConversation(ctx);
  if (action === 'model') return setConversationModel(ctx);
  if (action === 'archive') return archiveConversation(ctx, true);
  if (action === 'unarchive') return archiveConversation(ctx, false);
  throw new Error(`Unknown chat action: ${action}`);
}

async function listConversations(ctx: CommandContext): Promise<void> {
  const conversations = await ctx.client.request<ConversationView[]>('GET', '/conversations', {
    query: {
      archived: flagBool(ctx.flags, 'archived'),
      search: flagString(ctx.flags, 'search'),
      limit: flagNumber(ctx.flags, 'limit') ?? 100,
    },
  });
  if (ctx.runtime.json) {
    printJson(conversations);
    return;
  }
  if (!conversations.length) {
    line(color.dim('No conversations. Start one with: hacinghub chat new --title "My thread"'));
    return;
  }
  printTable(
    ['ID', 'TITLE', 'MODEL', 'MESSAGES', 'COST', 'UPDATED'],
    conversations.map((conversation) => [
      conversation.id,
      truncate(conversation.title, 34),
      conversation.model?.displayName ?? '—',
      String(conversation.messageCount),
      formatCost(conversation.totalCostUsd),
      timeAgo(conversation.lastMessageAt ?? conversation.updatedAt),
    ]),
    { align: ['left', 'left', 'left', 'right', 'right', 'left'], maxWidth: [30, 34, 22, 8, 12, 12] },
  );
}

async function newConversation(ctx: CommandContext): Promise<void> {
  const modelQuery = flagString(ctx.flags, 'model');
  const model = modelQuery ? await resolveModel(ctx.client, modelQuery) : null;
  const systemPrompt = await resolveSystemPrompt(ctx);
  const conversation = await ctx.client.request<ConversationView>('POST', '/conversations', {
    body: {
      ...(flagString(ctx.flags, 'title') ? { title: flagString(ctx.flags, 'title') } : {}),
      ...(model ? { modelRecordId: model.id } : {}),
      ...(systemPrompt ? { systemPrompt } : {}),
    },
  });
  if (ctx.runtime.json) printJson(conversation);
  else
    printKeyValues([
      ['id', conversation.id],
      ['title', conversation.title],
      ['model', conversation.model?.displayName ?? '—'],
      ['created', conversation.createdAt],
    ]);
}

async function sendMessage(ctx: CommandContext): Promise<void> {
  const conversationFlag = flagString(ctx.flags, 'conversation');
  let conversationQuery: string | undefined = conversationFlag;
  let promptParts = ctx.positionals.slice(1);
  if (!conversationQuery && promptParts[0]?.startsWith('cnv_')) {
    conversationQuery = promptParts.shift();
  }
  let prompt = promptParts.join(' ').trim();
  const promptFile = flagString(ctx.flags, 'file');
  if (promptFile) {
    if (prompt) throw new Error('Pass a prompt or --file, not both');
    prompt = readTextFile(promptFile, 'prompt file');
    if (!prompt) throw new Error(`Prompt file is empty: ${promptFile}`);
  }
  if (!prompt) prompt = (await readStdin()).trim();
  if (!prompt) throw new Error('A prompt is required');

  const modelQuery = flagString(ctx.flags, 'model') ?? ctx.runtime.defaultModel;
  const model = modelQuery ? await resolveModel(ctx.client, modelQuery) : null;
  const systemPrompt = await resolveSystemPrompt(ctx);
  const forceNew = flagBool(ctx.flags, 'new') || (!conversationQuery && Boolean(flagString(ctx.flags, 'title')));
  let conversation = forceNew ? null : await resolveConversation(ctx.client, conversationQuery);
  if (!conversation) {
    conversation = await ctx.client.request<ConversationView>('POST', '/conversations', {
      body: {
        title: flagString(ctx.flags, 'title') ?? prompt.slice(0, 60),
        ...(model ? { modelRecordId: model.id } : {}),
        ...(systemPrompt ? { systemPrompt } : {}),
      },
    });
  }

  const stream = !flagFalse(ctx.flags, 'stream') && !ctx.runtime.json;
  const body = {
    content: prompt,
    ...(model ? { modelRecordId: model.id } : {}),
  };
  if (!stream) {
    const result = await ctx.client.request<{ userMessage: MessageView; assistantMessage: MessageView }>(
      'POST',
      `/conversations/${conversation.id}/messages`,
      { body },
    );
    if (ctx.runtime.json) {
      printJson({ conversation, ...result });
      return;
    }
    line(color.dim(`conversation ${conversation.id} · ${conversation.title}`));
    line();
    line(messageLine(result.assistantMessage));
    return;
  }

  line(color.dim(`conversation ${conversation.id} · ${conversation.title}`));
  line();
  let headerPrinted = false;
  let assistant = '';
  await ctx.client.stream(`/conversations/${conversation.id}/messages/stream`, body, (event) => {
    if (event.event === 'start') {
      const data = event.data as { modelName?: string; provider?: string };
      line(`${color.cyan('assistant')} ${color.dim(`[${data.modelName ?? 'model'} · ${data.provider ?? ''}]`)}`);
      headerPrinted = true;
    } else if (event.event === 'delta') {
      const data = event.data as { text?: string };
      if (!headerPrinted) {
        line(color.cyan('assistant'));
        headerPrinted = true;
      }
      assistant += data.text ?? '';
      process.stdout.write(data.text ?? '');
    } else if (event.event === 'usage') {
      const data = event.data as { usage?: { totalTokens?: number }; costUsd?: number; latencyMs?: number };
      line();
      line(
        color.dim(
          `${formatNumber(data.usage?.totalTokens)} tokens · ${formatCost(data.costUsd)} · ${data.latencyMs ?? '—'} ms`,
        ),
      );
    } else if (event.event === 'error') {
      const data = event.data as { message?: string };
      line();
      line(color.red(`error: ${data.message ?? 'stream failed'}`));
    }
  });
  if (!assistant) line(color.dim('(no text returned)'));
}

async function showConversation(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1] ?? flagString(ctx.flags, 'conversation');
  const conversation = await resolveConversation(ctx.client, query);
  if (!conversation) throw new Error('No conversation found');
  const detail = await ctx.client.request<ConversationDetail>('GET', `/conversations/${conversation.id}`);
  if (ctx.runtime.json) {
    printJson(detail);
    return;
  }
  printKeyValues([
    ['id', detail.id],
    ['title', detail.title],
    ['model', detail.model?.displayName ?? '—'],
    ['messages', String(detail.messages.length)],
    ['cost', formatCost(detail.totalCostUsd)],
    ['created', detail.createdAt],
  ]);
  line();
  const limit = flagNumber(ctx.flags, 'limit');
  const messages = limit ? detail.messages.slice(-limit) : detail.messages;
  for (const message of messages) {
    line(messageLine(message));
    line();
  }
}

async function deleteConversation(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1] ?? flagString(ctx.flags, 'conversation');
  const conversation = await resolveConversation(ctx.client, query);
  if (!conversation) throw new Error('No conversation found');
  await ctx.client.request<void>('DELETE', `/conversations/${conversation.id}`);
  if (ctx.runtime.json) printJson({ ok: true, id: conversation.id });
  else line(`Deleted conversation ${conversation.title} (${conversation.id})`);
}

async function exportConversation(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1] ?? flagString(ctx.flags, 'conversation');
  const conversation = await resolveConversation(ctx.client, query);
  if (!conversation) throw new Error('No conversation found');
  const exported = await ctx.client.request<ConversationExport>('GET', `/conversations/${conversation.id}/export`);
  const format = flagString(ctx.flags, 'format') ?? 'json';
  if (format !== 'json' && format !== 'markdown') {
    throw new Error('--format must be "json" or "markdown"');
  }
  const out = flagString(ctx.flags, 'out');
  const body =
    format === 'markdown'
      ? formatConversationMarkdown(exported)
      : `${JSON.stringify(exported, null, 2)}\n`;
  if (out) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(out, body, 'utf8');
    if (ctx.runtime.json) printJson({ ok: true, out, format });
    else line(`Exported ${conversation.id} to ${out} (${format})`);
    return;
  }
  if (format === 'markdown') process.stdout.write(body);
  else printJson(exported);
}

async function renameConversation(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1] ?? flagString(ctx.flags, 'conversation');
  const title = ctx.positionals.slice(2).join(' ') || requireFlag(ctx.flags, 'title');
  const conversation = await resolveConversation(ctx.client, query);
  if (!conversation) throw new Error('No conversation found');
  const updated = await ctx.client.request<ConversationView>('PATCH', `/conversations/${conversation.id}`, {
    body: { title },
  });
  if (ctx.runtime.json) printJson(updated);
  else line(`Renamed conversation to “${updated.title}”`);
}

async function setConversationModel(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1] ?? flagString(ctx.flags, 'conversation');
  const modelQuery = ctx.positionals[2] ?? requireFlag(ctx.flags, 'model');
  const conversation = await resolveConversation(ctx.client, query);
  if (!conversation) throw new Error('No conversation found');
  const model = await resolveModel(ctx.client, modelQuery);
  const updated = await ctx.client.request<ConversationView>('PATCH', `/conversations/${conversation.id}`, {
    body: { modelRecordId: model.id },
  });
  if (ctx.runtime.json) printJson(updated);
  else line(`Conversation ${updated.id} now uses ${model.displayName} (${model.providerName})`);
}

async function archiveConversation(ctx: CommandContext, archived: boolean): Promise<void> {
  const query = ctx.positionals[1] ?? flagString(ctx.flags, 'conversation');
  const conversation = await resolveConversation(ctx.client, query, { archived: !archived });
  if (!conversation) throw new Error('No conversation found');
  const updated = await ctx.client.request<ConversationView>('PATCH', `/conversations/${conversation.id}`, {
    body: { archived },
  });
  if (ctx.runtime.json) printJson(updated);
  else line(`${archived ? 'Archived' : 'Restored'} ${updated.title}`);
}
