import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { badRequest, notFound } from '../http/errors.js';
import { assertWorkspacePath } from '../tools/builtin.js';
import { audit } from '../auth.js';

/**
 * IDE routes — the in-app code editor for the agent workspace.
 *
 * Boundary (same rule as the terminal exec route in routes/terminal.ts):
 * these endpoints serve the signed-in user's own edits in the IDE page.
 * They are the user's own action, not an agent action. Agents must NEVER
 * reach the workspace except through the tool runtime — agent file writes
 * go through the `file_write` tool, which is high-sensitivity and
 * approval-gated (see apps/api/src/tools/builtin.ts and runtime.ts).
 * There is no agent path to these routes that bypasses that approval.
 *
 * All paths are scoped to the requesting user's workspace
 * `<dataDir>/workspace/<userId>` and checked with the same traversal
 * protection the file tools use (`safeWorkspacePath` +
 * `assertWorkspacePath`, including symlink-escape checks).
 */

const MAX_FILE_BYTES = 1_000_000;
const MAX_TREE_FILES = 2000;
const MAX_TREE_DEPTH = 6;

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.csv', '.tsv', '.yaml', '.yml', '.toml', '.ini', '.log',
  '.js', '.ts', '.tsx', '.jsx', '.py', '.php', '.cs', '.html', '.css', '.sql', '.xml',
]);

function workspaceRoot(ctx: AppContext, userId: string): string {
  return path.resolve(ctx.config.dataDir, 'workspace', userId);
}

function safeWorkspacePath(root: string, relative: string): string {
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw badRequest('Path escapes the workspace');
  }
  return resolved;
}

function requireRelativePath(value: unknown, field = 'path'): string {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${field} is required`);
  if (path.isAbsolute(value)) throw badRequest('Path must be relative to the workspace');
  return value;
}

export interface IdeTreeEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number | null;
  editable: boolean;
  children?: IdeTreeEntry[];
}

async function readTree(dir: string, root: string, depth = 0, budget: { left: number }): Promise<IdeTreeEntry[]> {
  if (depth > MAX_TREE_DEPTH || budget.left <= 0) return [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: IdeTreeEntry[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    if (budget.left <= 0) break;
    const full = path.join(dir, entry.name);
    const relative = path.relative(root, full);
    if (entry.isDirectory()) {
      budget.left -= 1;
      out.push({
        name: entry.name,
        path: relative,
        type: 'directory',
        size: null,
        editable: false,
        children: await readTree(full, root, depth + 1, budget),
      });
    } else if (entry.isFile()) {
      budget.left -= 1;
      const stat = await fs.stat(full).catch(() => null);
      out.push({
        name: entry.name,
        path: relative,
        type: 'file',
        size: stat?.size ?? null,
        editable: TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase()),
      });
    }
  }
  return out;
}

export function registerIdeRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/ide/tree', async (request) => {
    const root = workspaceRoot(ctx, request.user!.id);
    await fs.mkdir(root, { recursive: true });
    return readTree(root, root, 0, { left: MAX_TREE_FILES });
  });

  app.get('/ide/file', async (request) => {
    const query = request.query as { path?: unknown };
    const relative = requireRelativePath(query.path);
    const root = workspaceRoot(ctx, request.user!.id);
    await fs.mkdir(root, { recursive: true });
    const target = safeWorkspacePath(root, relative);
    await assertWorkspacePath(root, target).catch((error: Error) => {
      throw badRequest(error.message);
    });
    const stat = await fs.stat(target).catch(() => null);
    if (!stat || !stat.isFile()) throw notFound('File not found');
    if (stat.size > MAX_FILE_BYTES) throw badRequest('File is larger than 1MB');
    if (!TEXT_EXTENSIONS.has(path.extname(target).toLowerCase())) {
      throw badRequest('Only text files can be opened in the IDE');
    }
    return { path: relative, size: stat.size, content: await fs.readFile(target, 'utf8') };
  });

  app.put('/ide/file', async (request, reply) => {
    const body = request.body as { path?: unknown; content?: unknown };
    const relative = requireRelativePath(body.path);
    if (typeof body.content !== 'string') throw badRequest('content is required');
    if (body.content.length > MAX_FILE_BYTES) throw badRequest('Content is larger than 1MB');
    if (!TEXT_EXTENSIONS.has(path.extname(relative).toLowerCase())) {
      throw badRequest('Only text files can be saved from the IDE');
    }
    const root = workspaceRoot(ctx, request.user!.id);
    await fs.mkdir(root, { recursive: true });
    const target = safeWorkspacePath(root, relative);
    await assertWorkspacePath(root, target).catch((error: Error) => {
      throw badRequest(error.message);
    });
    await fs.mkdir(path.dirname(target), { recursive: true });
    await assertWorkspacePath(root, target).catch((error: Error) => {
      throw badRequest(error.message);
    });
    await fs.writeFile(target, body.content, 'utf8');
    audit(ctx.db, request.user!.id, 'ide.file_write', 'ide_file', relative, null, request.ip);
    return reply.code(200).send({ path: relative, size: body.content.length });
  });
}
