import type { GitHubOAuthConfig } from '../config.js';
import { AppError, upstream } from '../http/errors.js';

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const API_URL = 'https://api.github.com';
const REQUEST_TIMEOUT_MS = 10_000;

export interface GitHubIdentity {
  id: string;
  login: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

interface GitHubUser {
  id?: number | string;
  login?: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
}

interface GitHubEmail {
  email?: string;
  primary?: boolean;
  verified?: boolean;
}

export class GitHubOAuthClient {
  constructor(
    readonly config: GitHubOAuthConfig,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  authorizationUrl(state: string): string {
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', this.config.callbackUrl);
    url.searchParams.set('scope', this.config.scopes);
    url.searchParams.set('state', state);
    url.searchParams.set('allow_signup', 'true');
    return url.toString();
  }

  async exchangeCode(code: string): Promise<string> {
    const body = new URLSearchParams({
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      code,
      redirect_uri: this.config.callbackUrl,
    });
    const response = await this.fetch(TOKEN_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': 'HacingHub',
      },
      body,
    });
    if (!response.ok) {
      throw upstream(`GitHub token exchange failed with HTTP ${response.status}`);
    }
    const payload = (await response.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!payload.access_token) {
      throw upstream(payload.error_description ?? payload.error ?? 'GitHub returned no access token');
    }
    return payload.access_token;
  }

  async fetchIdentity(accessToken: string): Promise<GitHubIdentity> {
    const headers = {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${accessToken}`,
      'user-agent': 'HacingHub',
      'x-github-api-version': '2022-11-28',
    };
    const userResponse = await this.fetch(`${API_URL}/user`, { headers });
    if (!userResponse.ok) {
      throw upstream(`GitHub profile request failed with HTTP ${userResponse.status}`);
    }
    const user = (await userResponse.json()) as GitHubUser;
    if (user.id === undefined || !user.login) {
      throw upstream('GitHub returned an incomplete profile');
    }

    let email: string | null = null;
    const emailResponse = await this.fetch(`${API_URL}/user/emails`, { headers });
    if (emailResponse.ok) {
      const emails = (await emailResponse.json()) as GitHubEmail[];
      const verified = emails.filter((entry) => entry.verified && typeof entry.email === 'string');
      email = (verified.find((entry) => entry.primary) ?? verified[0])?.email ?? null;
    }
    if (!email && user.email) email = user.email;
    if (!email) {
      throw new AppError(
        403,
        'github_email_unavailable',
        'GitHub did not return a verified email address. Add one to your GitHub account or sign in with a password.',
      );
    }

    return {
      id: String(user.id),
      login: user.login,
      name: (user.name?.trim() || user.login).slice(0, 80),
      email: email.toLowerCase(),
      avatarUrl: user.avatar_url ?? null,
    };
  }

  private async fetch(url: string, init: RequestInit): Promise<Response> {
    const implementation = this.fetchImpl ?? globalThis.fetch;
    return implementation(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  }
}
