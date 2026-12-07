import type { ComparisonView } from '@hacinghub/shared';
import { flagFalse, flagList, flagNumber, flagString, requireFlag } from '../args.js';
import {
  color,
  formatCost,
  formatDuration,
  formatNumber,
  line,
  printJson,
  printTable,
  statusColor,
  timeAgo,
  truncate,
} from '../format.js';
import { isTerminalStatus, resolveModel, waitFor } from '../util.js';
import type { CommandContext } from './context.js';

export async function compareCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action === 'run' || action === 'create') return runComparison(ctx);
  if (action === 'list') return listComparisons(ctx);
  if (action === 'show') return showComparison(ctx);
  if (action === 'wait') return waitComparison(ctx);
  if (action === 'rate') return rateComparison(ctx);
  if (action === 'evaluate') return evaluateComparison(ctx);
  if (action === 'delete' || action === 'rm') return deleteComparison(ctx);
  throw new Error(`Unknown compare action: ${action}`);
}

async function listComparisons(ctx: CommandContext): Promise<void> {
  const comparisons = await ctx.client.request<ComparisonView[]>('GET', '/comparisons', {
    query: { limit: flagNumber(ctx.flags, 'limit') ?? 50 },
  });
  if (ctx.runtime.json) {
    printJson(comparisons);
    return;
  }
  if (!comparisons.length) {
    line(color.dim('No comparisons. Run one with: hacinghub compare run --models model-a,model-b "prompt"'));
    return;
  }
  printTable(
    ['ID', 'TITLE', 'STATUS', 'MODELS', 'CREATED'],
    comparisons.map((comparison) => [
      comparison.id,
      truncate(comparison.title, 34),
      statusColor(comparison.status),
      String(comparison.responses.length),
      timeAgo(comparison.createdAt),
    ]),
    { maxWidth: [30, 34, 12, 8, 12] },
  );
}

async function runComparison(ctx: CommandContext): Promise<void> {
  const modelQueries = flagList(ctx.flags, 'models');
  if (!modelQueries.length) throw new Error('--models is required (comma-separated ids or names)');
  const prompt = flagString(ctx.flags, 'prompt') ?? ctx.positionals.slice(1).join(' ').trim();
  if (!prompt) throw new Error('A prompt is required');
  const models = [];
  for (const query of modelQueries) models.push(await resolveModel(ctx.client, query));
  const temperature = flagNumber(ctx.flags, 'temperature');
  const created = await ctx.client.request<ComparisonView>('POST', '/comparisons', {
    body: {
      ...(flagString(ctx.flags, 'title') ? { title: flagString(ctx.flags, 'title') } : {}),
      prompt,
      ...(flagString(ctx.flags, 'system') ? { systemPrompt: flagString(ctx.flags, 'system') } : {}),
      modelRecordIds: models.map((model) => model.id),
      ...(temperature !== undefined ? { params: { temperature } } : {}),
    },
  });
  if (flagFalse(ctx.flags, 'wait')) {
    if (ctx.runtime.json) printJson(created);
    else line(`Comparison ${created.id} started. Poll with: hacinghub compare show ${created.id}`);
    return;
  }
  const view = await waitFor(
    () => ctx.client.request<ComparisonView>('GET', `/comparisons/${created.id}`),
    (value) => isTerminalStatus(value.status),
    { label: 'comparison', timeoutMs: 300_000 },
  );
  renderComparison(ctx, view);
}

async function waitComparison(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const view = await waitFor(
    () => ctx.client.request<ComparisonView>('GET', `/comparisons/${id}`),
    (value) => isTerminalStatus(value.status),
    { label: 'comparison', timeoutMs: 300_000 },
  );
  renderComparison(ctx, view);
}

async function showComparison(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const view = await ctx.client.request<ComparisonView>('GET', `/comparisons/${id}`);
  renderComparison(ctx, view);
}

function renderComparison(ctx: CommandContext, view: ComparisonView): void {
  if (ctx.runtime.json) {
    printJson(view);
    return;
  }
  line(color.bold(view.title));
  line(
    color.dim(
      `${view.id} · ${statusColor(view.status)} · ${view.responses.length} models · ${timeAgo(view.createdAt)}`,
    ),
  );
  line();
  for (const response of view.responses) {
    line(
      `${color.cyan(response.modelName)} ${color.dim(`${response.providerName} · ${response.providerKind} · ${statusColor(response.status)}`)}`,
    );
    const measured = [
      response.latencyMs !== null ? formatDuration(response.latencyMs) : null,
      response.ttftMs !== null ? `TTFT ${formatDuration(response.ttftMs)}` : null,
      response.usage ? `${formatNumber(response.usage.totalTokens)} tok` : null,
      response.costUsd !== null ? formatCost(response.costUsd) : null,
    ].filter(Boolean);
    if (measured.length) line(color.dim(measured.join(' · ')));
    if (response.error) line(color.red(response.error));
    if (response.content) line(response.content);
    if (response.evaluation) {
      line(
        color.dim(
          `evaluation: ${response.evaluation.summary} (${response.evaluation.evaluator})`,
        ),
      );
    }
    line();
  }
}

async function rateComparison(ctx: CommandContext): Promise<void> {
  const comparisonId = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const responseId = ctx.positionals[2] ?? requireFlag(ctx.flags, 'response');
  const rating = Number(ctx.positionals[3] ?? requireFlag(ctx.flags, 'rating'));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('Rating must be 1-5');
  await ctx.client.request('POST', `/comparisons/${comparisonId}/responses/${responseId}/rating`, {
    body: { rating },
  });
  if (ctx.runtime.json) printJson({ ok: true });
  else line(`Rated response ${responseId} ${rating}/5`);
}

async function evaluateComparison(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  const result = await ctx.client.request<{ evaluations: unknown[]; view: ComparisonView }>(
    'POST',
    `/comparisons/${id}/evaluate`,
  );
  if (ctx.runtime.json) printJson(result);
  else {
    line(`Evaluated ${result.evaluations.length} responses`);
    renderComparison(ctx, result.view);
  }
}

async function deleteComparison(ctx: CommandContext): Promise<void> {
  const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
  await ctx.client.request<void>('DELETE', `/comparisons/${id}`);
  if (ctx.runtime.json) printJson({ ok: true, id });
  else line(`Deleted comparison ${id}`);
}
