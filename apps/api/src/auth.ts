import type { Database } from './db/database.js';
import type { UserRow } from './db/rows.js';
import { unauthorized } from './http/errors.js';
import { hashApiKey, apiKeyPrefix } from './security/tokens.js';
import type { TokenService } from './security/tokens.js';
import { now } from './lib/util.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly tokens: TokenService,
  ) {}

  async resolve(authorization: string | undefined, apiKeyHeader: string | undefined): Promise<AuthUser> {
    if (apiKeyHeader) {
      return this.resolveApiKey(apiKeyHeader);
    }
    if (authorization?.startsWith('Bearer ')) {
      const token = authorization.slice(7).trim();
      try {
        const claims = await this.tokens.verify(token);
        const user = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', claims.sub);
        if (!user) throw new Error('missing user');
        return { id: user.id, email: user.email, name: user.name, role: user.role };
      } catch {
        throw unauthorized('Invalid or expired token');
      }
    }
    throw unauthorized();
  }

  private resolveApiKey(raw: string): AuthUser {
    const prefix = apiKeyPrefix(raw);
    if (!prefix) throw unauthorized('Malformed API key');
    const row = this.db.get<{ id: string; user_id: string; hash: string; revoked_at: string | null }>(
      'SELECT id, user_id, hash, revoked_at FROM api_keys WHERE prefix = ?',
      prefix,
    );
    if (!row || row.revoked_at) throw unauthorized('API key is not valid');
    if (row.hash !== hashApiKey(raw)) throw unauthorized('API key is not valid');
    const user = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', row.user_id);
    if (!user) throw unauthorized('API key owner no longer exists');
    this.db.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', now(), row.id);
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }
}

export function audit(
  db: Database,
  userId: string | null,
  action: string,
  resourceType: string | null = null,
  resourceId: string | null = null,
  metadata: Record<string, unknown> | null = null,
  ip: string | null = null,
): void {
  db.run(
    'INSERT INTO audit_log (user_id, action, resource_type, resource_id, metadata, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    userId,
    action,
    resourceType,
    resourceId,
    metadata ? JSON.stringify(metadata) : null,
    ip,
    now(),
  );
}
