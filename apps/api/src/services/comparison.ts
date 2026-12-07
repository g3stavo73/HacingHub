import type {
  ComparisonInput,
  ComparisonResponseView,
  ComparisonView,
  ResponseEvaluation,
  ResponseStatus,
  Usage,
} from '@hacinghub/shared';
import { estimateTokens } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type {
  ComparisonResponseRow,
  ComparisonRow,
  ModelRow,
  ProviderRow,
} from '../db/rows.js';
import { parseJson } from '../db/database.js';
import { clip, newId, now, truncate } from '../lib/util.js';
import { notFound } from '../http/errors.js';
import { adapterFor, adapterContextFor } from '../providers/index.js';
import { costForModel, getModelForUser } from './models.js';
import { recordUsage } from './usage.js';
import { metrics } from '../metrics.js';

export function toComparisonResponseView(row: ComparisonResponseRow): ComparisonResponseView {
  return {
    id: row.id,
    comparisonId: row.comparison_id,
    modelRecordId: row.model_record_id,
    providerName: row.provider_name,
    modelName: row.model_name,
    providerKind: row.provider_kind as ComparisonResponseView['providerKind'],
    status: row.status as ResponseStatus,
    content: row.content,
    usage: parseJson<Usage | null>(row.usage, null),
    usageEstimated: Boolean(row.usage_estimated),
    latencyMs: row.latency_ms,
    ttftMs: row.ttft_ms,
    costUsd: row.cost_usd,
    finishReason: row.finish_reason,
    error: row.error,
    rating: row.rating,
    evaluation: parseJson<ResponseEvaluation | null>(row.evaluation, null),
    createdAt: row.created_at,
  };
}

export function comparisonView(
  ctx: AppContext,
  userId: string,
  comparisonId: string,
): ComparisonView {
  const comparison = ctx.db.get<ComparisonRow>(
    'SELECT * FROM comparisons WHERE id = ? AND user_id = ?',
    comparisonId,
    userId,
  );
  if (!comparison) throw notFound('Comparison not found');
  const responses = ctx.db.all<ComparisonResponseRow>(
    'SELECT * FROM comparison_responses WHERE comparison_id = ? ORDER BY created_at ASC',
    comparisonId,
  );
  return {
    id: comparison.id,
    title: comparison.title,
    prompt: comparison.prompt,
    systemPrompt: comparison.system_prompt,
    params: parseJson(comparison.params, {}),
    status: comparison.status as ComparisonView['status'],
    responses: responses.map(toComparisonResponseView),
    createdAt: comparison.created_at,
    completedAt: comparison.completed_at,
  };
}

export function createComparison(
  ctx: AppContext,
  userId: string,
  input: ComparisonInput,
): ComparisonView {
  const unique = [...new Set(input.modelRecordIds)];
  const targets = unique.map((id) => getModelForUser(ctx.db, userId, id));
  const id = newId('cmp');
  const createdAt = now();
  ctx.db.transaction(() => {
    ctx.db.run(
      `INSERT INTO comparisons (id, user_id, title, prompt, system_prompt, params, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
      id,
      userId,
      input.title ?? clip(input.prompt, 70),
      input.prompt,
      input.systemPrompt ?? '',
      JSON.stringify(input.params ?? {}),
      createdAt,
    );
    for (const target of targets) {
      ctx.db.run(
        `INSERT INTO comparison_responses
          (id, comparison_id, model_record_id, provider_name, model_name, provider_kind, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
        newId('crsp'),
        id,
        target.model.id,
        target.provider.name,
        target.model.display_name,
        target.provider.kind,
        createdAt,
      );
    }
  });
  return comparisonView(ctx, userId, id);
}

