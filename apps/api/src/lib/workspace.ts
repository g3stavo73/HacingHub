import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppContext } from '../context.js';
import { badRequest } from '../http/errors.js';

/**
 * The per-user workspace shared by the file tools, the terminal, the IDE
 * and the chat workspace panel: `<dataDir>/workspace/<userId>`.
 */
export function userWorkspaceRoot(ctx: AppContext, userId: string): string {
  return path.resolve(ctx.config.dataDir, 'workspace', userId);
}

/** Resolve a relative path inside a workspace root, rejecting escapes. */
export function safeWorkspacePath(root: string, relative: string): string {
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw badRequest('Path escapes the workspace');
  }
  return resolved;
}

/** Reject a path whose real location is outside the workspace (symlink escape). */
export async function assertInsideWorkspace(root: string, target: string): Promise<void> {
  const realRoot = await fs.realpath(root).catch(() => null);
  const realTarget = await fs.realpath(target).catch(() => null);
  if (!realRoot || !realTarget) return;
  if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
    throw badRequest('Path escapes the workspace');
  }
}

/**
 * A conversation project is a folder inside the user's workspace
 * (`projects/<slug>`), so the file tools can still reach it with a relative
 * path and every existing workspace boundary still applies.
 */
export function projectRelativePath(slug: string): string {
  return path.posix.join('projects', slug);
}

export async function ensureProjectDir(
  ctx: AppContext,
  userId: string,
  slug: string,
): Promise<string> {
  const root = userWorkspaceRoot(ctx, userId);
  await fs.mkdir(root, { recursive: true });
  const dir = safeWorkspacePath(root, projectRelativePath(slug));
  await fs.mkdir(dir, { recursive: true });
  await assertInsideWorkspace(root, dir);
  return dir;
}

export interface WorkspaceInfo {
  /** Relative scope inside the user's workspace ('' for the workspace root). */
  root: string;
  name: string;
  branch: string | null;
  isRepo: boolean;
  /** Absolute path on the server; used only for a local "Open in VS Code" link. */
  absolutePath: string;
}

/** Read a project's name and git branch from `.git/HEAD` (no git binary needed). */
export async function workspaceInfo(
  ctx: AppContext,
  userId: string,
  root = '',
): Promise<WorkspaceInfo> {
  const workspace = userWorkspaceRoot(ctx, userId);
  const scope = root ? safeWorkspacePath(workspace, root) : workspace;
  await fs.mkdir(workspace, { recursive: true });
  await fs.mkdir(scope, { recursive: true });
  await assertInsideWorkspace(workspace, scope);
  const head = await fs.readFile(path.join(scope, '.git', 'HEAD'), 'utf8').catch(() => null);
  let branch: string | null = null;
  if (head) {
    const ref = head.match(/^ref:\s*refs\/heads\/(.+)$/m);
    branch = ref ? ref[1]!.trim() : head.trim().slice(0, 7) || null;
  }
  return {
    root: root ? path.posix.normalize(root) : '',
    name: root ? path.basename(scope) : 'workspace',
    branch,
    isRepo: head !== null,
    absolutePath: (await fs.realpath(scope).catch(() => scope)),
  };
}
