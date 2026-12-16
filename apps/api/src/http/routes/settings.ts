import type { FastifyInstance } from 'fastify';
import type { SettingsService } from '../../modules/set/index.js';
import { defineRoute } from '../routes.js';

export interface SettingsRouteDeps {
  readonly settings: SettingsService;
}

/** `GET /settings/public`: the values the UI needs. Read-only, and it needs a session. */
export function registerSettingsRoutes(app: FastifyInstance, deps: SettingsRouteDeps): void {
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/settings/public',
    handler: async () => ({ body: await deps.settings.publicSettings() }),
  });
}
