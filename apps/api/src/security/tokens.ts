import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

export interface TokenClaims {
  sub: string;
  email: string;
  role: string;
}

export class TokenService {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  async sign(
    claims: TokenClaims,
    expiresIn = '12h',
  ): Promise<{ token: string; expiresAt: string }> {
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    const token = await new SignJWT({ email: claims.email, role: claims.role })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .setIssuer('hacinghub')
      .sign(this.key);
    return { token, expiresAt };
  }

  async verify(token: string): Promise<TokenClaims> {
    const { payload } = await jwtVerify(token, this.key, { issuer: 'hacinghub' });
    if (!payload.sub) throw new Error('Missing subject');
    return {
      sub: payload.sub,
      email: String(payload.email ?? ''),
      role: String(payload.role ?? 'user'),
    };
  }
}

export interface GeneratedApiKey {
  key: string;
  prefix: string;
  hash: string;
}

export function generateApiKey(): GeneratedApiKey {
  const prefix = randomBytes(4).toString('hex');
  const secret = randomBytes(24).toString('base64url');
  const key = `hh_${prefix}_${secret}`;
  return { key, prefix, hash: hashApiKey(key) };
}

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function apiKeyPrefix(key: string): string | null {
  const match = /^hh_([a-f0-9]{8})_/.exec(key);
  return match?.[1] ?? null;
}
