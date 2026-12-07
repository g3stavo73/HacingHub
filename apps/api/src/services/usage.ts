import type { Usage, UsagePoint, UsageSummary } from '@hacinghub/shared';
import type { Database } from '../db/database.js';
import type { UsageRow } from '../db/rows.js';
import { newId, now } from '../lib/util.js';

export interface RecordUsageInput {
  userId: string;
  providerId: string | null;
  modelRecordId: string | null;
  providerName: string | null;
  modelName: string | null;
  source: string;
  sourceId: string | null;
  usage: Usage;
  costUsd: number | null;
  latencyMs: number | null;
}

export function recordUsage(db: Database, input: RecordUsageInput): void {
  db.run(
    `INSERT INTO usage_records
      (id, user_id, provider_id, model_record_id, provider_name, model_name, source, source_id,
       input_tokens, output_tokens, total_tokens, cost_usd, latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('use'),
    input.userId,
    input.providerId,
    input.modelRecordId,
    input.providerName,
    input.modelName,
    input.source,
    input.sourceId,
    input.usage.inputTokens,
    input.usage.outputTokens,
    input.usage.totalTokens,
    input.costUsd,
    input.latencyMs,
    now(),
  );
}

export function usageSummary(db: Database, userId: string, from: string, to: string): UsageSummary {
  const totals = db.get<{
    input_tokens: number | null;
    output_tokens: number | null;
    total_tokens: number | null;
    cost_usd: number | null;
    requests: number;
  }>(
    `SELECT SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
            SUM(total_tokens) AS total_tokens, SUM(COALESCE(cost_usd,0)) AS cost_usd,
            COUNT(*) AS requests
     FROM usage_records WHERE user_id = ? AND created_at >= ? AND created_at <= ?`,
    userId,
    from,
    to,
  );
  const bySource = db.all<{ source: string; requests: number; tokens: number; cost_usd: number }>(
    `SELECT source, COUNT(*) AS requests, SUM(total_tokens) AS tokens,
            SUM(COALESCE(cost_usd,0)) AS cost_usd
     FROM usage_records WHERE user_id = ? AND created_at >= ? AND created_at <= ?
     GROUP BY source ORDER BY tokens DESC`,
    userId,
    from,
    to,
  );
  const byModel = db.all<{
    model_name: string | null;
    provider_name: string | null;
    requests: number;
    tokens: number;
    cost_usd: number;
  }>(
    `SELECT model_name, provider_name, COUNT(*) AS requests, SUM(total_tokens) AS tokens,
            SUM(COALESCE(cost_usd,0)) AS cost_usd
     FROM usage_records WHERE user_id = ? AND created_at >= ? AND created_at <= ?
     GROUP BY model_name, provider_name ORDER BY tokens DESC LIMIT 50`,
    userId,
    from,
    to,
  );
  return {
    inputTokens: totals?.input_tokens ?? 0,
    outputTokens: totals?.output_tokens ?? 0,
    totalTokens: totals?.total_tokens ?? 0,
    costUsd: totals?.cost_usd ?? 0,
    requests: totals?.requests ?? 0,
    bySource: bySource.map((row) => ({
      source: row.source,
      requests: row.requests,
      tokens: row.tokens ?? 0,
      costUsd: row.cost_usd ?? 0,
    })),
    byModel: byModel.map((row) => ({
      model: row.model_name ?? 'unknown',
      provider: row.provider_name ?? 'unknown',
      requests: row.requests,
      tokens: row.tokens ?? 0,
      costUsd: row.cost_usd ?? 0,
    })),
  };
}

export function usageTimeseries(
  db: Database,
  userId: string,
  from: string,
  to: string,
  bucket: 'hour' | 'day',
): UsagePoint[] {
  const format = bucket === 'hour' ? '%Y-%m-%dT%H:00:00Z' : '%Y-%m-%d';
  return db
    .all<{ bucket: string; requests: number; tokens: number; cost_usd: number }>(
      `SELECT strftime('${format}', created_at) AS bucket, COUNT(*) AS requests,
              SUM(total_tokens) AS tokens, SUM(COALESCE(cost_usd,0)) AS cost_usd
       FROM usage_records WHERE user_id = ? AND created_at >= ? AND created_at <= ?
       GROUP BY bucket ORDER BY bucket`,
      userId,
      from,
      to,
    )
    .map((row) => ({
      bucket: row.bucket,
      requests: row.requests,
      tokens: row.tokens ?? 0,
      costUsd: row.cost_usd ?? 0,
    }));
}

export function recentUsage(db: Database, userId: string, limit: number): UsageRow[] {
  return db.all<UsageRow>(
    'SELECT * FROM usage_records WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
    userId,
    limit,
  );
}
