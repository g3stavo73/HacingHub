import type { FastifyInstance } from 'fastify';
import { firebaseLoginSchema, loginSchema, registerSchema } from '@hacinghub/shared';
import type { AuthProvidersView, AuthSession, PublicUser } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { UserRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { conflict, notFound, unauthorized } from '../http/errors.js';
import { verifyFirebaseIdToken, type FirebaseIdentity } from '../security/firebase.js';
import { hashPassword, verifyPassword } from '../security/passwords.js';
import { newId, now } from '../lib/util.js';
import { parseBody } from '../lib/validate.js';
import { ensureDefaultProviders } from '../services/models.js';

export function publicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as PublicUser['role'],
    createdAt: row.created_at,
    githubLogin: row.github_login ?? null,
    huggingFaceLogin: row.huggingface_login ?? null,
  };
}

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/auth/providers', async () => {
    const payload: AuthProvidersView = {
      password: { enabled: true },
      github: { enabled: ctx.github !== null },
      huggingface: { enabled: ctx.huggingFace !== null },
    };
    return payload;
  });

  app.post('/auth/register', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const input = parseBody(registerSchema, request.body);
    const email = input.email.toLowerCase();
    const existing = ctx.db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', email);
    if (existing) throw conflict('An account with that email already exists');
    const userCount = ctx.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM users')?.count ?? 0;
    const id = newId('usr');
    const createdAt = now();
    ctx.db.run(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      email,
      input.name,
      hashPassword(input.password),
      userCount === 0 ? 'admin' : 'user',
      createdAt,
    );
    const row = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
    if (!row) throw new Error('Failed to create user');
    ensureDefaultProviders(ctx.db, row.id);
    const session = await ctx.tokens.sign({ sub: row.id, email: row.email, role: row.role });
    audit(ctx.db, row.id, 'auth.register', 'user', row.id, null, request.ip);
    const payload: AuthSession = { token: session.token, user: publicUser(row), expiresAt: session.expiresAt };
    return reply.code(201).send(payload);
  });

  app.post('/auth/login', { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (request) => {
    const input = parseBody(loginSchema, request.body);
    const row = ctx.db.get<UserRow>('SELECT * FROM users WHERE email = ?', input.email.toLowerCase());
    if (!row || !row.password_hash || !verifyPassword(input.password, row.password_hash)) {
      audit(ctx.db, null, 'auth.login_failed', 'user', null, { email: input.email }, request.ip);
      throw unauthorized('Invalid email or password');
    }
    const session = await ctx.tokens.sign({ sub: row.id, email: row.email, role: row.role });
    audit(ctx.db, row.id, 'auth.login', 'user', row.id, null, request.ip);
    const payload: AuthSession = { token: session.token, user: publicUser(row), expiresAt: session.expiresAt };
    return payload;
  });

  app.post('/auth/firebase', { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (request, reply) => {
    const input = parseBody(firebaseLoginSchema, request.body);
    let identity: FirebaseIdentity;
    try {
      identity = await verifyFirebaseIdToken(
        input.idToken,
        ctx.config.firebaseProjectId,
        ctx.config.firebaseJwksUrl,
      );
    } catch {
      audit(ctx.db, null, 'auth.firebase_login_failed', 'user', null, null, request.ip);
      throw unauthorized('Invalid Firebase ID token');
    }
    const createdAt = now();
    const { row, created } = ctx.db.transaction(() => {
      const linked = ctx.db.get<{ user_id: string }>(
        'SELECT user_id FROM oauth_identities WHERE provider = ? AND provider_user_id = ?',
        identity.provider,
        identity.uid,
      );
      let user = linked
        ? ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', linked.user_id)
        : undefined;
      if (!user) {
        user = ctx.db.get<UserRow>('SELECT * FROM users WHERE email = ?', identity.email);
      }
      let isNew = false;
      if (!user) {
        const userCount = ctx.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM users')?.count ?? 0;
        const id = newId('usr');
        ctx.db.run(
          'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, NULL, ?, ?)',
          id,
          identity.email,
          identity.name ?? identity.email.split('@')[0] ?? 'User',
          userCount === 0 ? 'admin' : 'user',
          createdAt,
        );
        user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
        if (!user) throw new Error('Failed to create user');
        isNew = true;
      }
      ctx.db.run(
        'INSERT OR IGNORE INTO oauth_identities (id, user_id, provider, provider_user_id, email, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        newId('oauth'),
        user.id,
        identity.provider,
        identity.uid,
        identity.email,
        createdAt,
      );
      return { row: user, created: isNew };
    });
    if (created) ensureDefaultProviders(ctx.db, row.id);
    const session = await ctx.tokens.sign({ sub: row.id, email: row.email, role: row.role });
    audit(
      ctx.db,
      row.id,
      created ? 'auth.firebase_register' : 'auth.firebase_login',
      'user',
      row.id,
      { provider: identity.provider },
      request.ip,
    );
    const payload: AuthSession = { token: session.token, user: publicUser(row), expiresAt: session.expiresAt };
    return reply.code(created ? 201 : 200).send(payload);
  });

  app.get('/auth/me', async (request) => {
    const user = ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', request.user!.id);
    if (!user) throw notFound('User not found');
    return publicUser(user);
  });

  app.get('/keys', async (request) => {
    return ctx.db.all(
      `SELECT id, name, prefix, created_at AS createdAt, last_used_at AS lastUsedAt, revoked_at AS revokedAt
       FROM api_keys WHERE user_id = ? ORDER BY created_at DESC`,
      request.user!.id,
    );
  });

  app.post('/keys', async (request, reply) => {
    const body = request.body as { name?: unknown };
    const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : 'API key';
    const { generateApiKey } = await import('../security/tokens.js');
    const generated = generateApiKey();
    const id = newId('key');
    ctx.db.run(
      'INSERT INTO api_keys (id, user_id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      request.user!.id,
      name,
      generated.prefix,
      generated.hash,
      now(),
    );
    audit(ctx.db, request.user!.id, 'apikey.create', 'api_key', id, { name }, request.ip);
    return reply.code(201).send({
      id,
      name,
      prefix: generated.prefix,
      key: generated.key,
      warning: 'Store this key now. It will not be shown again.',
    });
  });

  app.delete('/keys/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = ctx.db.run(
      'UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      now(),
      id,
      request.user!.id,
    );
    if (result.changes === 0) throw notFound('API key not found');
    audit(ctx.db, request.user!.id, 'apikey.revoke', 'api_key', id, null, request.ip);
    return reply.code(204).send();
  });
}
