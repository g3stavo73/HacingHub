import fs from 'node:fs/promises';
import path from 'node:path';
import { teamBoardKindSchema, type ToolSensitivity } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import { clip } from '../lib/util.js';
import { evaluateExpression } from './calculator.js';
import { safeHttpFetch } from './httpFetch.js';
import { webSearchConfig } from '../services/settings.js';
import { executeTerminalCommand } from '../services/terminal.js';
import { executeIntegration } from '../services/integrations.js';
import {
  formatTeamBoard,
  listTeamBoardEntries,
  postTeamBoardEntry,
  type TeamBoardSource,
} from '../services/teamBoard.js';

export interface ToolHandlerContext {
  ctx: AppContext;
  userId: string;
  args: Record<string, unknown>;
  runId?: string | null;
  runSource?: TeamBoardSource | null;
  agentKey?: string | null;
}

export interface ToolDefinition {
  slug: string;
  name: string;
  category: string;
  description: string;
  sensitivity: ToolSensitivity;
  requiresApproval: boolean;
  execution: 'in_process' | 'python_worker' | 'network';
  /**
   * Maximum wall-clock time the tool runtime allows a single handler call.
   * Defaults to 20s for high-sensitivity tools and 15s otherwise. Tools whose
   * legitimate work can run longer (e.g. terminal_exec, whose server cap is
   * 120s) must declare a longer budget here, otherwise the wrapper kills
   * them before their own timeout applies.
   */
  handlerTimeoutMs?: number;
  inputSchema: Record<string, unknown>;
  handler: (input: ToolHandlerContext) => Promise<string>;
}

function str(args: Record<string, unknown>, key: string, fallback = ''): string {
  const value = args[key];
  return typeof value === 'string' ? value : fallback;
}

function requireTeamRun(
  runId: string | null | undefined,
  runSource: TeamBoardSource | null | undefined,
): { runId: string; source: TeamBoardSource } {
  if (!runId || !runSource) {
    throw new Error('The team board is only available inside an orchestration or agent-system run');
  }
  return { runId, source: runSource };
}

function workspaceRoot(ctx: AppContext, userId: string): string {
  return path.resolve(ctx.config.dataDir, 'workspace', userId);
}

function safeWorkspacePath(root: string, relative: string): string {
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error('Path escapes the workspace');
  }
  return resolved;
}

export async function assertWorkspacePath(root: string, target: string): Promise<void> {
  const realRoot = await fs.realpath(root);
  let probe = target === root ? root : path.dirname(target);
  let parent: string | null = null;
  while (!parent) {
    parent = await fs.realpath(probe).catch(() => null);
    const next = path.dirname(probe);
    if (parent || next === probe) break;
    probe = next;
  }
  if (!parent || (parent !== realRoot && !parent.startsWith(realRoot + path.sep))) {
    throw new Error('Path escapes the workspace');
  }
  const existing = await fs.lstat(target).catch(() => null);
  if (!existing) return;
  const real = await fs.realpath(target);
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
    throw new Error('Path escapes the workspace');
  }
}

async function ensureWorkspace(ctx: AppContext, userId: string): Promise<string> {
  const root = workspaceRoot(ctx, userId);
  await fs.mkdir(root, { recursive: true });
  return root;
}

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.csv', '.tsv', '.yaml', '.yml', '.toml', '.ini', '.log',
  '.js', '.ts', '.tsx', '.jsx', '.py', '.php', '.cs', '.html', '.css', '.sql', '.xml',
]);

async function walk(dir: string, files: string[], depth = 0): Promise<void> {
  if (depth > 6 || files.length > 2000) return;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, files, depth + 1);
    else if (entry.isFile()) files.push(full);
  }
}


