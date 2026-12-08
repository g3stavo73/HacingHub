import type { FastifyInstance } from 'fastify';
import { terminalExecSchema } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import type { TerminalCommandRow, TerminalSessionRow } from '../db/rows.js';
import { audit } from '../auth.js';
import { badRequest, notFound } from '../http/errors.js';
import { parseBody } from '../lib/validate.js';
import {
  createSession,
  executeTerminalCommand,
  listCommands,
  listSessions,
  toCommandView,
} from '../services/terminal.js';

export function registerTerminalRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/terminal/sessions', async (request) => listSessions(ctx, request.user!.id));

  app.post('/terminal/sessions', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const body = request.body as { name?: unknown; cwd?: unknown };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 60 || !/^[a-zA-Z0-9 _.-]+$/.test(name)) {
      throw badRequest('Session name must be 1-60 characters using letters, numbers, spaces, dot, dash or underscore');
    }
    const cwd = typeof body?.cwd === 'string' ? body.cwd.trim().slice(0, 300) : '';
    const existing = ctx.db.get<TerminalSessionRow>(
      'SELECT * FROM terminal_sessions WHERE user_id = ? AND name = ?',
      request.user!.id,
      name,
    );
    if (existing) throw badRequest('A terminal session with that name already exists');
    const session = await createSession(ctx, request.user!.id, { name, cwd });
    audit(ctx.db, request.user!.id, 'terminal.session_create', 'terminal_session', session.id, null, request.ip);
    return reply.code(201).send(session);
  });

  app.delete('/terminal/sessions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = ctx.db.run(
      'DELETE FROM terminal_sessions WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (result.changes === 0) throw notFound('Terminal session not found');
    audit(ctx.db, request.user!.id, 'terminal.session_delete', 'terminal_session', id, null, request.ip);
    return reply.code(204).send();
  });

  app.get('/terminal/sessions/:id/commands', async (request) => {
    const { id } = request.params as { id: string };
    const session = ctx.db.get<TerminalSessionRow>(
      'SELECT * FROM terminal_sessions WHERE id = ? AND user_id = ?',
      id,
      request.user!.id,
    );
    if (!session) throw notFound('Terminal session not found');
    const limit = Number((request.query as { limit?: string }).limit ?? 100) || 100;
    return listCommands(ctx, request.user!.id, id, limit);
  });

  // Boundary: this route runs commands typed by the signed-in user in their
  // own Terminal page — the user's own commands, not agent commands. Agents
  // must NEVER reach the terminal except through executeTool (approval +
  // policy checks in apps/api/src/tools/runtime.ts); there is no agent path
  // to this route or to executeTerminalCommand that bypasses it.
  app.post(
    '/terminal/sessions/:id/exec',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request) => {
      const { id } = request.params as { id: string };
      const session = ctx.db.get<TerminalSessionRow>(
        'SELECT * FROM terminal_sessions WHERE id = ? AND user_id = ?',
        id,
        request.user!.id,
      );
      if (!session) throw notFound('Terminal session not found');
      const input = parseBody(terminalExecSchema, request.body);
      const result = await executeTerminalCommand(ctx, request.user!.id, {
        sessionId: id,
        command: input.command,
        timeoutMs: input.timeoutMs,
      });
      audit(ctx.db, request.user!.id, 'terminal.exec', 'terminal_session', id, {
        status: result.status,
        exitCode: result.exitCode,
      }, request.ip);
      return result;
    },
  );

  app.get('/terminal/commands', async (request) => {
    const limit = Math.min(
      200,
      Math.max(1, Number((request.query as { limit?: string }).limit ?? 50) || 50),
    );
    return ctx.db
      .all<TerminalCommandRow>(
        'SELECT * FROM terminal_commands WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
        request.user!.id,
        limit,
      )
      .map(toCommandView);
  });
}
