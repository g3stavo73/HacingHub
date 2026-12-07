import type { AuthSession, PublicUser } from '@hacinghub/shared';
import { ApiClient } from '../client.js';
import { flagBool, flagFalse, flagString, requireFlag } from '../args.js';
import { clearAuth, configPath, loadConfigFile, saveConfigFile } from '../config.js';
import { line, printJson, printKeyValues, color, printWarning } from '../format.js';
import { promptSecret, readSecret } from '../util.js';
import type { CommandContext } from './context.js';

async function passwordFrom(ctx: CommandContext): Promise<string> {
  if (flagBool(ctx.flags, 'password-stdin')) {
    return readSecret(ctx.flags, 'password', 'password-stdin', 'HACINGHUB_PASSWORD', 'Password');
  }
  const direct = flagString(ctx.flags, 'password') ?? process.env.HACINGHUB_PASSWORD;
  if (direct) return direct;
  return promptSecret('Password: ');
}

function saveSession(ctx: CommandContext, session: AuthSession): void {
  if (flagFalse(ctx.flags, 'save')) {
    printWarning('Session not saved because --no-save was used');
    return;
  }
  const current = loadConfigFile(ctx.flags);
  saveConfigFile({ ...current, url: ctx.runtime.url, token: session.token, apiKey: undefined }, ctx.flags);
  line(color.dim(`Saved session to ${configPath(ctx.flags)}`));
}

export async function loginCommand(ctx: CommandContext): Promise<void> {
  const apiKey =
    flagString(ctx.flags, 'api-key') ??
    (flagBool(ctx.flags, 'api-key-stdin')
      ? await readSecret(ctx.flags, 'api-key', 'api-key-stdin', 'HACINGHUB_API_KEY', 'API key')
      : process.env.HACINGHUB_API_KEY);
  if (apiKey) {
    const apiClient = new ApiClient({
      baseUrl: ctx.runtime.url,
      apiKey,
      timeoutMs: ctx.runtime.timeoutMs,
    });
    const user = await apiClient.request<PublicUser>('GET', '/auth/me');
    if (flagFalse(ctx.flags, 'save')) {
      printWarning('API key not saved because --no-save was used');
    } else {
      const current = loadConfigFile(ctx.flags);
      saveConfigFile({ ...current, url: ctx.runtime.url, apiKey, token: undefined }, ctx.flags);
      line(color.dim(`Saved API key to ${configPath(ctx.flags)}`));
    }
    if (ctx.runtime.json) printJson(user);
    else printKeyValues([
      ['user', `${user.name} <${user.email}>`],
      ['role', user.role],
      ['github', user.githubLogin ?? 'not connected'],
    ]);
    return;
  }

  const email = flagString(ctx.flags, 'email') ?? ctx.positionals[0];
  if (!email) throw new Error('Email is required (--email or first positional argument)');
  const password = await passwordFrom(ctx);
  const session = await ctx.client.request<AuthSession>('POST', '/auth/login', {
    body: { email, password },
  });
  saveSession(ctx, session);
  if (ctx.runtime.json) printJson(session);
  else
    printKeyValues([
      ['user', `${session.user.name} <${session.user.email}>`],
      ['role', session.user.role],
      ['expires', session.expiresAt],
    ]);
}

export async function registerCommand(ctx: CommandContext): Promise<void> {
  const email = flagString(ctx.flags, 'email') ?? ctx.positionals[0];
  if (!email) throw new Error('Email is required (--email or first positional argument)');
  const name = flagString(ctx.flags, 'name') ?? email.split('@')[0] ?? 'HacingHub user';
  const password = await passwordFrom(ctx);
  const session = await ctx.client.request<AuthSession>('POST', '/auth/register', {
    body: { email, name, password },
  });
  saveSession(ctx, session);
  if (ctx.runtime.json) printJson(session);
  else
    printKeyValues([
      ['user', `${session.user.name} <${session.user.email}>`],
      ['role', session.user.role],
      ['expires', session.expiresAt],
    ]);
}

