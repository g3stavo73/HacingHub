import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { TerminalCommandView, TerminalSessionView } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { TerminalCommandRow, TerminalSessionRow } from '../db/rows.js';
import { newId, now, truncate } from '../lib/util.js';

const DENIED_PATTERNS: Array<[RegExp, string]> = [
  [/\bsudo\b/, 'sudo is not available to agent terminals'],
  [/\bsu\s+-/, 'switching users is not allowed'],
  [/\b(mount|umount|chroot|nsenter|unshare)\b/, 'namespace and mount operations are not allowed'],
  [/\b(docker|podman|nerdctl)\b/, 'container control is not available from the agent terminal'],
  [/\b(reboot|shutdown|poweroff)\b/, 'host power operations are not allowed'],
  [/\bmkfs(\.|\s|$)/, 'filesystem formatting is not allowed'],
  [/\bdd\s+if=/, 'raw device copies are not allowed'],
  [/\/etc\/(shadow|passwd|sudoers)/, 'system credential files are blocked'],
  [/\/root(\/|\s|$)/, 'the root home directory is blocked'],
  [/\/proc\/1(\/|\s|$)/, 'host process internals are blocked'],
  [/\/home\/[^/\s]+\/\.ssh/, 'host SSH material is blocked'],
];

export function terminalWorkspace(ctx: AppContext, userId: string): string {
  return path.resolve(ctx.config.dataDir, 'workspace', userId);
}

/**
 * Cheap guard against trivially bypassable `rm -rf /` variants (`rm -rf /*`,
 * `rm -rf /tmp/../`, `rm -rf //`, `rm -f -r /`, …). This is NOT a sandbox:
 * the denylist is documented as not-a-boundary and a determined command can
 * still do damage; it only stops the one-liner accidents.
 */
