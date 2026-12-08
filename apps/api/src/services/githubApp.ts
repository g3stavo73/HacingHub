import crypto from 'node:crypto';
import type { GitHubAppConfig } from '../config.js';

export interface GitHubInstallationView {
  id: number;
  account: string;
  targetType: string;
  repositorySelection: string;
  appSlug: string;
}

export interface GitHubRepoView {
  id: number;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  description: string | null;
  updatedAt: string | null;
}

export interface GitHubIssueView {
  number: number;
  title: string;
  state: string;
  user: string;
  labels: string[];
  comments: number;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  pullRequest: boolean;
  body?: string | null;
}

export class GitHubAppError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'GitHubAppError';
  }
}

interface InstallationResponse {
  id: number;
  account?: { login?: string };
  target_type?: string;
  repository_selection?: string;
  app_slug?: string;
}

interface InstallationTokenResponse {
  token: string;
  expires_at: string;
  permissions?: Record<string, string>;
}

interface CachedInstallationToken {
  token: string;
  expiresAt: number;
  permissions: Record<string, string>;
}

interface RepoResponse {
  id: number;
  full_name: string;
  private: boolean;
  default_branch: string;
  html_url: string;
  description: string | null;
  updated_at: string | null;
}

interface IssueResponse {
  number: number;
  title: string;
  state: string;
  user?: { login?: string } | null;
  labels?: Array<string | { name?: string }>;
  comments?: number;
  html_url: string;
  created_at: string;
  updated_at: string;
  pull_request?: unknown;
  body?: string | null;
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

function splitRepo(repo: string): { owner: string; name: string } {
  const parts = repo.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new GitHubAppError(400, 'Repository must be owner/repo');
  }
  const [owner, name] = parts as [string, string];
  const safe = /^[A-Za-z0-9_.-]+$/;
  if (!safe.test(owner) || !safe.test(name) || owner === '.' || owner === '..' || name === '.' || name === '..') {
    throw new GitHubAppError(400, 'Repository contains invalid characters');
  }
  return { owner, name };
}

function normalizeIssue(issue: IssueResponse): GitHubIssueView {
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    user: issue.user?.login ?? 'ghost',
    labels: (issue.labels ?? [])
      .map((label) => (typeof label === 'string' ? label : label.name ?? ''))
      .filter(Boolean),
    comments: issue.comments ?? 0,
    htmlUrl: issue.html_url,
    createdAt: issue.created_at,
    updatedAt: issue.updated_at,
    pullRequest: Boolean(issue.pull_request),
    ...(issue.body !== undefined ? { body: issue.body } : {}),
  };
}

export class GitHubAppClient {
  private readonly tokens = new Map<number, CachedInstallationToken>();

  constructor(readonly config: GitHubAppConfig) {}

  get slug(): string {
    return this.config.slug;
  }

  get installUrl(): string {
    return `https://github.com/apps/${encodeURIComponent(this.config.slug)}/installations/new`;
  }

  get writeEnabled(): boolean {
    return this.config.writeEnabled;
  }

  get allowAllUsers(): boolean {
    return this.config.allowAllUsers;
  }