export async function logoutCommand(ctx: CommandContext): Promise<void> {
  const file = clearAuth(ctx.flags);
  if (ctx.runtime.json) printJson({ ok: true, config: file });
  else line(`Signed out. Credentials removed from ${file}`);
}

export async function whoamiCommand(ctx: CommandContext): Promise<void> {
  const user = await ctx.client.request<PublicUser>('GET', '/auth/me');
  if (ctx.runtime.json) printJson(user);
  else
    printKeyValues([
      ['id', user.id],
      ['name', user.name],
      ['email', user.email],
      ['role', user.role],
      ['github', user.githubLogin ?? 'not connected'],
      ['created', user.createdAt],
    ]);
}

interface ApiKeyView {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export async function keysCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'list';
  if (action === 'list') {
    const keys = await ctx.client.request<ApiKeyView[]>('GET', '/keys');
    if (ctx.runtime.json) printJson(keys);
    else {
      line(color.bold('API keys'));
      for (const key of keys) {
        line(
          `${key.prefix}…  ${key.name}  ${key.revokedAt ? color.red('revoked') : color.green('active')}  created ${key.createdAt}`,
        );
      }
      if (!keys.length) line(color.dim('No API keys. Create one with: hacinghub keys create --name <name>'));
    }
    return;
  }
  if (action === 'create') {
    const name = flagString(ctx.flags, 'name') ?? 'CLI key';
    const created = await ctx.client.request<{ id: string; key: string; warning: string }>(
      'POST',
      '/keys',
      { body: { name } },
    );
    if (ctx.runtime.json) printJson(created);
    else {
      line(color.bold('API key created'));
      line(created.key);
      line(color.yellow(created.warning));
    }
    return;
  }
  if (action === 'revoke') {
    const id = ctx.positionals[1] ?? requireFlag(ctx.flags, 'id');
    await ctx.client.request<void>('DELETE', `/keys/${id}`);
    if (ctx.runtime.json) printJson({ ok: true });
    else line(`Revoked API key ${id}`);
    return;
  }
  throw new Error(`Unknown keys action: ${action}`);
}

export async function configCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'show';
  const current = loadConfigFile(ctx.flags);
  if (action === 'path') {
    line(configPath(ctx.flags));
    return;
  }
  if (action === 'show') {
    if (ctx.runtime.json) {
      printJson({
        path: configPath(ctx.flags),
        url: current.url,
        token: current.token ? '<redacted>' : null,
        apiKey: current.apiKey ? '<redacted>' : null,
        defaultModel: current.defaultModel ?? null,
      });
    } else {
      printKeyValues([
        ['path', configPath(ctx.flags)],
        ['url', current.url],
        ['token', current.token ? '<redacted>' : 'none'],
        ['api key', current.apiKey ? '<redacted>' : 'none'],
        ['default model', current.defaultModel ?? 'none'],
      ]);
    }
    return;
  }
  if (action === 'set-url') {
    const url = ctx.positionals[1] ?? requireFlag(ctx.flags, 'url');
    const file = saveConfigFile({ ...current, url }, ctx.flags);
    if (ctx.runtime.json) printJson({ ok: true, url, file });
    else line(`Server URL set to ${url} in ${file}`);
    return;
  }
  if (action === 'set-model') {
    const model = ctx.positionals[1] ?? requireFlag(ctx.flags, 'model');
    const file = saveConfigFile({ ...current, defaultModel: model }, ctx.flags);
    if (ctx.runtime.json) printJson({ ok: true, defaultModel: model, file });
    else line(`Default model set to ${model} in ${file}`);
    return;
  }
  if (action === 'unset-model') {
    const file = saveConfigFile({ ...current, defaultModel: undefined }, ctx.flags);
    if (ctx.runtime.json) printJson({ ok: true, file });
    else line(`Default model cleared in ${file}`);
    return;
  }
  if (action === 'clear') {
    const file = clearAuth(ctx.flags);
    if (ctx.runtime.json) printJson({ ok: true, file });
    else line(`Cleared credentials in ${file}`);
    return;
  }
  throw new Error(`Unknown config action: ${action}`);
}
