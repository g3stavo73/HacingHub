import type { HuggingFaceOAuthConfig } from '../config.js';

export interface HuggingFaceTokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  scope: string | null;
  tokenType: string;
}

export interface HuggingFaceProfile {
  id: string;
  username: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  avatarUrl: string | null;
}

function tokenSet(body: {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
}): HuggingFaceTokenSet {
  if (!body.access_token) throw new Error('Hugging Face did not return an access token');
  const expiresAt =
    typeof body.expires_in === 'number'
      ? new Date(Date.now() + body.expires_in * 1000).toISOString()
      : null;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    expiresAt,
    scope: body.scope ?? null,
    tokenType: body.token_type ?? 'bearer',
  };
}

export class HuggingFaceOAuthClient {
  constructor(private readonly config: HuggingFaceOAuthConfig) {}

  authorizationUrl(state: string, codeChallenge: string): string {
    const url = new URL(this.config.authorizeUrl);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', this.config.callbackUrl);
    url.searchParams.set('scope', this.config.scopes);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  private async tokenRequest(body: URLSearchParams): Promise<HuggingFaceTokenSet> {
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    };
    if (this.config.clientSecret) {
      headers.authorization = `Basic ${Buffer.from(
        `${this.config.clientId}:${this.config.clientSecret}`,
      ).toString('base64')}`;
    } else {
      body.set('client_id', this.config.clientId);
    }
    const response = await fetch(this.config.tokenUrl, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(20_000),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Hugging Face token endpoint returned HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('Hugging Face token endpoint returned invalid JSON');
    }
    return tokenSet(parsed as Parameters<typeof tokenSet>[0]);
  }

  exchangeCode(code: string, codeVerifier: string): Promise<HuggingFaceTokenSet> {
    return this.tokenRequest(
      new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.config.callbackUrl,
        code_verifier: codeVerifier,
      }),
    );
  }

  refresh(refreshToken: string): Promise<HuggingFaceTokenSet> {
    return this.tokenRequest(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
    );
  }

  async userinfo(accessToken: string): Promise<HuggingFaceProfile> {
    const response = await fetch(this.config.userinfoUrl, {
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`Hugging Face userinfo returned HTTP ${response.status}`);
    }
    const body = (await response.json()) as Record<string, unknown>;
    const username =
      (typeof body.preferred_username === 'string' && body.preferred_username) ||
      (typeof body.name === 'string' && body.name) ||
      (typeof body.sub === 'string' && body.sub) ||
      'huggingface';
    return {
      id: String(body.sub ?? username),
      username,
      name: typeof body.name === 'string' ? body.name : username,
      email: typeof body.email === 'string' ? body.email : null,
      emailVerified: body.email_verified === true,
      avatarUrl: typeof body.picture === 'string' ? body.picture : null,
    };
  }
}
