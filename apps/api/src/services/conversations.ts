import type { ConversationView, ModelView } from '@hacinghub/shared';
import type { Database } from '../db/database.js';
import { parseJson } from '../db/database.js';
import type { ConversationRow, ModelRow } from '../db/rows.js';
import { MODEL_SELECT, toModelView } from './models.js';

export interface ConversationAggregateRow extends ConversationRow {
  message_count: number;
  total_cost_usd: number | null;
  last_message_at: string | null;
}

export function conversationAggregate(
  db: Database,
  userId: string,
  conversationId: string,
): ConversationAggregateRow | undefined {
  return db.get<ConversationAggregateRow>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
       (SELECT COALESCE(SUM(m.cost_usd),0) FROM messages m WHERE m.conversation_id = c.id) AS total_cost_usd,
       (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS last_message_at
     FROM conversations c WHERE c.id = ? AND c.user_id = ?`,
    conversationId,
    userId,
  );
}

export function toConversationView(
  db: Database,
  userId: string,
  row: ConversationAggregateRow,
): ConversationView {
  let model: ModelView | null = null;
  if (row.model_record_id) {
    const modelRow = db.get<ModelRow>(
      `${MODEL_SELECT} WHERE m.id = ? AND m.user_id = ?`,
      row.model_record_id,
      userId,
    );
    if (modelRow) model = toModelView(modelRow);
  }
  return {
    id: row.id,
    title: row.title,
    modelRecordId: row.model_record_id,
    model,
    systemPrompt: row.system_prompt,
    params: parseJson(row.params, {}),
    pinned: Boolean(row.pinned),
    archived: Boolean(row.archived),
    project: row.project_slug ?? null,
    messageCount: row.message_count ?? 0,
    totalCostUsd: row.total_cost_usd ?? 0,
    lastMessageAt: row.last_message_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
