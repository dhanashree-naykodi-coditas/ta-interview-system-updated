import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import { auditQuerySchema } from '@ta/contracts';
import { searchAudit } from '../../modules/aud/index.js';
import type { Db } from '../../platform/db.js';
import { defineRoute } from '../routes.js';

export interface AuditRouteDeps {
  readonly db: Db;
  readonly logger: Logger;
}

/** `GET /audit`: browse the trail. There is deliberately no write endpoint (FR-AUD-02). */
export function registerAuditRoutes(app: FastifyInstance, deps: AuditRouteDeps): void {
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/audit',
    query: auditQuerySchema,
    handler: async (_request, { query }) => {
      // Reading the trail is logged, not audited: only the names of the filters, never their values.
      deps.logger.info(
        {
          event: 'audit.read',
          filters: Object.keys(query).filter((key) => key !== 'limit' && key !== 'cursor'),
        },
        'audit read',
      );
      return { body: await searchAudit(deps.db, query) };
    },
  });
}
