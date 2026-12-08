import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { githubExchangeSchema, githubStartSchema } from '@hacinghub/shared';
import type { AuthSession } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { ProviderOAuthStateRow, ProviderRow, UserRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, unauthorized, unavailable } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import { DEFAULT_BASE_URLS } from '../providers/index.js';
import { ensureDefaultProviders } from '../services/models.js';
import { publicUser } from './auth.js';

const STATE_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 60 * 1000;
const HUGGINGFACE_OAUTH_MARKER = '!huggingface-oauth';

interface LoginStateRow {
  state_hash: string;
  provider: string;
  purpose: string;
  user_id: string | null;
  binding_hash: string;
  redirect: string;
  code_verifier: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

interface LoginCodeRow {
  code_hash: string;
  user_id: string;
  binding_hash: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('base64url');
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

function sameHash(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function iso(msFromNow: number): string {
  return new Date(Date.now() + msFromNow).toISOString();
}

function resolveRedirect(ctx: AppContext, request: FastifyRequest, raw: string | undefined): string {
  const fallback = ctx.config.corsOrigins[0] ?? `${request.protocol}://${request.host}`;
  const candidate = raw?.trim() || fallback;
  let url: URL;
  try {
    url = new URL(candidate);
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

async function sessionFor(ctx: AppContext, user: UserRow): Promise<AuthSession> {
  const session = await ctx.tokens.sign({ sub: user.id, email: user.email, role: user.role });
  return { token: session.token, user: publicUser(user), expiresAt: session.expiresAt };
}

function connectProvider(
  ctx: AppContext,
  userId: string,
  profile: { username: string },
  tokens: { accessToken: string; refreshToken: string | null; expiresAt: string | null },
): void {
  const existing = ctx.db.get<ProviderRow>(
    `SELECT * FROM providers
     WHERE user_id = ? AND kind = 'huggingface' AND auth_method = 'oauth'
     ORDER BY updated_at DESC LIMIT 1`,
    userId,
  );
  const name = `Hugging Face · @${profile.username}`;
  const credential = ctx.vault.encrypt(tokens.accessToken);
  const refresh = tokens.refreshToken ? ctx.vault.encrypt(tokens.refreshToken) : null;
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
      userId,
    );
    return;
  }
  ctx.db.run(
    `INSERT INTO providers
       (id, user_id, name, kind, base_url, credential, organization, headers, config, enabled,
        auth_method, account_label, credential_expires_at, credential_refresh, created_at, updated_at)
     VALUES (?, ?, ?, 'huggingface', ?, ?, NULL, '{}', '{}', 1, 'oauth', ?, ?, ?, ?, ?)`,
    newId('prv'),
    userId,
    name,
    DEFAULT_BASE_URLS.huggingface ?? 'https://router.huggingface.co/v1',
    credential,
    profile.username,
    tokens.expiresAt,
    refresh,
    now(),
    now(),
  );
}

export function registerHuggingFaceAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post(
    '/auth/huggingface/start',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      if (!ctx.huggingFace) throw unavailable('Hugging Face sign-in is not configured on this server');
      const input = parseBody(githubStartSchema, request.body ?? {});
      const redirect = resolveRedirect(ctx, request, input.redirect);
      ctx.db.run('DELETE FROM oauth_states WHERE expires_at < ?', now());
      ctx.db.run('DELETE FROM oauth_codes WHERE expires_at < ?', now());
      const state = newToken();
      const verifier = newToken();
      const challenge = hashToken(verifier);
      ctx.db.run(
        `INSERT INTO oauth_states
           (state_hash, provider, purpose, user_id, binding_hash, redirect, code_verifier, created_at, expires_at)
         VALUES (?, 'huggingface', 'login', NULL, ?, ?, ?, ?, ?)`,
        hashToken(state),
        hashToken(input.binding),
        redirect,
        ctx.vault.encrypt(verifier),
        now(),
        iso(STATE_TTL_MS),
      );
      return { url: ctx.huggingFace.authorizationUrl(state, challenge) };
    },
  );

