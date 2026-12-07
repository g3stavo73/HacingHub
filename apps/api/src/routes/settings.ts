import type { FastifyInstance } from 'fastify';
import { settingsPatchSchema } from '@hacinghub/shared';
import type { AppContext } from '../context.js';
import { audit } from '../auth.js';
import { parseBody } from '../lib/validate.js';
import { getSettingsView, saveSettings } from '../services/settings.js';

export function registerSettingsRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/settings', async (request) => getSettingsView(ctx, request.user!.id));

  app.put('/settings', async (request) => {
    const input = parseBody(settingsPatchSchema, request.body);
    const view = saveSettings(ctx, request.user!.id, input);
    audit(ctx.db, request.user!.id, 'settings.update', 'settings', request.user!.id, {
      keys: Object.keys(input),
    }, request.ip);
    return view;
  });
}
