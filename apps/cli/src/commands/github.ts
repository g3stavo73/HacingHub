import { flagNumber, flagString, requireFlag } from '../args.js';
import {
  color,
  line,
  printJson,
  printKeyValues,
  printTable,
  timeAgo,
  truncate,
} from '../format.js';
import { readSecret } from '../util.js';
import type { CommandContext } from './context.js';

interface GitHubStatus {
  configured: boolean;
  slug: string;
  appId: string | null;
  installUrl: string;
  writeEnabled: boolean;
  allowAllUsers: boolean;
  userGithubLogin: string | null;
  installations: GitHubInstallation[];
  error: string | null;
}

interface GitHubInstallation {
  id: number;
  account: string;
  targetType: string;
  repositorySelection: string;
  appSlug: string;
}

interface GitHubRepo {
  id: number;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  description: string | null;
  updatedAt: string | null;
}

interface GitHubIssue {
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
}

function splitRepo(value: string): { owner: string; repo: string } {
  const [owner, repo, extra] = value.split('/');
  if (!owner || !repo || extra) throw new Error('Repository must be owner/repo');
  return { owner, repo };
}

export async function githubCommand(ctx: CommandContext): Promise<void> {
  const action = ctx.positionals[0] ?? 'status';
  if (action === 'status') return status(ctx);
  if (action === 'install' || action === 'install-url') return install(ctx);
  if (action === 'installations') return installations(ctx);
  if (action === 'repos' || action === 'repositories') return repos(ctx);
  if (action === 'issues') return issues(ctx);
  if (action === 'pulls' || action === 'prs') return pulls(ctx);
  if (action === 'issue') return issue(ctx);
  if (action === 'create-issue') return createIssue(ctx);
  if (action === 'comment') return comment(ctx);
  throw new Error(`Unknown github action: ${action}`);
}

async function status(ctx: CommandContext): Promise<void> {
  const status = await ctx.client.request<GitHubStatus>('GET', '/github/status');
  if (ctx.runtime.json) {
    printJson(status);
    return;
  }
  printKeyValues([
    ['configured', status.configured ? color.green('yes') : color.yellow('no')],
    ['app slug', status.slug],
    ['app id', status.appId ?? '—'],
    ['write enabled', status.writeEnabled ? 'yes' : 'no'],
    ['allow all users', status.allowAllUsers ? 'yes' : 'no'],
    ['github account', status.userGithubLogin ?? 'not connected'],
    ['installations', String(status.installations.length)],
    ['install url', status.installUrl],
  ]);
  if (status.error) line(color.yellow(status.error));
  if (status.installations.length) {
    line();
    printTable(
      ['ID', 'ACCOUNT', 'TARGET', 'REPOSITORIES', 'APP'],
      status.installations.map((installation) => [
        String(installation.id),
        installation.account,
        installation.targetType,
        installation.repositorySelection,
        installation.appSlug,
      ]),
    );
  }
  if (!status.configured) {
    line();
    line(
      color.dim(
        'Set HACINGHUB_GITHUB_APP_ID and HACINGHUB_GITHUB_APP_PRIVATE_KEY (or _PATH) in the API environment, then restart the API.',
      ),
    );
  }
}

async function install(ctx: CommandContext): Promise<void> {
  const status = await ctx.client.request<GitHubStatus>('GET', '/github/status');
  if (ctx.runtime.json) {
    printJson({ installUrl: status.installUrl, configured: status.configured });
    return;
  }
  line(status.installUrl);
  line(color.dim('Open this URL while signed in to GitHub to install the app on your account or organization.'));
}

async function installations(ctx: CommandContext): Promise<void> {
  const installations = await ctx.client.request<GitHubInstallation[]>('GET', '/github/installations');
  if (ctx.runtime.json) {
    printJson(installations);
    return;
  }
  printTable(
    ['ID', 'ACCOUNT', 'TARGET', 'REPOSITORIES', 'APP'],
    installations.map((installation) => [
      String(installation.id),
      installation.account,
      installation.targetType,
      installation.repositorySelection,
      installation.appSlug,
    ]),
  );
}

async function repos(ctx: CommandContext): Promise<void> {
  const repos = await ctx.client.request<GitHubRepo[]>('GET', '/github/repos', {
    query: { owner: flagString(ctx.flags, 'owner') },
  });
  if (ctx.runtime.json) {
    printJson(repos);
    return;
  }
  printTable(
    ['REPOSITORY', 'VISIBILITY', 'BRANCH', 'UPDATED', 'DESCRIPTION'],
    repos.map((repo) => [
      repo.fullName,
      repo.private ? color.yellow('private') : 'public',
      repo.defaultBranch,
      timeAgo(repo.updatedAt),
      truncate(repo.description ?? '', 48),
    ]),
    { maxWidth: [42, 10, 16, 12, 48] },
  );
}

