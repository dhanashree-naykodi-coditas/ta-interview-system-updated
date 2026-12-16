import type { FastifyInstance } from 'fastify';
import type { Container } from '../composition.js';
import { buildApp } from './app.js';
import { createAuthenticate } from './auth-hook.js';
import { registerHealthRoutes } from './health.js';
import { registerAuditRoutes } from './routes/audit.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCandidateRoutes } from './routes/candidates.js';
import { registerInterviewRoutes } from './routes/interviews.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerCheckInRoutes } from './routes/check-in.js';
import { registerExtensionRoutes } from './routes/extensions.js';
import { registerPhotoRoutes } from './routes/photos.js';
import { registerPushRoutes } from './routes/push.js';
import { registerVisitRoutes } from './routes/visits.js';
import { registerWebFiles } from './web-files.js';

/**
 * The API as the server runs it: the request pipeline with AUTH as its authenticator, and every
 * module's routes. Each later module adds its `register...Routes` call here. Kept apart from
 * server.ts so a test can assemble the same thing and inspect its routes.
 */
export async function createServerApp(container: Container): Promise<FastifyInstance> {
  const {
    config,
    logger,
    db,
    auth,
    settings,
    candidates,
    interviews,
    visits,
    extensions,
    checkIns,
    photos,
    notifications,
    dashboard,
    uow,
  } = container;
  const app = await buildApp({ config, logger, authenticate: createAuthenticate(auth) });
  registerHealthRoutes(app, { db, logger });
  registerAuthRoutes(app, { auth, notifications, uow });
  registerSettingsRoutes(app, { settings });
  registerAuditRoutes(app, { db, logger });
  registerCandidateRoutes(app, { candidates, uow });
  registerInterviewRoutes(app, { interviews, uow });
  registerCheckInRoutes(app, { checkIns, settings, uow });
  registerPhotoRoutes(app, { photos, uow });
  registerExtensionRoutes(app, { extensions, uow });
  registerPushRoutes(app, { notifications, uow });
  registerDashboardRoutes(app, { dashboard });
  registerVisitRoutes(app, { visits, candidates, settings, uow });
  if (config.webRoot) await registerWebFiles(app, { root: config.webRoot });
  return app;
}
