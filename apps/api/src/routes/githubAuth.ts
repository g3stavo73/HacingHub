import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { githubExchangeSchema, githubStartSchema } from '@hacinghub/shared';
import type { AuthSession } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { UserRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { AppError, badRequest, conflict, notFound, unauthorized, unavailable } from '../http/errors.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import { ensureDefaultProviders } from '../services/models.js';
import { publicUser } from './auth.js';

const STATE_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 60 * 1000;
const GITHUB_OAUTH_MARKER = '!github-oauth';

interface OAuthStateRow {
  state_hash: string;
  provider: string;
  purpose: 'login' | 'link';
  user_id: string | null;
  binding_hash: string;
  redirect: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

interface OAuthCodeRow {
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

function githubClient(ctx: AppContext) {
  if (!ctx.github) {
    throw unavailable('GitHub sign-in is not configured on this server');
  }
  return ctx.github;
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
  if (!allowed.has(url.origin)) {
    throw badRequest('Redirect origin is not allowed');
  }
  url.search = '';
  return url.toString();
}

function issueState(
  ctx: AppContext,
  purpose: OAuthStateRow['purpose'],
  redirect: string,
  userId: string | null,
  binding: string,
): string {
  ctx.db.run('DELETE FROM oauth_states WHERE expires_at < ?', now());
  ctx.db.run('DELETE FROM oauth_codes WHERE expires_at < ?', now());
  const state = newToken();
  ctx.db.run(
    `INSERT INTO oauth_states
       (state_hash, provider, purpose, user_id, binding_hash, redirect, created_at, expires_at)
     VALUES (?, 'github', ?, ?, ?, ?, ?, ?)`,
    hashToken(state),
    purpose,
    userId,
    hashToken(binding),
    redirect,
    now(),
    iso(STATE_TTL_MS),
  );
  return state;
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

export function registerGitHubAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post(
    '/auth/github/start',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const client = githubClient(ctx);
      const input = parseBody(githubStartSchema, request.body ?? {});
      const redirect = resolveRedirect(ctx, request, input.redirect);
      const state = issueState(ctx, 'login', redirect, null, input.binding);
      return { url: client.authorizationUrl(state) };
    },
  );

  app.post(
    '/auth/github/link',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const client = githubClient(ctx);
      const user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', request.user!.id);
      if (!user) throw notFound('User not found');
      if (user.github_id) throw conflict('GitHub is already connected to this account');
      const input = parseBody(githubStartSchema, request.body ?? {});
      const redirect = resolveRedirect(ctx, request, input.redirect);
      const state = issueState(ctx, 'link', redirect, user.id, input.binding);
      return { url: client.authorizationUrl(state) };
    },
  );

  app.delete(
    '/auth/github/link',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request) => {
      const user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', request.user!.id);
      if (!user) throw notFound('User not found');
      if (!user.github_id) throw badRequest('GitHub is not connected to this account');
      if (user.password_hash === GITHUB_OAUTH_MARKER) {
        throw conflict('This account signs in only with GitHub, so it cannot disconnect GitHub');
      }
      ctx.db.run(
        'UPDATE users SET github_id = NULL, github_login = NULL, avatar_url = NULL WHERE id = ?',
        user.id,
      );
      audit(ctx.db, user.id, 'auth.github_unlink', 'user', user.id, null, request.ip);
      return { ok: true };
    },
  );

  app.get(
    '/auth/github/callback',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const query = request.query as Record<string, unknown>;
      const rawState = typeof query.state === 'string' ? query.state : null;
      if (!rawState) {
        return reply.code(400).type('text/plain').send('Missing GitHub sign-in state');
      }

      const stateHash = hashToken(rawState);
      const state = ctx.db.get<OAuthStateRow>(
        'SELECT * FROM oauth_states WHERE state_hash = ? AND provider = ?',
        stateHash,
        'github',
      );
      if (!state || state.used_at || Date.parse(state.expires_at) < Date.now()) {
        return reply.code(400).type('text/plain').send('Invalid or expired GitHub sign-in request');
      }
      const consumed = ctx.db.run(
        'UPDATE oauth_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL',
        now(),
        stateHash,
      );
      if (consumed.changes === 0) {
        return reply.code(400).type('text/plain').send('GitHub sign-in request was already used');
      }

      const denied = typeof query.error === 'string' ? query.error : null;
      if (denied) {
        audit(ctx.db, state.user_id, 'auth.github_denied', 'user', state.user_id, { error: denied }, request.ip);
        return redirectWith(reply, state.redirect, {
          github_error: denied === 'access_denied' ? 'access_denied' : 'github_denied',
        });
      }

      const code = typeof query.code === 'string' ? query.code : null;
      if (!code) {
        return redirectWith(reply, state.redirect, { github_error: 'missing_code' });
      }

      const client = ctx.github;
      if (!client) {
        return redirectWith(reply, state.redirect, { github_error: 'not_configured' });
      }
      try {
        const accessToken = await client.exchangeCode(code);
        const identity = await client.fetchIdentity(accessToken);

        if (state.purpose === 'link') {
          const user = state.user_id
            ? ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', state.user_id)
            : undefined;
          if (!user) {
            return redirectWith(reply, state.redirect, { github_error: 'account_missing' });
          }
          if (user.github_id && user.github_id !== identity.id) {
            return redirectWith(reply, state.redirect, { github_error: 'github_already_linked' });
          }
          const other = ctx.db.get<{ id: string }>(
            'SELECT id FROM users WHERE github_id = ? AND id <> ?',
            identity.id,
            user.id,
          );
          if (other) {
            return redirectWith(reply, state.redirect, { github_error: 'github_already_linked' });
          }
          ctx.db.run(
            'UPDATE users SET github_id = ?, github_login = ?, avatar_url = ? WHERE id = ?',
            identity.id,
            identity.login,
            identity.avatarUrl,
            user.id,
          );
          audit(ctx.db, user.id, 'auth.github_link', 'user', user.id, { login: identity.login }, request.ip);
          return redirectWith(reply, state.redirect, { github_linked: '1' });
        }

        let user = ctx.db.get<UserRow>('SELECT * FROM users WHERE github_id = ?', identity.id);
        let createdUser = false;
        if (user) {
          ctx.db.run(
            'UPDATE users SET github_login = ?, avatar_url = ? WHERE id = ?',
            identity.login,
            identity.avatarUrl,
            user.id,
          );
          user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', user.id) ?? user;
        } else {
          const byEmail = ctx.db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', identity.email);
          if (byEmail) {
            audit(
              ctx.db,
              byEmail.id,
              'auth.github_email_conflict',
              'user',
              byEmail.id,
              { login: identity.login },
              request.ip,
            );
            return redirectWith(reply, state.redirect, { github_error: 'account_exists' });
          }
          const userCount = ctx.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM users')?.count ?? 0;
          const id = newId('usr');
          ctx.db.run(
            `INSERT INTO users
               (id, email, name, password_hash, role, created_at, github_id, github_login, avatar_url)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            id,
            identity.email,
            identity.name,
            GITHUB_OAUTH_MARKER,
            userCount === 0 ? 'admin' : 'user',
            now(),
            identity.id,
            identity.login,
            identity.avatarUrl,
          );
          user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
          if (!user) throw new Error('Failed to create GitHub user');
          createdUser = true;
        }
        if (createdUser) ensureDefaultProviders(ctx.db, user.id);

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
        audit(ctx.db, user.id, 'auth.github_login', 'user', user.id, { login: identity.login }, request.ip);
        return redirectWith(reply, state.redirect, { github_code: loginCode });
      } catch (error) {
        const codeName =
          error instanceof AppError && error.code === 'github_email_unavailable'
            ? 'email_unavailable'
            : 'exchange_failed';
        audit(
          ctx.db,
          state.user_id,
          'auth.github_failed',
          'user',
          state.user_id,
          { code: codeName },
          request.ip,
        );
        return redirectWith(reply, state.redirect, { github_error: codeName });
      }
    },
  );

  app.post(
    '/auth/github/exchange',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => {
      const input = parseBody(githubExchangeSchema, request.body ?? {});
      const codeHash = hashToken(input.code);
      const row = ctx.db.get<OAuthCodeRow>('SELECT * FROM oauth_codes WHERE code_hash = ?', codeHash);
      if (!row || row.used_at || Date.parse(row.expires_at) < Date.now()) {
        throw unauthorized('This GitHub sign-in code is invalid or has expired');
      }
      if (!sameHash(row.binding_hash, hashToken(input.binding))) {
        throw unauthorized('This GitHub sign-in code belongs to another browser');
      }
      const consumed = ctx.db.run(
        'UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL',
        now(),
        codeHash,
      );
      if (consumed.changes === 0) {
        throw unauthorized('This GitHub sign-in code was already used');
      }
      const user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', row.user_id);
      if (!user) throw unauthorized('The account for this GitHub sign-in no longer exists');
      audit(ctx.db, user.id, 'auth.github_session', 'user', user.id, null, request.ip);
      return sessionFor(ctx, user);
    },
  );
}