function githubForTool(ctx: AppContext, userId: string) {
  if (!ctx.githubApp) {
    throw new Error(
      'GitHub App is not configured. Set HACINGHUB_GITHUB_APP_ID and HACINGHUB_GITHUB_APP_PRIVATE_KEY (or _PATH) on the API.',
    );
  }
  const user = ctx.db.get<{ role: string }>('SELECT role FROM users WHERE id = ?', userId);
  if (user?.role !== 'admin' && !ctx.githubApp.allowAllUsers) {
    throw new Error('The platform GitHub App is restricted to admin accounts');
  }
  return ctx.githubApp;
}

export const BUILTIN_TOOLS: ToolDefinition[] = [
  {
    slug: 'calculator',
    name: 'Calculator',
    category: 'Data',
    description: 'Evaluate arithmetic expressions with a fixed safe grammar (no code execution).',
    sensitivity: 'low',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: { expression: { type: 'string', description: 'e.g. (12*3 + sqrt(81)) / 5' } },
      required: ['expression'],
    },
    async handler({ args }) {
      const expression = str(args, 'expression');
      if (!expression) throw new Error('expression is required');
      const value = evaluateExpression(expression);
      return `${expression} = ${value}`;
    },
  },
  {
    slug: 'team_status',
    name: 'Team board status',
    category: 'Collaboration',
    description:
      'Read the shared team board for the current run: what each agent is doing, findings, questions, claims and artifacts.',
    sensitivity: 'low',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '1-50 entries, default 20' },
      },
    },
    async handler({ ctx, userId, args, runId, runSource }) {
      const run = requireTeamRun(runId, runSource);
      const requested =
        typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 20;
      const limit = Math.min(50, Math.max(1, Math.floor(requested)));
      return formatTeamBoard(listTeamBoardEntries(ctx, userId, run.source, run.runId, limit));
    },
  },
  {
    slug: 'team_post',
    name: 'Team board post',
    category: 'Collaboration',
    description:
      'Publish a short status, finding, question, claim or artifact to the shared team board so other agents can see it.',
    sensitivity: 'low',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          description: 'status, finding, question, answer, claim, artifact, review or note',
        },
        subject: { type: 'string', description: 'Short subject, e.g. a file path or task name' },
        content: { type: 'string', description: 'What the other agents should know' },
      },
      required: ['content'],
    },
    async handler({ ctx, userId, args, runId, runSource, agentKey }) {
      const run = requireTeamRun(runId, runSource);
      const kind = teamBoardKindSchema.safeParse(str(args, 'kind', 'status'));
      if (!kind.success) throw new Error('kind must be a valid team board kind');
      const entry = postTeamBoardEntry(ctx, {
        userId,
        source: run.source,
        runId: run.runId,
        agentKey: agentKey ?? 'agent',
        kind: kind.data,
        subject: str(args, 'subject'),
        content: str(args, 'content'),
      });
      return `Posted ${entry.kind}${entry.subject ? ` (${entry.subject})` : ''} to the team board.`;
    },
  },
  {
    slug: 'current_time',
    name: 'Current time',
    category: 'Data',
    description: 'Return the current date and time in UTC or a named IANA timezone.',
    sensitivity: 'low',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: { timezone: { type: 'string', description: 'IANA timezone, e.g. Europe/Madrid' } },
    },
    async handler({ args }) {
      const timezone = str(args, 'timezone', 'UTC');
      const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        dateStyle: 'full',
        timeStyle: 'long',
      });
      return `${formatter.format(new Date())} (${timezone})`;
    },
  },
  {
    slug: 'text_stats',
    name: 'Text statistics',
    category: 'Data',
    description: 'Compute word, character, line and lexical-diversity statistics for text.',
    sensitivity: 'low',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    async handler({ args }) {
      const text = str(args, 'text');
      const words = text.trim() ? text.trim().split(/\s+/) : [];
      const unique = new Set(words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean));
      return JSON.stringify(
        {
          characters: text.length,
          words: words.length,
          lines: text ? text.split('\n').length : 0,
          uniqueWords: unique.size,
          lexicalDiversity: words.length ? Number((unique.size / words.length).toFixed(4)) : 0,
          averageWordLength: words.length
            ? Number((words.reduce((n, w) => n + w.length, 0) / words.length).toFixed(2))
            : 0,
        },
        null,
        2,
      );
    },
  },
  {
    slug: 'json_query',
    name: 'JSON query',
    category: 'Data',
    description: 'Read a dot/bracket path from a JSON document, optionally returning its type.',
    sensitivity: 'low',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: {
        json: { type: 'string', description: 'JSON document as text' },
        path: { type: 'string', description: 'e.g. items[0].name' },
      },
      required: ['json'],
    },
    async handler({ args }) {
      const raw = args.json;
      const document = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const pathExpression = str(args, 'path');
      if (!pathExpression) return JSON.stringify(document, null, 2).slice(0, 20_000);
      const segments = pathExpression
        .replace(/\[(\d+)\]/g, '.$1')
        .split('.')
        .filter(Boolean);
      let current: unknown = document;
      for (const segment of segments) {
        if (current === null || current === undefined) return 'null';
        if (Array.isArray(current)) {
          const index = Number(segment);
          current = current[index];
        } else if (typeof current === 'object') {
          current = (current as Record<string, unknown>)[segment];
        } else {
          return 'null';
        }
      }
      return typeof current === 'string' ? current : JSON.stringify(current, null, 2);
    },
  },
  {
    slug: 'file_search',
    name: 'Workspace file search',
    category: 'Development',
    description: 'Search text files inside your private workspace for a literal string.',
    sensitivity: 'medium',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        maxResults: { type: 'number', description: '1-50, default 20' },
      },
      required: ['query'],
    },
    async handler({ ctx, userId, args }) {
      const root = await ensureWorkspace(ctx, userId);
      const query = str(args, 'query');
      if (!query) throw new Error('query is required');
      const maxResults = Math.min(50, Math.max(1, Number(args.maxResults ?? 20) || 20));
      const files: string[] = [];
      await walk(root, files);
      const results: Array<{ file: string; line: number; excerpt: string }> = [];
      for (const file of files) {
        if (results.length >= maxResults) break;
        if (!TEXT_EXTENSIONS.has(path.extname(file).toLowerCase())) continue;
        const stat = await fs.stat(file).catch(() => null);
        if (!stat || stat.size > 1_000_000) continue;
        const content = await fs.readFile(file, 'utf8').catch(() => '');
        if (!content.includes(query)) continue;
        const lines = content.split('\n');
        for (let i = 0; i < lines.length && results.length < maxResults; i += 1) {
          if (lines[i]!.includes(query)) {
            results.push({
              file: path.relative(root, file),
              line: i + 1,
              excerpt: lines[i]!.trim().slice(0, 300),
            });
          }
        }
      }
      return JSON.stringify({ workspace: root, query, results }, null, 2);
    },
  },
  {
    slug: 'file_read',
    name: 'Workspace file read',
    category: 'Development',
    description: 'Read a UTF-8 text file from your private workspace.',
    sensitivity: 'medium',
    requiresApproval: false,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Relative path inside the workspace' } },
      required: ['path'],
    },
    async handler({ ctx, userId, args }) {
      const root = await ensureWorkspace(ctx, userId);
      const target = safeWorkspacePath(root, str(args, 'path'));
      await assertWorkspacePath(root, target);
      const stat = await fs.stat(target);
      if (stat.size > 1_000_000) throw new Error('File is larger than 1MB');
      return fs.readFile(target, 'utf8');
    },
  },
  {
    slug: 'file_write',
    name: 'Workspace file write',
    category: 'Development',
    description: 'Write a UTF-8 text file inside your private workspace.',
    sensitivity: 'high',
    requiresApproval: true,
    execution: 'in_process',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside the workspace' },
        content: { type: 'string' },
      },
      required: ['path', 'content'],
    },
    async handler({ ctx, userId, args }) {
      const root = await ensureWorkspace(ctx, userId);
      const target = safeWorkspacePath(root, str(args, 'path'));
      const content = str(args, 'content');
      if (content.length > 1_000_000) throw new Error('Content is larger than 1MB');
      await assertWorkspacePath(root, target);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await assertWorkspacePath(root, target);
      await fs.writeFile(target, content, 'utf8');
      return `Wrote ${content.length} characters to ${path.relative(root, target)}`;
    },
  },
  {
    slug: 'http_fetch',
    name: 'HTTP fetch',
    category: 'Integration',
    description: 'Fetch a public HTTP(S) URL with SSRF protection, redirect validation and size limits.',
    sensitivity: 'high',
    requiresApproval: true,
    execution: 'network',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] },
        headers: { type: 'object' },
        body: { type: 'string' },
        timeoutMs: { type: 'number' },
      },
      required: ['url'],
    },
    async handler({ args }) {
      const headers =
        args.headers && typeof args.headers === 'object'
          ? Object.fromEntries(
              Object.entries(args.headers as Record<string, unknown>)
                .filter(([, v]) => typeof v === 'string')
                .map(([k, v]) => [k, v as string]),
            )
          : undefined;
      const result = await safeHttpFetch({
        url: str(args, 'url'),
        method: str(args, 'method', 'GET'),
        headers,
        body: typeof args.body === 'string' ? args.body : undefined,
        timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
      });
      return JSON.stringify(result, null, 2).slice(0, 20_000);
    },
  },
  {
    slug: 'python_exec',
    name: 'Python execution',
    category: 'Development',
    description: 'Run Python code in an isolated worker with CPU, memory and time limits.',
    sensitivity: 'high',
    requiresApproval: true,
    execution: 'python_worker',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        timeoutMs: { type: 'number', description: '1000-10000' },
      },
      required: ['code'],
    },
    async handler({ ctx, args }) {
      const code = str(args, 'code');
      if (!code) throw new Error('code is required');
      const timeoutMs = Math.min(10_000, Math.max(1000, Number(args.timeoutMs ?? 5000) || 5000));
      const result = await ctx.aiWorker.runPython(code, timeoutMs);
      return JSON.stringify(result, null, 2);
    },
  },
  {
    slug: 'data_analyze',
    name: 'Data analysis',
    category: 'Data',
    description: 'Describe, correlate, group or aggregate tabular JSON rows using the Python worker.',
    sensitivity: 'medium',
    requiresApproval: false,
    execution: 'python_worker',
    inputSchema: {
      type: 'object',
      properties: {
        rows: { type: 'array', items: { type: 'object' } },
        operation: { type: 'string', enum: ['describe', 'correlation', 'groupby', 'aggregate'] },
        column: { type: 'string' },
        groupBy: { type: 'string' },
        metric: { type: 'string' },
      },
      required: ['rows', 'operation'],
    },
    async handler({ ctx, args }) {
      if (!Array.isArray(args.rows)) throw new Error('rows must be an array');
      if (args.rows.length > 5000) throw new Error('At most 5000 rows are accepted');
      const operation = str(args, 'operation', 'describe');
      if (!['describe', 'correlation', 'groupby', 'aggregate'].includes(operation)) {
        throw new Error('Unknown operation');
      }
      const result = await ctx.aiWorker.analyze({
        rows: args.rows as Array<Record<string, unknown>>,
        operation: operation as 'describe' | 'correlation' | 'groupby' | 'aggregate',
        column: typeof args.column === 'string' ? args.column : undefined,
        groupBy: typeof args.groupBy === 'string' ? args.groupBy : undefined,
        metric: typeof args.metric === 'string' ? args.metric : undefined,
      });
      return JSON.stringify(result, null, 2).slice(0, 20_000);
    },
  },
  {
    slug: 'terminal_exec',
    name: 'Agent terminal',
    category: 'Development',
    description:
      'Run a shell command inside the private per-user workspace with output capture, timeouts and resource limits. During a run each agent gets its own private session, so cwd and command history are not shared with other agents.',
    sensitivity: 'high',
    requiresApproval: true,
    execution: 'in_process',
    // The terminal itself accepts up to the 120s server cap; the tool wrapper
    // must not kill it sooner.
    handlerTimeoutMs: 120_000,
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to run' },
        session: {
          type: 'string',
          description:
            'Private session label. Defaults to one session per agent during a run; set it only if you need a second shell.',
        },
        timeoutMs: { type: 'number', description: '1000-60000; server cap applies' },
      },
      required: ['command'],
    },
    async handler({ ctx, userId, args, runId, agentKey }) {
      const command = str(args, 'command');
      if (!command) throw new Error('command is required');
      const requested = str(args, 'session', 'agent');
      const sessionName =
        runId && agentKey ? clip(`${requested}-${agentKey}`, 80) : requested;
      const result = await executeTerminalCommand(ctx, userId, {
        sessionName,
        command,
        timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
      });
      return JSON.stringify(result, null, 2);
    },
  },
  {
    slug: 'integration_call',
    name: 'AI integration call',
    category: 'Integration',
    description:
      'Invoke an authorized HTTP, MCP or CLI integration operation configured by the user.',
    sensitivity: 'high',
    requiresApproval: true,
    execution: 'network',
    inputSchema: {
      type: 'object',
      properties: {
        integration: { type: 'string', description: 'Integration id or exact name' },
        operation: { type: 'string', description: 'Configured operation name' },
        args: { type: 'object', description: 'Operation arguments' },
      },
      required: ['integration', 'operation'],
    },
    async handler({ ctx, userId, args }) {
      const reference = str(args, 'integration');
      const operation = str(args, 'operation');
      if (!reference || !operation) throw new Error('integration and operation are required');
      const row = ctx.db.get<import('../db/rows.js').IntegrationRow>(
        'SELECT * FROM integrations WHERE user_id = ? AND (id = ? OR name = ?) LIMIT 1',
        userId,
        reference,
        reference,
      );
      if (!row) throw new Error('Integration not found');
      const result = await executeIntegration(
        ctx,
        userId,
        row,
        operation,
        args.args && typeof args.args === 'object'
          ? (args.args as Record<string, unknown>)
          : {},
      );
      return JSON.stringify(result, null, 2);
    },
  },
  {
    slug: 'web_search',
    name: 'Web search',
    category: 'Research',
    description: 'Search the web through a user-configured Tavily or SearXNG endpoint.',
    sensitivity: 'medium',
    requiresApproval: false,
    execution: 'network',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        maxResults: { type: 'number', description: '1-10, default 5' },
      },
      required: ['query'],
    },
    async handler({ ctx, userId, args }) {
      const query = str(args, 'query');
      if (!query) throw new Error('query is required');
      const config = webSearchConfig(ctx, userId);
      if (config.kind === 'none') {
        throw new Error(
          'Web search is not configured. Add a Tavily API key or a SearXNG URL in Settings.',
        );
      }
      const maxResults = Math.min(10, Math.max(1, Number(args.maxResults ?? 5) || 5));
      if (config.kind === 'tavily') {
        if (!config.apiKey) throw new Error('Tavily API key is missing');
        const response = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ api_key: config.apiKey, query, max_results: maxResults }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) throw new Error(`Tavily HTTP ${response.status}`);
        const body = (await response.json()) as {
          results?: Array<{ title?: string; url?: string; content?: string; score?: number }>;
        };
        return JSON.stringify(
          (body.results ?? []).map((r) => ({
            title: r.title,
            url: r.url,
            snippet: r.content,
            score: r.score,
          })),
          null,
          2,
        );
      }
      if (!config.url) throw new Error('SearXNG URL is missing');
      const endpoint = new URL('/search', config.url);
      endpoint.searchParams.set('q', query);
      endpoint.searchParams.set('format', 'json');
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`SearXNG HTTP ${response.status}`);
      const body = (await response.json()) as {
        results?: Array<{ title?: string; url?: string; content?: string }>;
      };
      return JSON.stringify((body.results ?? []).slice(0, maxResults), null, 2);
    },
  },
  {
    slug: 'github_read',
    name: 'GitHub read',
    category: 'Development',
    description:
      'Read repositories, issues and pull requests through the platform GitHub App installation. Requires an admin account or an app configured to allow all users.',
    sensitivity: 'medium',
    requiresApproval: false,
    execution: 'network',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'repos', 'issues', 'pulls', 'issue'] },
        repo: { type: 'string', description: 'owner/repo, required for issues, pulls and issue' },
        number: { type: 'number', description: 'Issue or pull number' },
        owner: { type: 'string', description: 'Optional installation owner for repos' },
        state: { type: 'string', enum: ['open', 'closed', 'all'] },
        limit: { type: 'number', description: '1-100, default 30' },
      },
      required: ['action'],
    },
    async handler({ ctx, userId, args }) {
      const github = githubForTool(ctx, userId);
      const action = str(args, 'action', 'status');
      if (action === 'status') {
        let installations: unknown[] = [];
        let error: string | null = null;
        try {
          installations = await github.listInstallations();
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        return JSON.stringify(
          {
            configured: true,
            slug: github.slug,
            installUrl: github.installUrl,
            writeEnabled: github.writeEnabled,
            allowAllUsers: github.allowAllUsers,
            installations,
            error,
          },
          null,
          2,
        );
      }
      if (action === 'repos') {
        return JSON.stringify(await github.listRepos(str(args, 'owner') || undefined), null, 2);
      }
      const repo = str(args, 'repo');
      if (!repo) throw new Error('repo is required for this action');
      if (action === 'issues' || action === 'pulls') {
        const state = str(args, 'state', 'open');
        const limit = Math.min(100, Math.max(1, Number(args.limit ?? 30) || 30));
        const items =
          action === 'issues'
            ? await github.listIssues(repo, state, limit)
            : await github.listPulls(repo, state, limit);
        return JSON.stringify(items, null, 2);
      }
      if (action === 'issue') {
        const number = Number(args.number);
        if (!Number.isInteger(number) || number <= 0) throw new Error('number is required');
        return JSON.stringify(await github.getIssue(repo, number), null, 2);
      }
      throw new Error(`Unknown GitHub read action: ${action}`);
    },
  },
  {
    slug: 'github_write',
    name: 'GitHub write',
    category: 'Development',
    description:
      'Create an issue or comment on an issue through the platform GitHub App. Writes require explicit approval and HACINGHUB_GITHUB_APP_WRITE_ENABLED=1.',
    sensitivity: 'high',
    requiresApproval: true,
    execution: 'network',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create_issue', 'comment'] },
        repo: { type: 'string', description: 'owner/repo' },
        title: { type: 'string', description: 'Issue title for create_issue' },
        body: { type: 'string', description: 'Issue or comment body' },
        number: { type: 'number', description: 'Issue number for comment' },
      },
      required: ['action', 'repo'],
    },
    async handler({ ctx, userId, args }) {
      const github = githubForTool(ctx, userId);
      if (!github.writeEnabled) {
        throw new Error('GitHub App writes are disabled. Set HACINGHUB_GITHUB_APP_WRITE_ENABLED=1 on the API.');
      }
      const action = str(args, 'action');
      const repo = str(args, 'repo');
      if (!repo) throw new Error('repo is required');
      if (action === 'create_issue') {
        const title = str(args, 'title');
        if (!title) throw new Error('title is required');
        return JSON.stringify(await github.createIssue(repo, title, str(args, 'body')), null, 2);
      }
      if (action === 'comment') {
        const number = Number(args.number);
        if (!Number.isInteger(number) || number <= 0) throw new Error('number is required');
        return JSON.stringify(await github.comment(repo, number, str(args, 'body')), null, 2);
      }
      throw new Error(`Unknown GitHub write action: ${action}`);
    },
  },

];

export const TOOL_MAP = new Map(BUILTIN_TOOLS.map((tool) => [tool.slug, tool]));