function isDestructiveRm(command: string): boolean {
  for (const match of command.matchAll(/(?:^|[;&|]\s*)rm\b([^\n;&|]*)/g)) {
    const tokens = (match[1] ?? '').trim().split(/\s+/).filter(Boolean);
    let recursive = false;
    let force = false;
    let endOfFlags = false;
    for (const token of tokens) {
      if (!endOfFlags && token === '--') {
        endOfFlags = true;
        continue;
      }
      if (!endOfFlags && token.startsWith('-') && token !== '-') {
        if (token.startsWith('--')) {
          if (token === '--recursive') recursive = true;
          if (token === '--force') force = true;
        } else {
          if (token.includes('r') || token.includes('R')) recursive = true;
          if (token.includes('f')) force = true;
        }
        continue;
      }
      if (recursive && force) {
        const target = token.replace(/^['"]|['"]$/g, '');
        if (target.startsWith('/*')) return true;
        if (target.startsWith('/') && path.posix.normalize(target) === '/') return true;
      }
    }
  }
  return false;
}

function safeJoin(root: string, relative: string): string {
  const resolved = path.resolve(root, relative || '.');
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error('Terminal path escapes the workspace');
  }
  return resolved;
}

async function ensureRoot(ctx: AppContext, userId: string): Promise<string> {
  const root = terminalWorkspace(ctx, userId);
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  await fs.mkdir(path.join(root, '.tmp'), { recursive: true, mode: 0o700 });
  await fs.chmod(root, 0o700).catch(() => undefined);
  return root;
}

export function toSessionView(row: TerminalSessionRow, commandCount = 0, lastExitCode: number | null = null): TerminalSessionView {
  return {
    id: row.id,
    name: row.name,
    cwd: row.cwd,
    status: row.status,
    commandCount,
    lastExitCode,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toCommandView(row: TerminalCommandRow): TerminalCommandView {
  return {
    id: row.id,
    sessionId: row.session_id,
    command: row.command,
    cwd: row.cwd,
    status: row.status as TerminalCommandView['status'],
    exitCode: row.exit_code,
    stdout: row.stdout,
    stderr: row.stderr,
    durationMs: row.duration_ms,
    createdAt: row.created_at,
  };
}

export async function listSessions(ctx: AppContext, userId: string): Promise<TerminalSessionView[]> {
  const rows = ctx.db.all<
    TerminalSessionRow & { command_count: number; last_exit_code: number | null }
  >(
    `SELECT s.*,
       COUNT(c.id) AS command_count,
       (SELECT c2.exit_code FROM terminal_commands c2
         WHERE c2.session_id = s.id ORDER BY c2.created_at DESC LIMIT 1) AS last_exit_code
     FROM terminal_sessions s
     LEFT JOIN terminal_commands c ON c.session_id = s.id
     WHERE s.user_id = ?
     GROUP BY s.id
     ORDER BY s.updated_at DESC`,
    userId,
  );
  return rows.map((row) => toSessionView(row, row.command_count, row.last_exit_code));
}

export async function createSession(
  ctx: AppContext,
  userId: string,
  input: { name: string; cwd?: string },
): Promise<TerminalSessionView> {
  if (!ctx.config.terminal.enabled) throw new Error('Agent terminal is disabled on this server');
  const root = await ensureRoot(ctx, userId);
  const cwd = (input.cwd ?? '').replace(/^\/+/, '').replace(/\/+$/, '');
  const target = safeJoin(root, cwd);
  await fs.mkdir(target, { recursive: true, mode: 0o700 });
  const id = newId('ts');
  const createdAt = now();
  ctx.db.run(
    `INSERT INTO terminal_sessions (id, user_id, name, cwd, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'ready', ?, ?)`,
    id,
    userId,
    input.name,
    cwd,
    createdAt,
    createdAt,
  );
  const row = ctx.db.get<TerminalSessionRow>('SELECT * FROM terminal_sessions WHERE id = ?', id);
  if (!row) throw new Error('Failed to create terminal session');
  return toSessionView(row, 0, null);
}

export async function getOrCreateSession(
  ctx: AppContext,
  userId: string,
  name = 'agent',
): Promise<TerminalSessionRow> {
  const existing = ctx.db.get<TerminalSessionRow>(
    'SELECT * FROM terminal_sessions WHERE user_id = ? AND name = ?',
    userId,
    name,
  );
  if (existing) return existing;
  const created = await createSession(ctx, userId, { name });
  const row = ctx.db.get<TerminalSessionRow>('SELECT * FROM terminal_sessions WHERE id = ?', created.id);
  if (!row) throw new Error('Failed to create terminal session');
  return row;
}

export async function listCommands(
  ctx: AppContext,
  userId: string,
  sessionId: string,
  limit = 100,
): Promise<TerminalCommandView[]> {
  const session = ctx.db.get<TerminalSessionRow>(
    'SELECT * FROM terminal_sessions WHERE id = ? AND user_id = ?',
    sessionId,
    userId,
  );
  if (!session) throw new Error('Terminal session not found');
  return ctx.db
    .all<TerminalCommandRow>(
      'SELECT * FROM terminal_commands WHERE session_id = ? ORDER BY created_at DESC LIMIT ?',
      sessionId,
      Math.min(200, Math.max(1, limit)),
    )
    .map(toCommandView);
}

function denied(command: string): string | null {
  if (command.includes('\0')) return 'NUL bytes are not allowed';
  if (isDestructiveRm(command)) return 'recursive deletion of the filesystem root is blocked';
  for (const [pattern, reason] of DENIED_PATTERNS) {
    if (pattern.test(command)) return reason;
  }
  return null;
}

interface SpawnResult {
  status: 'ok' | 'failed' | 'timeout';
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/** Exported for tests: the raw spawn result before the command row is stored. */
export function runCommand(
  ctx: AppContext,
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<SpawnResult> {
  const limit = ctx.config.terminal.maxOutputBytes;
  const started = Date.now();
  const isWindows = process.platform === 'win32';
  const shell = ctx.config.terminal.shell;
  const shellArgs = isWindows ? ['/d', '/s', '/c', command] : ['-lc', command];
  let executable = shell;
  let args = shellArgs;
  if (!isWindows && existsSync('/usr/bin/prlimit')) {
    executable = '/usr/bin/prlimit';
    args = [
      `--cpu=${Math.ceil(timeoutMs / 1000) + 1}`,
      '--as=536870912',
      '--nofile=256',
      '--',
      shell,
      ...shellArgs,
    ];
  }
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: cwd,
    TMPDIR: path.join(cwd, '.tmp'),
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TERM: 'dumb',
    GIT_TERMINAL_PROMPT: '0',
    PIP_NO_INPUT: '1',
    PYTHONUNBUFFERED: '1',
    HACINGHUB_WORKSPACE: cwd,
  };
  return new Promise((resolve) => {
    const child = spawn(executable, args, {
      cwd,
      env,
      detached: !isWindows,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let truncatedStdout = false;
    let truncatedStderr = false;
    let timedOut = false;
    // Append only up to the remaining cap so a single large chunk cannot
    // overshoot the limit before the truncated flag is set. stdout and stderr
    // keep separate caps (and separate truncation markers).
    const appendCapped = (text: string, stream: 'stdout' | 'stderr'): void => {
      const current = stream === 'stdout' ? stdout : stderr;
      const remaining = limit - current.length;
      if (remaining <= 0) {
        if (stream === 'stdout') truncatedStdout = true;
        else truncatedStderr = true;
        return;
      }
      if (text.length <= remaining) {
        if (stream === 'stdout') stdout += text;
        else stderr += text;
      } else {
        if (stream === 'stdout') {
          stdout += text.slice(0, remaining);
          truncatedStdout = true;
        } else {
          stderr += text.slice(0, remaining);
          truncatedStderr = true;
        }
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (!isWindows && child.pid) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      appendCapped(chunk.toString('utf8'), 'stdout');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      appendCapped(chunk.toString('utf8'), 'stderr');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({
        status: 'failed',
        exitCode: null,
        stdout: '',
        stderr: `Failed to start terminal: ${error.message}`,
        durationMs: Date.now() - started,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const status = timedOut ? 'timeout' : code === 0 ? 'ok' : 'failed';
      const stdoutSuffix = truncatedStdout ? `\n…[output truncated at ${limit} bytes]` : '';
      const stderrSuffix = truncatedStderr ? `\n…[output truncated at ${limit} bytes]` : '';
      resolve({
        status,
        exitCode: timedOut ? null : code,
        stdout: stdout + stdoutSuffix,
        stderr: stderr + stderrSuffix + (timedOut ? `\nCommand timed out after ${timeoutMs}ms` : ''),
        durationMs: Date.now() - started,
      });
    });
  });
}

export async function executeTerminalCommand(
  ctx: AppContext,
  userId: string,
  input: { sessionId?: string; sessionName?: string; command: string; timeoutMs?: number },
): Promise<TerminalCommandView> {
  if (!ctx.config.terminal.enabled) throw new Error('Agent terminal is disabled on this server');
  const session = input.sessionId
    ? ctx.db.get<TerminalSessionRow>(
        'SELECT * FROM terminal_sessions WHERE id = ? AND user_id = ?',
        input.sessionId,
        userId,
      )
    : await getOrCreateSession(ctx, userId, input.sessionName ?? 'agent');
  if (!session) throw new Error('Terminal session not found');
  const root = await ensureRoot(ctx, userId);
  const cwd = safeJoin(root, session.cwd);
  const command = input.command.trim();
  const timeoutMs = Math.min(
    ctx.config.terminal.timeoutMs,
    Math.max(1000, input.timeoutMs ?? ctx.config.terminal.timeoutMs),
  );
  const blockReason = denied(command);
  const started = Date.now();
  const result: SpawnResult = blockReason
    ? { status: 'failed', exitCode: null, stdout: '', stderr: blockReason, durationMs: 0 }
    : await runCommand(ctx, command, cwd, timeoutMs);
  const status = blockReason ? 'denied' : result.status;
  const id = newId('tcmd');
  const createdAt = now();
  ctx.db.run(
    `INSERT INTO terminal_commands
      (id, user_id, session_id, command, cwd, status, exit_code, stdout, stderr, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    session.id,
    command,
    session.cwd,
    status,
    result.exitCode,
    truncate(result.stdout, ctx.config.terminal.maxOutputBytes),
    truncate(result.stderr, ctx.config.terminal.maxOutputBytes),
    Date.now() - started,
    createdAt,
  );
  ctx.db.run(
    "UPDATE terminal_sessions SET status = 'ready', updated_at = ? WHERE id = ?",
    createdAt,
    session.id,
  );
  const row = ctx.db.get<TerminalCommandRow>('SELECT * FROM terminal_commands WHERE id = ?', id);
  if (!row) throw new Error('Failed to record terminal command');
  return toCommandView(row);
}
