import fs from 'node:fs/promises';
import path from 'node:path';
import type { ToolSensitivity } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import { evaluateExpression } from './calculator.js';
import { safeHttpFetch } from './httpFetch.js';
import { webSearchConfig } from '../services/settings.js';

export interface ToolHandlerContext {
  ctx: AppContext;
  userId: string;
  args: Record<string, unknown>;
}

export interface ToolDefinition {
  slug: string;
  name: string;
  category: string;
  description: string;
  sensitivity: ToolSensitivity;
  requiresApproval: boolean;
  execution: 'in_process' | 'python_worker' | 'network';
  inputSchema: Record<string, unknown>;
  handler: (input: ToolHandlerContext) => Promise<string>;
}

function str(args: Record<string, unknown>, key: string, fallback = ''): string {
  const value = args[key];
  return typeof value === 'string' ? value : fallback;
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
      await fs.mkdir(path.dirname(target), { recursive: true });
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
];

export const TOOL_MAP = new Map(BUILTIN_TOOLS.map((tool) => [tool.slug, tool]));
