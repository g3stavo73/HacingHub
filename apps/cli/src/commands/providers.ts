import type { DiscoveredModel, ModelView, ProviderView } from '@hacinghub/shared';
import { flagBool, flagFalse, flagList, flagNumber, flagString, parseKeyValuePairs, requireFlag } from '../args.js';
import {
  color,
  formatCost,
  formatNumber,
  line,
  printJson,
  printKeyValues,
  printTable,
  statusColor,
  truncate,
} from '../format.js';
import { parseJsonInput, readSecret, resolveModel, resolveProvider } from '../util.js';
import type { CommandContext } from './context.js';

export async function modelsCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action !== 'list' && action !== 'show') throw new Error(`Unknown models action: ${action}`);
  if (action === 'show') return showModel(ctx);
  const providerQuery = flagString(ctx.flags, 'provider');
  const provider = providerQuery ? await resolveProvider(ctx.client, providerQuery) : null;
  const models = await ctx.client.request<ModelView[]>('GET', '/models', {
    query: {
      providerId: provider?.id,
      capability: flagString(ctx.flags, 'capability'),
    },
  });
  const filtered = flagBool(ctx.flags, 'enabled') ? models.filter((model) => model.enabled) : models;
  if (ctx.runtime.json) {
    printJson(filtered);
    return;
  }
  if (!filtered.length) {
    line(color.dim('No models registered. Add a provider and discover or register a model.'));
    return;
  }
  printTable(
    ['MODEL', 'PROVIDER', 'KIND', 'CONTEXT', 'PRICE IN/OUT', 'CAPS', 'ON'],
    filtered.map((model) => [
      `${model.displayName} ${color.dim(`(${model.modelId})`)}`,
      model.providerName,
      model.providerKind,
      formatNumber(model.contextWindow),
      `${formatCost(model.inputPricePerMTok)}/${formatCost(model.outputPricePerMTok)}`,
      truncate(model.capabilities.join(','), 28),
      model.enabled ? color.green('yes') : color.dim('no'),
    ]),
    { align: ['left', 'left', 'left', 'right', 'right', 'left', 'left'], maxWidth: [34, 18, 12, 10, 18, 28, 5] },
  );
}

async function showModel(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1] ?? requireFlag(ctx.flags, 'model');
  const model = await resolveModel(ctx.client, query);
  if (ctx.runtime.json) {
    printJson(model);
    return;
  }
  printKeyValues([
    ['id', model.id],
    ['name', model.displayName],
    ['model id', model.modelId],
    ['provider', `${model.providerName} (${model.providerKind})`],
    ['context', `${formatNumber(model.contextWindow)} tokens`],
    ['max output', `${formatNumber(model.maxOutputTokens)} tokens`],
    ['input', `${formatCost(model.inputPricePerMTok)} / Mtok`],
    ['output', `${formatCost(model.outputPricePerMTok)} / Mtok`],
    ['capabilities', model.capabilities.length ? model.capabilities.join(', ') : '—'],
    ['enabled', model.enabled ? color.green('yes') : color.red('no')],
    ['created', model.createdAt],
  ]);
}

export async function providersCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action === 'list') return listProviders(ctx);
  if (action === 'add') return addProvider(ctx);
  if (action === 'show') return showProvider(ctx);
  if (action === 'test') return testProvider(ctx);
  if (action === 'discover') return discoverModels(ctx);
  if (action === 'models') return providerModels(ctx);
  if (action === 'remove' || action === 'delete') return removeProvider(ctx);
  if (action === 'add-model' || action === 'register-model') return addModel(ctx);
  throw new Error(`Unknown providers action: ${action}`);
}