async function issues(ctx: CommandContext): Promise<void> {
  const repoArg = ctx.positionals[1] ?? requireFlag(ctx.flags, 'repo');
  const { owner, repo } = splitRepo(repoArg);
  const issues = await ctx.client.request<GitHubIssue[]>(
    'GET',
    `/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
    {
      query: {
        state: flagString(ctx.flags, 'state') ?? 'open',
        limit: flagNumber(ctx.flags, 'limit') ?? 30,
      },
    },
  );
  if (ctx.runtime.json) {
    printJson(issues);
    return;
  }
  printTable(
    ['#', 'TITLE', 'STATE', 'USER', 'LABELS', 'COMMENTS', 'UPDATED'],
    issues.map((issue) => [
      String(issue.number),
      truncate(issue.title, 52),
      issue.state,
      issue.user,
      truncate(issue.labels.join(','), 24),
      String(issue.comments),
      timeAgo(issue.updatedAt),
    ]),
    { align: ['right', 'left', 'left', 'left', 'left', 'right', 'left'], maxWidth: [5, 52, 8, 18, 24, 8, 12] },
  );
}

async function pulls(ctx: CommandContext): Promise<void> {
  const repoArg = ctx.positionals[1] ?? requireFlag(ctx.flags, 'repo');
  const { owner, repo } = splitRepo(repoArg);
  const pulls = await ctx.client.request<GitHubIssue[]>(
    'GET',
    `/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
    {
      query: {
        state: flagString(ctx.flags, 'state') ?? 'open',
        limit: flagNumber(ctx.flags, 'limit') ?? 30,
      },
    },
  );
  if (ctx.runtime.json) {
    printJson(pulls);
    return;
  }
  printTable(
    ['#', 'TITLE', 'STATE', 'USER', 'LABELS', 'UPDATED'],
    pulls.map((pull) => [
      String(pull.number),
      truncate(pull.title, 58),
      pull.state,
      pull.user,
      truncate(pull.labels.join(','), 24),
      timeAgo(pull.updatedAt),
    ]),
    { align: ['right', 'left', 'left', 'left', 'left', 'left'], maxWidth: [5, 58, 8, 18, 24, 12] },
  );
}

async function issue(ctx: CommandContext): Promise<void> {
  const repoArg = ctx.positionals[1] ?? requireFlag(ctx.flags, 'repo');
  const number = ctx.positionals[2] ?? requireFlag(ctx.flags, 'number');
  const { owner, repo } = splitRepo(repoArg);
  const detail = await ctx.client.request<GitHubIssue & { body: string | null }>(
    'GET',
    `/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${number}`,
  );
  if (ctx.runtime.json) {
    printJson(detail);
    return;
  }
  line(color.bold(`#${detail.number} ${detail.title}`));
  printKeyValues([
    ['state', detail.state],
    ['user', detail.user],
    ['labels', detail.labels.join(', ') || '—'],
    ['comments', String(detail.comments)],
    ['url', detail.htmlUrl],
  ]);
  if (detail.body) {
    line();
    line(detail.body);
  }
}

async function createIssue(ctx: CommandContext): Promise<void> {
  const repoArg = ctx.positionals[1] ?? requireFlag(ctx.flags, 'repo');
  const { owner, repo } = splitRepo(repoArg);
  const title = requireFlag(ctx.flags, 'title');
  const body =
    flagString(ctx.flags, 'body') ??
    (await readSecret(ctx.flags, 'body', 'body-stdin', 'HACINGHUB_GITHUB_BODY', 'Issue body').catch(() => ''));
  const created = await ctx.client.request<GitHubIssue>(
    'POST',
    `/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
    { body: { title, body } },
  );
  if (ctx.runtime.json) printJson(created);
  else line(`Created ${created.htmlUrl}`);
}

async function comment(ctx: CommandContext): Promise<void> {
  const repoArg = ctx.positionals[1] ?? requireFlag(ctx.flags, 'repo');
  const number = ctx.positionals[2] ?? requireFlag(ctx.flags, 'number');
  const { owner, repo } = splitRepo(repoArg);
  const body =
    flagString(ctx.flags, 'body') ??
    (await readSecret(ctx.flags, 'body', 'body-stdin', 'HACINGHUB_GITHUB_BODY', 'Comment body'));
  const created = await ctx.client.request<{ htmlUrl: string }>(
    'POST',
    `/github/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${number}/comments`,
    { body: { body } },
  );
  if (ctx.runtime.json) printJson(created);
  else line(`Commented: ${created.htmlUrl}`);
}