  app.get(
    '/auth/huggingface/callback',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const query = request.query as Record<string, unknown>;
      const rawState = typeof query.state === 'string' ? query.state : null;
      if (!rawState) {
        return reply.code(400).type('text/plain').send('Missing Hugging Face sign-in state');
      }
      const state = ctx.db.get<LoginStateRow>(
        'SELECT * FROM oauth_states WHERE state_hash = ? AND provider = ?',
        hashToken(rawState),
        'huggingface',
      );
      if (!state) {
        const providerState = ctx.db.get<ProviderOAuthStateRow>(
          'SELECT * FROM provider_oauth_states WHERE state_hash = ?',
          hashToken(rawState),
        );
        if (providerState) {
          const target = new URL(
            '/api/providers/oauth/huggingface/callback',
            `${request.protocol}://${request.host}`,
          );
          for (const [key, value] of Object.entries(query)) {
            if (typeof value === 'string') target.searchParams.set(key, value);
          }
          return reply.redirect(target.toString());
        }
        return reply.code(400).type('text/plain').send('Invalid or expired Hugging Face sign-in request');
      }
      if (state.used_at || Date.parse(state.expires_at) < Date.now()) {
        return reply.code(400).type('text/plain').send('Invalid or expired Hugging Face sign-in request');
      }
      const consumed = ctx.db.run(
        'UPDATE oauth_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL',
        now(),
        state.state_hash,
      );
      if (consumed.changes === 0) {
        return reply.code(400).type('text/plain').send('Hugging Face sign-in request was already used');
      }

      const denied = typeof query.error === 'string' ? query.error : null;
      if (denied) {
        return redirectWith(reply, state.redirect, {
          hf_error: denied === 'access_denied' ? 'access_denied' : 'hf_denied',
        });
      }
      const code = typeof query.code === 'string' ? query.code : null;
      if (!code) return redirectWith(reply, state.redirect, { hf_error: 'missing_code' });
      if (!ctx.huggingFace) return redirectWith(reply, state.redirect, { hf_error: 'not_configured' });

      try {
        if (!state.code_verifier) throw new Error('Missing PKCE verifier');
        const tokens = await ctx.huggingFace.exchangeCode(code, ctx.vault.decrypt(state.code_verifier));
        const profile = await ctx.huggingFace.userinfo(tokens.accessToken);
        if (!profile.email || !profile.emailVerified) {
          return redirectWith(reply, state.redirect, { hf_error: 'email_unavailable' });
        }

        const linked = ctx.db.get<{ user_id: string }>(
          'SELECT user_id FROM oauth_identities WHERE provider = ? AND provider_user_id = ?',
          'huggingface',
          profile.id,
        );
        let user: UserRow | undefined;
        let createdUser = false;
        if (linked) {
          user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', linked.user_id);
          if (user) {
            ctx.db.run(
              'UPDATE users SET huggingface_login = ? WHERE id = ?',
              profile.username,
              user.id,
            );
            user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', user.id) ?? user;
          }
        }
        if (!user) {
          const byEmail = ctx.db.get<{ id: string }>(
            'SELECT id FROM users WHERE email = ?',
            profile.email.toLowerCase(),
          );
          if (byEmail) {
            audit(ctx.db, byEmail.id, 'auth.huggingface_email_conflict', 'user', byEmail.id, {
              account: profile.username,
            }, request.ip);
            return redirectWith(reply, state.redirect, { hf_error: 'account_exists' });
          }
          const userCount = ctx.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM users')?.count ?? 0;
          const id = newId('usr');
          ctx.db.transaction(() => {
            ctx.db.run(
              `INSERT INTO users
                 (id, email, name, password_hash, role, created_at, huggingface_login)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              id,
              profile.email!.toLowerCase(),
              profile.name,
              HUGGINGFACE_OAUTH_MARKER,
              userCount === 0 ? 'admin' : 'user',
              now(),
              profile.username,
            );
            ctx.db.run(
              `INSERT INTO oauth_identities
                 (id, user_id, provider, provider_user_id, email, created_at)
               VALUES (?, ?, 'huggingface', ?, ?, ?)`,
              newId('oid'),
              id,
              profile.id,
              profile.email,
              now(),
            );
          });
          user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
          createdUser = true;
        }
        if (!user) throw new Error('Failed to create Hugging Face user');
        // Seeding runs after the creation transaction above, never inside it.
        if (createdUser) ensureDefaultProviders(ctx.db, user.id);

        connectProvider(ctx, user.id, profile, tokens);
        const loginCode = newToken();
        ctx.db.run(
          `INSERT INTO oauth_codes (code_hash, user_id, binding_hash, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?)`,
          hashToken(loginCode),
          user.id,
          state.binding_hash,
          now(),
          iso(CODE_TTL_MS),
        );
        audit(ctx.db, user.id, 'auth.huggingface_login', 'user', user.id, {
          account: profile.username,
        }, request.ip);
        return redirectWith(reply, state.redirect, { hf_code: loginCode });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        audit(ctx.db, state.user_id, 'auth.huggingface_failed', 'user', state.user_id, {
          error: message.slice(0, 200),
        }, request.ip);
        return redirectWith(reply, state.redirect, { hf_error: 'exchange_failed' });
      }
    },
  );

  app.post(
    '/auth/huggingface/exchange',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const input = parseBody(githubExchangeSchema, request.body ?? {});
      const codeHash = hashToken(input.code);
      const row = ctx.db.get<LoginCodeRow>('SELECT * FROM oauth_codes WHERE code_hash = ?', codeHash);
      if (!row || row.used_at || Date.parse(row.expires_at) < Date.now()) {
        throw unauthorized('This Hugging Face sign-in code is invalid or has expired');
      }
      if (!sameHash(row.binding_hash, hashToken(input.binding))) {
        throw unauthorized('This Hugging Face sign-in code belongs to another browser');
      }
      const consumed = ctx.db.run(
        'UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL',
        now(),
        codeHash,
      );
      if (consumed.changes === 0) {
        throw unauthorized('This Hugging Face sign-in code was already used');
      }
      const user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', row.user_id);
      if (!user) throw unauthorized('The account for this Hugging Face sign-in no longer exists');
      audit(ctx.db, user.id, 'auth.huggingface_session', 'user', user.id, null, request.ip);
      return sessionFor(ctx, user);
    },
  );
}