async function listProviders(ctx: CommandContext): Promise<void> {
  const providers = await ctx.client.request<ProviderView[]>('GET', '/providers');
  if (ctx.runtime.json) {
    printJson(providers);
    return;
  }
  if (!providers.length) {
    line(color.dim('No providers yet. Add one with: hacinghub providers add --name <name> --kind openai'));
    return;
  }
  printTable(
    ['ID', 'NAME', 'KIND', 'AUTH', 'MODELS', 'STATUS', 'BASE URL'],
    providers.map((provider) => [
      provider.id,
      provider.name,
      provider.kind,
      provider.authMethod,
      String(provider.modelCount),
      provider.enabled ? color.green('enabled') : color.red('disabled'),
      truncate(provider.baseUrl ?? '—', 46),
    ]),
    { align: ['left', 'left', 'left', 'left', 'right', 'left', 'left'], maxWidth: [30, 20, 12, 10, 6, 9, 46] },
  );
}

async function addProvider(ctx: CommandContext): Promise<void> {
  const name = requireFlag(ctx.flags, 'name');
  const kind = requireFlag(ctx.flags, 'kind');
  const headers = parseKeyValuePairs(flagList(ctx.flags, 'header'), '--header');
  const apiKey = flagFalse(ctx.flags, 'key')
    ? undefined
    : await readSecret(ctx.flags, 'api-key', 'api-key-stdin', 'HACINGHUB_PROVIDER_API_KEY', 'Provider API key').catch(
        (error: unknown) => {
          if (flagString(ctx.flags, 'api-key') || flagBool(ctx.flags, 'api-key-stdin')) throw error;
          return undefined;
        },
      );
  const configRaw = flagString(ctx.flags, 'config');
  const body = {
    name,
    kind,
    ...(flagString(ctx.flags, 'base-url') ? { baseUrl: flagString(ctx.flags, 'base-url') } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(flagString(ctx.flags, 'org') ? { organization: flagString(ctx.flags, 'org') } : {}),
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(configRaw ? { config: parseJsonInput(configRaw, '--config') } : {}),
    ...(flagBool(ctx.flags, 'disabled') ? { enabled: false } : {}),
  };
  const provider = await ctx.client.request<ProviderView>('POST', '/providers', { body });
  if (ctx.runtime.json) {
    printJson(provider);
    return;
  }
  printKeyValues([
    ['id', provider.id],
    ['name', provider.name],
    ['kind', provider.kind],
    ['base', provider.baseUrl ?? '—'],
    ['auth', provider.authMethod],
  ]);
  line(color.dim('Next: hacinghub providers discover <id> or add-model.'));
}

async function showProvider(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1];
  if (!query) throw new Error('Provider id or name is required');
  const provider = await resolveProvider(ctx.client, query);
  const detail = await ctx.client.request<ProviderView & { models: ModelView[] }>(
    'GET',
    `/providers/${provider.id}`,
  );
  if (ctx.runtime.json) {
    printJson(detail);
    return;
  }
  printKeyValues([
    ['id', detail.id],
    ['name', detail.name],
    ['kind', detail.kind],
    ['base', detail.baseUrl ?? '—'],
    ['auth', detail.authMethod],
    ['account', detail.accountLabel ?? '—'],
    ['credential', detail.hasCredential ? `present (${detail.credentialHint ?? 'hidden'})` : 'none'],
    ['enabled', detail.enabled ? 'yes' : 'no'],
    ['models', String(detail.models.length)],
  ]);
  if (detail.models.length) {
    line();
    printTable(
      ['MODEL', 'ID', 'CONTEXT', 'MAX OUT', 'PRICE', 'CAPS'],
      detail.models.map((model) => [
        model.displayName,
        model.modelId,
        formatNumber(model.contextWindow),
        formatNumber(model.maxOutputTokens),
        `${formatCost(model.inputPricePerMTok)}/${formatCost(model.outputPricePerMTok)}`,
        truncate(model.capabilities.join(','), 30),
      ]),
      { align: ['left', 'left', 'right', 'right', 'right', 'left'] },
    );
  }
}