  private createJwt(): string {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ iat: now - 60, exp: now + 540, iss: this.config.appId }),
    ).toString('base64url');
    const data = `${header}.${payload}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(data), this.config.privateKey).toString('base64url');
    return `${data}.${signature}`;
  }

  private async request<T>(
    path: string,
    options: { method?: string; body?: unknown; token: string },
  ): Promise<T> {
    const response = await fetch(`${this.config.apiUrl}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${options.token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'hacinghub-github-app',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await response.text();
    if (!response.ok) {
      let message = text.slice(0, 500);
      try {
        const parsed = JSON.parse(text) as { message?: string };
        message = parsed.message ?? message;
      } catch {
        // Keep the raw text.
      }
      throw new GitHubAppError(
        response.status === 404 ? 404 : 502,
        `GitHub API ${response.status}: ${message || response.statusText}`,
      );
    }
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new GitHubAppError(502, 'GitHub API returned a non-JSON response');
    }
  }

  async listInstallations(): Promise<GitHubInstallationView[]> {
    const response = await this.request<InstallationResponse[]>(
      '/app/installations?per_page=100',
      { token: this.createJwt() },
    );
    return (response ?? []).map((installation) => ({
      id: installation.id,
      account: installation.account?.login ?? 'unknown',
      targetType: installation.target_type ?? 'unknown',
      repositorySelection: installation.repository_selection ?? 'unknown',
      appSlug: installation.app_slug ?? this.config.slug,
    }));
  }

  async resolveInstallation(owner?: string): Promise<GitHubInstallationView> {
    if (this.config.installationId) {
      const installation = await this.request<InstallationResponse>(
        `/app/installations/${this.config.installationId}`,
        { token: this.createJwt() },
      );
      return {
        id: installation.id,
        account: installation.account?.login ?? 'unknown',
        targetType: installation.target_type ?? 'unknown',
        repositorySelection: installation.repository_selection ?? 'unknown',
        appSlug: installation.app_slug ?? this.config.slug,
      };
    }
    const installations = await this.listInstallations();
    if (!installations.length) {
      throw new GitHubAppError(
        503,
        `The GitHub App is not installed. Install it at ${this.installUrl}`,
      );
    }
    if (!owner) return installations[0]!;
    const match = installations.find(
      (installation) => installation.account.toLowerCase() === owner.toLowerCase(),
    );
    if (!match) {
      throw new GitHubAppError(
        404,
        `The GitHub App is not installed on ${owner}. Install it at ${this.installUrl}`,
      );
    }
    return match;
  }

  async installationTokenDetails(installationId: number): Promise<{
    token: string;
    expiresAt: string;
    permissions: Record<string, string>;
  }> {
    const cached = this.tokens.get(installationId);
    if (cached && cached.expiresAt - 60_000 > Date.now()) {
      return {
        token: cached.token,
        expiresAt: new Date(cached.expiresAt).toISOString(),
        permissions: cached.permissions,
      };
    }
    const response = await this.request<InstallationTokenResponse>(
      `/app/installations/${installationId}/access_tokens`,
      { method: 'POST', token: this.createJwt() },
    );
    const expiresAt = new Date(response.expires_at).getTime();
    const expiresAtMs = Number.isFinite(expiresAt) ? expiresAt : Date.now() + 50 * 60_000;
    const permissions = response.permissions ?? {};
    this.tokens.set(installationId, { token: response.token, expiresAt: expiresAtMs, permissions });
    return { token: response.token, expiresAt: response.expires_at, permissions };
  }

  async installationToken(installationId: number): Promise<string> {
    return (await this.installationTokenDetails(installationId)).token;
  }

  private async installationRequest<T>(
    path: string,
    options: { method?: string; body?: unknown; owner?: string } = {},
  ): Promise<T> {
    const installation = await this.resolveInstallation(options.owner);
    const token = await this.installationToken(installation.id);
    return this.request<T>(path, {
      ...(options.method ? { method: options.method } : {}),
      ...(options.body === undefined ? {} : { body: options.body }),
      token,
    });
  }

  async listRepos(owner?: string): Promise<GitHubRepoView[]> {
    const repos: GitHubRepoView[] = [];
    for (let page = 1; page <= 5; page += 1) {
      const response = await this.installationRequest<{
        total_count?: number;
        repositories?: RepoResponse[];
      }>(`/installation/repositories?per_page=100&page=${page}`, {
        ...(owner ? { owner } : {}),
      });
      for (const repo of response.repositories ?? []) {
        repos.push({
          id: repo.id,
          fullName: repo.full_name,
          private: repo.private,
          defaultBranch: repo.default_branch,
          htmlUrl: repo.html_url,
          description: repo.description,
          updatedAt: repo.updated_at,
        });
      }
      if ((response.repositories ?? []).length < 100) break;
    }
    return repos;
  }

  async listIssues(repo: string, state: string, limit: number): Promise<GitHubIssueView[]> {
    const { owner, name } = splitRepo(repo);
    const response = await this.installationRequest<IssueResponse[]>(
      `/repos/${encode(owner)}/${encode(name)}/issues?state=${encode(state)}&per_page=${Math.min(100, limit)}`,
      { owner },
    );
    return (response ?? []).filter((issue) => !issue.pull_request).slice(0, limit).map(normalizeIssue);
  }

  async listPulls(repo: string, state: string, limit: number): Promise<GitHubIssueView[]> {
    const { owner, name } = splitRepo(repo);
    const response = await this.installationRequest<IssueResponse[]>(
      `/repos/${encode(owner)}/${encode(name)}/pulls?state=${encode(state)}&per_page=${Math.min(100, limit)}`,
      { owner },
    );
    return (response ?? []).slice(0, limit).map(normalizeIssue);
  }

  async getIssue(repo: string, number: number): Promise<GitHubIssueView> {
    const { owner, name } = splitRepo(repo);
    const response = await this.installationRequest<IssueResponse>(
      `/repos/${encode(owner)}/${encode(name)}/issues/${number}`,
      { owner },
    );
    return normalizeIssue(response);
  }

  async createIssue(repo: string, title: string, body: string): Promise<GitHubIssueView> {
    const { owner, name } = splitRepo(repo);
    const response = await this.installationRequest<IssueResponse>(
      `/repos/${encode(owner)}/${encode(name)}/issues`,
      { method: 'POST', body: { title, body }, owner },
    );
    return normalizeIssue(response);
  }

  async comment(repo: string, number: number, body: string): Promise<{ id: number; htmlUrl: string }> {
    const { owner, name } = splitRepo(repo);
    const response = await this.installationRequest<{ id: number; html_url: string }>(
      `/repos/${encode(owner)}/${encode(name)}/issues/${number}/comments`,
      { method: 'POST', body: { body }, owner },
    );
    return { id: response.id, htmlUrl: response.html_url };
  }
}
