import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { providerOAuthStartSchema } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { ProviderOAuthStateRow, ProviderRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, unavailable } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import { DEFAULT_BASE_URLS } from '../providers/index.js';

const STATE_TTL_MS = 10 * 60 * 1000;

function hash(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

function resolveRedirect(ctx: AppContext, request: FastifyRequest, raw: string | undefined): string {
  const fallback = `${request.protocol}://${request.host}`;
  let url: URL;
  try {
    url = new URL(raw?.trim() || fallback);
  } catch {
    throw badRequest('Invalid redirect URL');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw badRequest('Invalid redirect URL');
  }
  const allowed = new Set(ctx.config.corsOrigins);
  allowed.add(`${request.protocol}://${request.host}`);
  if (!allowed.has(url.origin)) throw badRequest('Redirect origin is not allowed');
  url.search = '';
  return url.toString();
}

function redirectWith(reply: FastifyReply, redirect: string, params: Record<string, string>) {
  const target = new URL(redirect);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return reply.redirect(target.toString());
}

export function registerProviderOAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/providers/oauth/capabilities', async () => ({
    huggingfaceOAuth: {
      enabled: Boolean(ctx.huggingFace),
      authorizeUrl: ctx.huggingFace ? 'https://huggingface.co/oauth/authorize' : null,
    },
  }));

  app.post(
    '/providers/oauth/huggingface/start',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      if (!ctx.huggingFace) throw unavailable('Hugging Face account connection is not configured');
      const input = parseBody(providerOAuthStartSchema, request.body ?? {});
      const redirect = resolveRedirect(ctx, request, input.redirect);
      const state = newToken();
      const verifier = newToken();
      const challenge = hash(verifier);
      ctx.db.run('DELETE FROM provider_oauth_states WHERE expires_at < ?', now());
      ctx.db.run(
        `INSERT INTO provider_oauth_states
           (state_hash, user_id, provider, redirect, code_verifier, created_at, expires_at)
         VALUES (?, ?, 'huggingface', ?, ?, ?, ?)`,
        hash(state),
        request.user!.id,
        redirect,
        ctx.vault.encrypt(verifier),
        now(),
        new Date(Date.now() + STATE_TTL_MS).toISOString(),
      );
      return { url: ctx.huggingFace.authorizationUrl(state, challenge) };
    },
  );

  app.get(
    '/providers/oauth/huggingface/callback',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const query = request.query as { code?: string; state?: string; error?: string; error_description?: string };
      if (!ctx.huggingFace) throw unavailable('Hugging Face account connection is not configured');
      if (!query.state) throw badRequest('Missing OAuth state');
      const row = ctx.db.get<ProviderOAuthStateRow>(
        'SELECT * FROM provider_oauth_states WHERE state_hash = ?',
        hash(query.state),
      );
      if (!row) {
        const loginState = ctx.db.get<{ state_hash: string }>(
          'SELECT state_hash FROM oauth_states WHERE state_hash = ? AND provider = ?',
          hash(query.state),
          'huggingface',
        );
        if (loginState) {
          const target = new URL('/api/auth/huggingface/callback', `${request.protocol}://${request.host}`);
          for (const [key, value] of Object.entries(query)) {
            if (typeof value === 'string') target.searchParams.set(key, value);
          }
          return reply.redirect(target.toString());
        }
        throw badRequest('OAuth state is invalid or expired');
      }
      if (row.used_at || Date.parse(row.expires_at) < Date.now()) {
        throw badRequest('OAuth state is invalid or expired');
      }
      const consumed = ctx.db.run(
        'UPDATE provider_oauth_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL',
        now(),
        row.state_hash,
      );
      if (consumed.changes !== 1) throw badRequest('OAuth state was already used');
      if (query.error) {
        return redirectWith(reply, row.redirect, {
          hf: 'error',
          hf_error: query.error_description ?? query.error,
        });
      }
      if (!query.code) throw badRequest('Missing OAuth code');
      try {
        const verifier = ctx.vault.decrypt(row.code_verifier);
        const tokens = await ctx.huggingFace.exchangeCode(query.code, verifier);
        const profile = await ctx.huggingFace.userinfo(tokens.accessToken);
        const existing = ctx.db.get<ProviderRow>(
          `SELECT * FROM providers
           WHERE user_id = ? AND kind = 'huggingface' AND auth_method = 'oauth'
           ORDER BY updated_at DESC LIMIT 1`,
          row.user_id,
        );
        const credential = ctx.vault.encrypt(tokens.accessToken);
        const refresh = tokens.refreshToken ? ctx.vault.encrypt(tokens.refreshToken) : null;
        const name = `Hugging Face · @${profile.username}`;
        if (existing) {
          ctx.db.run(
            `UPDATE providers SET name = ?, credential = ?, credential_refresh = ?,
               credential_expires_at = ?, account_label = ?, enabled = 1, updated_at = ?
             WHERE id = ? AND user_id = ?`,
            name,
            credential,
            refresh,
            tokens.expiresAt,
            profile.username,
            now(),
            existing.id,
            row.user_id,
          );
          audit(ctx.db, row.user_id, 'provider.oauth_connect', 'provider', existing.id, {
            provider: 'huggingface',
            account: profile.username,
          }, request.ip);
        } else {
          const id = newId('prv');
          ctx.db.run(
            `INSERT INTO providers
               (id, user_id, name, kind, base_url, credential, organization, headers, config, enabled,
                auth_method, account_label, credential_expires_at, credential_refresh, created_at, updated_at)
             VALUES (?, ?, ?, 'huggingface', ?, ?, NULL, '{}', '{}', 1, 'oauth', ?, ?, ?, ?, ?)`,
            id,
            row.user_id,
            name,
            DEFAULT_BASE_URLS.huggingface ?? 'https://router.huggingface.co/v1',
            credential,
            profile.username,
            tokens.expiresAt,
            refresh,
            now(),
            now(),
          );
          audit(ctx.db, row.user_id, 'provider.oauth_connect', 'provider', id, {
            provider: 'huggingface',
            account: profile.username,
          }, request.ip);
        }
        return redirectWith(reply, row.redirect, { hf: 'connected', account: profile.username });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return redirectWith(reply, row.redirect, { hf: 'error', hf_error: message.slice(0, 300) });
      }
    },
  );
}