async function testProvider(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1];
  if (!query) throw new Error('Provider id or name is required');
  const provider = await resolveProvider(ctx.client, query);
  const result = await ctx.client.request<{ ok: boolean; latencyMs: number; detail: string; checkedAt: string }>(
    'POST',
    `/providers/${provider.id}/test`,
  );
  if (ctx.runtime.json) {
    printJson(result);
    return;
  }
  line(`${result.ok ? color.green('reachable') : color.red('unreachable')}  ${result.latencyMs} ms  ${result.detail}`);
}

async function discoverModels(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1];
  if (!query) throw new Error('Provider id or name is required');
  const provider = await resolveProvider(ctx.client, query);
  const result = await ctx.client.request<{ models: Array<DiscoveredModel & { alreadyRegistered?: boolean }> }>(
    'POST',
    `/providers/${provider.id}/discover-models`,
  );
  if (ctx.runtime.json) {
    printJson(result);
    return;
  }
  if (!result.models.length) {
    line(color.dim('The provider did not report a model list. Add a model manually with providers add-model.'));
    return;
  }
  printTable(
    ['MODEL ID', 'NAME', 'CAPS', 'REGISTERED'],
    result.models.map((model) => [
      model.modelId,
      model.displayName,
      truncate((model.capabilities ?? []).join(','), 28),
      model.alreadyRegistered ? color.dim('yes') : color.green('no'),
    ]),
    { maxWidth: [48, 28, 28, 10] },
  );
}

async function providerModels(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1];
  if (!query) throw new Error('Provider id or name is required');
  const provider = await resolveProvider(ctx.client, query);
  const models = await ctx.client.request<ModelView[]>('GET', '/models', {
    query: { providerId: provider.id },
  });
  if (ctx.runtime.json) {
    printJson(models);
    return;
  }
  printTable(
    ['MODEL', 'MODEL ID', 'CONTEXT', 'CAPS', 'ON'],
    models.map((model) => [
      model.displayName,
      model.modelId,
      formatNumber(model.contextWindow),
      truncate(model.capabilities.join(','), 28),
      model.enabled ? color.green('yes') : color.dim('no'),
    ]),
  );
}

async function removeProvider(ctx: CommandContext): Promise<void> {
  const query = ctx.positionals[1];
  if (!query) throw new Error('Provider id or name is required');
  const provider = await resolveProvider(ctx.client, query);
  await ctx.client.request<void>('DELETE', `/providers/${provider.id}`);
  if (ctx.runtime.json) printJson({ ok: true, id: provider.id });
  else line(`Removed provider ${provider.name} (${provider.id})`);
}

async function addModel(ctx: CommandContext): Promise<void> {
  const providerQuery = ctx.positionals[1] ?? flagString(ctx.flags, 'provider');
  if (!providerQuery) throw new Error('Provider id or name is required');
  const provider = await resolveProvider(ctx.client, providerQuery);
  const modelId = requireFlag(ctx.flags, 'model-id');
  const displayName = flagString(ctx.flags, 'name') ?? modelId;
  const body = {
    modelId,
    displayName,
    contextWindow: flagNumber(ctx.flags, 'context') ?? 0,
    maxOutputTokens: flagNumber(ctx.flags, 'max-output') ?? 0,
    inputPricePerMTok: flagNumber(ctx.flags, 'input-price') ?? 0,
    outputPricePerMTok: flagNumber(ctx.flags, 'output-price') ?? 0,
    capabilities: flagList(ctx.flags, 'capability').length
      ? flagList(ctx.flags, 'capability')
      : ['streaming'],
    ...(flagBool(ctx.flags, 'disabled') ? { enabled: false } : {}),
  };
  const model = await ctx.client.request<ModelView>('POST', `/providers/${provider.id}/models`, { body });
  if (ctx.runtime.json) printJson(model);
  else
    printKeyValues([
      ['id', model.id],
      ['model', model.displayName],
      ['modelId', model.modelId],
      ['provider', provider.name],
      ['status', statusColor(model.enabled ? 'enabled' : 'disabled')],
    ]);
}
