import type { FastifyInstance } from 'fastify';
import { dashboardDayQuerySchema } from '@ta/contracts';
import type { DashboardService } from '../../modules/dash/index.js';
import { AppError } from '../../platform/errors.js';
import { defineRoute } from '../routes.js';

export interface DashboardRouteDeps {
  readonly dashboard: DashboardService;
}

/** `GET /dashboard/day` (docs/modules/DASH/design.md section 2): one call per refresh. */
export function registerDashboardRoutes(app: FastifyInstance, deps: DashboardRouteDeps): void {
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/dashboard/day',
    query: dashboardDayQuerySchema,
    handler: async (request, { query }) => {
      const actor = request.actor;
      if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
      return {
        // Rows hold contact details the brief requires, so nothing may keep a shared copy.
        headers: { 'cache-control': 'private, no-cache' },
        body: await deps.dashboard.day(actor.userId, query),
      };
    },
  });
}
