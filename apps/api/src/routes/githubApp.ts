import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { AppError, badRequest, forbidden, unavailable } from '../http/errors.js';
import { GitHubAppError } from '../services/githubApp.js';

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function requireApp(ctx: AppContext, request: FastifyRequest, write = false) {
  if (!ctx.githubApp) {
    throw unavailable(
      'GitHub App is not configured. Set HACINGHUB_GITHUB_APP_ID and HACINGHUB_GITHUB_APP_PRIVATE_KEY (or _PATH) in the API environment.',
    );
  }
  if (request.user!.role !== 'admin' && !ctx.githubApp.allowAllUsers) {
    throw forbidden('Admin role required to use the platform GitHub App');
  }
  if (write && !ctx.githubApp.writeEnabled) {
    throw forbidden('GitHub App writes are disabled. Set HACINGHUB_GITHUB_APP_WRITE_ENABLED=1 to enable them.');
  }
  return ctx.githubApp;
}

async function call<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof GitHubAppError) {
      throw new AppError(error.statusCode, 'github_app_error', error.message);
    }
    throw error;
  }
}

function repoParam(request: FastifyRequest): string {
  const { owner, repo } = request.params as { owner: string; repo: string };
  const full = `${owner}/${repo}`;
  if (!REPO.test(full)) throw badRequest('Repository must be owner/repo');
  return full;
}

function stateParam(request: FastifyRequest): string {
  const state = (request.query as { state?: string }).state ?? 'open';
  if (!['open', 'closed', 'all'].includes(state)) throw badRequest('state must be open, closed or all');
  return state;
}

function limitParam(request: FastifyRequest): number {
  const raw = Number((request.query as { limit?: string }).limit ?? 30);
  if (!Number.isFinite(raw)) throw badRequest('limit must be a number');
  return Math.min(100, Math.max(1, Math.trunc(raw)));
}

function issueNumber(request: FastifyRequest): number {
  const raw = Number((request.params as { number: string }).number);
  if (!Number.isInteger(raw) || raw <= 0) throw badRequest('Issue number must be a positive integer');
  return raw;
}

function text(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${label} is required`);
  if (value.length > max) throw badRequest(`${label} is too long`);
  return value.trim();
}

export function registerGitHubAppRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/github/status', async (request) => {
    const user = ctx.db.get<{ github_login: string | null }>(
      'SELECT github_login FROM users WHERE id = ?',
      request.user!.id,
    );
    const configured = ctx.githubApp !== null;
    const allowed = !configured || request.user!.role === 'admin' || ctx.githubApp!.allowAllUsers;
    const status = {
      configured,
      slug: ctx.githubApp?.slug ?? ctx.config.githubAppSlug,
      appId: ctx.githubApp?.config.appId ?? null,
      installUrl:
        ctx.githubApp?.installUrl ??
        `https://github.com/apps/${encodeURIComponent(ctx.config.githubAppSlug)}/installations/new`,
      writeEnabled: ctx.githubApp?.writeEnabled ?? false,
      allowAllUsers: ctx.githubApp?.allowAllUsers ?? false,
      userGithubLogin: user?.github_login ?? null,
      installations: [] as Awaited<ReturnType<NonNullable<AppContext['githubApp']>['listInstallations']>>,
      error: null as string | null,
    };
    if (ctx.githubApp && allowed) {
      try {
        status.installations = await ctx.githubApp.listInstallations();
      } catch (error) {
        status.error =
          error instanceof GitHubAppError
            ? error.message
            : error instanceof Error
              ? error.message
              : String(error);
      }
    } else if (ctx.githubApp && !allowed) {
      status.error = 'Admin role required to list installations';
    }
    return status;
  });

  app.get('/github/installations', async (request) => {
    const github = requireApp(ctx, request);
    return call(() => github.listInstallations());
  });

  app.post('/github/test', async (request) => {
    const github = requireApp(ctx, request);
    return call(async () => {
      const installation = await github.resolveInstallation();
      const details = await github.installationTokenDetails(installation.id);
      return {
        ok: true,
        installation: { id: installation.id, account: installation.account },
        permissions: details.permissions,
        expiresAt: details.expiresAt,
      };
    });
  });

  app.get('/github/repos', async (request) => {
    const github = requireApp(ctx, request);
    const owner = (request.query as { owner?: string }).owner;
    return call(() => github.listRepos(owner));
  });

  app.get('/github/repos/:owner/:repo/issues', async (request) => {
    const github = requireApp(ctx, request);
    const repo = repoParam(request);
    const state = stateParam(request);
    const limit = limitParam(request);
    return call(() => github.listIssues(repo, state, limit));
  });

  app.get('/github/repos/:owner/:repo/pulls', async (request) => {
    const github = requireApp(ctx, request);
    const repo = repoParam(request);
    const state = stateParam(request);
    const limit = limitParam(request);
    return call(() => github.listPulls(repo, state, limit));
  });

  app.get('/github/repos/:owner/:repo/issues/:number', async (request) => {
    const github = requireApp(ctx, request);
    return call(() => github.getIssue(repoParam(request), issueNumber(request)));
  });

  app.post(
    '/github/repos/:owner/:repo/issues',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const github = requireApp(ctx, request, true);
      const body = (request.body ?? {}) as { title?: unknown; body?: unknown };
      const created = await call(() =>
        github.createIssue(
          repoParam(request),
          text(body.title, 'title', 256),
          typeof body.body === 'string' ? body.body.slice(0, 65_536) : '',
        ),
      );
      return reply.code(201).send(created);
    },
  );

  app.post(
    '/github/repos/:owner/:repo/issues/:number/comments',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const github = requireApp(ctx, request, true);
      const body = (request.body ?? {}) as { body?: unknown };
      const created = await call(() =>
        github.comment(repoParam(request), issueNumber(request), text(body.body, 'body', 65_536)),
      );
      return reply.code(201).send(created);
    },
  );
}