async function executeResponse(
  ctx: AppContext,
  userId: string,
  comparisonId: string,
  responseId: string,
  model: ModelRow,
  provider: ProviderRow,
  prompt: string,
  systemPrompt: string,
  params: Record<string, unknown>,
): Promise<void> {
  const startedAt = Date.now();
  let firstTokenAt: number | null = null;
  let content = '';
  let usage: Usage | null = null;
  let usageEstimated = false;
  let finishReason: string | null = null;
  ctx.db.run("UPDATE comparison_responses SET status = 'running' WHERE id = ?", responseId);
  ctx.bus.publish(`comparison:${comparisonId}`, { event: 'response', data: { id: responseId, status: 'running' } });
  try {
    const adapter = adapterFor(provider.kind);
    const adapterCtx = await adapterContextFor(ctx, provider);
    const messages = [
      ...(systemPrompt.trim() ? [{ role: 'system' as const, content: systemPrompt }] : []),
      { role: 'user' as const, content: prompt },
    ];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180_000);
    try {
      const stream = adapter.chatStream(
        adapterCtx,
        {
          model: model.model_id,
          messages,
          temperature: typeof params.temperature === 'number' ? params.temperature : undefined,
          topP: typeof params.topP === 'number' ? params.topP : undefined,
          maxTokens: typeof params.maxTokens === 'number' ? params.maxTokens : undefined,
          stop: Array.isArray(params.stop) ? (params.stop as string[]) : undefined,
        },
        controller.signal,
      );
      for await (const event of stream) {
        if (event.type === 'text') {
          if (firstTokenAt === null) firstTokenAt = Date.now();
          content += event.text;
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
    } finally {
      clearTimeout(timer);
    }
    const latencyMs = Date.now() - startedAt;
    if (!usage) {
      const inputTokens = estimateTokens(messages.map((m) => m.content).join('\n'));
      const outputTokens = estimateTokens(content);
      usage = { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
      usageEstimated = true;
    }
    const costUsd = costForModel(usage, model);
    ctx.db.run(
      `UPDATE comparison_responses SET status = 'succeeded', content = ?, usage = ?, usage_estimated = ?,
         latency_ms = ?, ttft_ms = ?, cost_usd = ?, finish_reason = ?, error = NULL WHERE id = ?`,
      content,
      JSON.stringify(usage),
      usageEstimated ? 1 : 0,
      latencyMs,
      firstTokenAt ? firstTokenAt - startedAt : null,
      costUsd,
      finishReason,
      responseId,
    );
    recordUsage(ctx.db, {
      userId,
      providerId: provider.id,
      modelRecordId: model.id,
      providerName: provider.name,
      modelName: model.display_name,
      source: 'comparison',
      sourceId: comparisonId,
      usage,
      costUsd,
      latencyMs,
    });
    metrics.inc('hacinghub_comparison_responses_total', { status: 'succeeded' });
    ctx.bus.publish(`comparison:${comparisonId}`, {
      event: 'response',
      data: { id: responseId, status: 'succeeded' },
    });
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : String(error);
    ctx.db.run(
      "UPDATE comparison_responses SET status = 'failed', error = ?, latency_ms = ?, content = ? WHERE id = ?",
      truncate(message, 1500),
      latencyMs,
      content,
      responseId,
    );
    metrics.inc('hacinghub_comparison_responses_total', { status: 'failed' });
    ctx.bus.publish(`comparison:${comparisonId}`, {
      event: 'response',
      data: { id: responseId, status: 'failed', error: message },
    });
  }
}

export async function runComparison(
  ctx: AppContext,
  userId: string,
  comparisonId: string,
): Promise<void> {
  const comparison = ctx.db.get<ComparisonRow>(
    'SELECT * FROM comparisons WHERE id = ? AND user_id = ?',
    comparisonId,
    userId,
  );
  if (!comparison) throw notFound('Comparison not found');
  ctx.db.run("UPDATE comparisons SET status = 'running', completed_at = NULL WHERE id = ?", comparisonId);
  ctx.bus.publish(`comparison:${comparisonId}`, { event: 'status', data: { status: 'running' } });
  const rows = ctx.db.all<ComparisonResponseRow>(
    'SELECT * FROM comparison_responses WHERE comparison_id = ? ORDER BY created_at ASC',
    comparisonId,
  );
  const params = parseJson<Record<string, unknown>>(comparison.params, {});
  await Promise.allSettled(
    rows.map(async (row) => {
      let target: { model: ModelRow; provider: ProviderRow };
      try {
        target = getModelForUser(ctx.db, userId, row.model_record_id);
      } catch (error) {
        ctx.db.run(
          "UPDATE comparison_responses SET status = 'failed', error = ? WHERE id = ?",
          error instanceof Error ? error.message : 'Model unavailable',
          row.id,
        );
        return;
      }
      await executeResponse(
        ctx,
        userId,
        comparisonId,
        row.id,
        target.model,
        target.provider,
        comparison.prompt,
        comparison.system_prompt,
        params,
      );
    }),
  );
  const counts = ctx.db.get<{ total: number; succeeded: number }>(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded
     FROM comparison_responses WHERE comparison_id = ?`,
    comparisonId,
  );
  const succeeded = counts?.succeeded ?? 0;
  const status = succeeded > 0 ? 'completed' : 'failed';
  ctx.db.run(
    'UPDATE comparisons SET status = ?, completed_at = ? WHERE id = ?',
    status,
    now(),
    comparisonId,
  );
  ctx.bus.publish(`comparison:${comparisonId}`, { event: 'status', data: { status } });
}

export function startComparisonInBackground(
  ctx: AppContext,
  userId: string,
  comparisonId: string,
): void {
  setImmediate(() => {
    runComparison(ctx, userId, comparisonId).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      ctx.db.run(
        "UPDATE comparisons SET status = 'failed', completed_at = ? WHERE id = ?",
        now(),
        comparisonId,
      );
      ctx.bus.publish(`comparison:${comparisonId}`, { event: 'error', data: { message } });
    });
  });
}

export async function evaluateComparison(
  ctx: AppContext,
  userId: string,
  comparisonId: string,
): Promise<ResponseEvaluation[]> {
  const view = comparisonView(ctx, userId, comparisonId);
  const succeeded = view.responses.filter((r) => r.status === 'succeeded' && r.content.trim());
  if (succeeded.length === 0) {
    throw new Error('No successful responses to evaluate');
  }
  const result = await ctx.aiWorker.evaluate(
    succeeded.map((r) => ({
      id: r.id,
      label: `${r.providerName}/${r.modelName}`,
      content: r.content,
      latencyMs: r.latencyMs,
      outputTokens: r.usage?.outputTokens ?? null,
    })),
    view.prompt,
  );
  const computedAt = now();
  const evaluations: ResponseEvaluation[] = [];
  for (const item of result.responses) {
    const evaluation: ResponseEvaluation = {
      metrics: item.metrics,
      summary: item.summary,
      evaluator: result.evaluator,
      computedAt,
    };
    ctx.db.run(
      'UPDATE comparison_responses SET evaluation = ? WHERE id = ? AND comparison_id = ?',
      JSON.stringify(evaluation),
      item.id,
      comparisonId,
    );
    evaluations.push(evaluation);
  }
  return evaluations;
}
