import { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  candidateIdParamsSchema,
  interviewIdParamsSchema,
  visitCorrectionSchema,
  visitExportQuerySchema,
  visitHistoryQuerySchema,
} from '@ta/contracts';
import type { CandidateService } from '../../modules/cand/index.js';
import type { SettingsService } from '../../modules/set/index.js';
import type { VisitService } from '../../modules/vis/index.js';
import { AppError, parseWith } from '../../platform/errors.js';
import type { Actor } from '../../platform/request-context.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { idempotently } from '../idempotent.js';
import { defineRoute } from '../routes.js';

export interface VisitRouteDeps {
  readonly visits: VisitService;
  readonly candidates: CandidateService;
  readonly settings: SettingsService;
  readonly uow: UnitOfWork;
}

const visitIdParamsSchema = z.strictObject({ id: z.uuid() });
/** Check-out takes no input: the time is the server's (FR-OUT-02), so any field is refused. */
const emptyBodySchema = z.strictObject({}).optional();

/**
 * Check-out, corrections, history and export (docs/modules/VIS/design.md section 4). There is no
 * update or delete route for a visit: the only writes are check-out and corrections (FR-HIST-03).
 */
export function registerVisitRoutes(app: FastifyInstance, deps: VisitRouteDeps): void {
  const { visits, candidates, settings, uow } = deps;
  const actorOf = (request: FastifyRequest): Actor => {
    if (!request.actor) throw new AppError('unauthenticated', 'Sign in to continue.');
    return request.actor;
  };

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews/:id/check-out',
    body: emptyBodySchema,
    handler: async (request) => {
      const id = parseWith(interviewIdParamsSchema, request.params).id;
      return { body: await uow.run((ctx) => visits.checkOut(ctx, actorOf(request), id)) };
    },
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/visits/:id/corrections',
    body: visitCorrectionSchema,
    handler: (request, { body }) => {
      const id = parseWith(visitIdParamsSchema, request.params).id;
      return idempotently(uow, request, { id, ...body }, async (ctx) => ({
        status: 200,
        body: await visits.correct(ctx, actorOf(request), id, body),
      }));
    },
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/visits',
    query: visitHistoryQuerySchema,
    handler: async (_request, { query }) => ({
      body: await visits.history(query, await settings.get('office_time_zone')),
    }),
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/candidates/:id/visits',
    query: visitHistoryQuerySchema,
    handler: async (request, { query }) => {
      const id = parseWith(candidateIdParamsSchema, request.params).id;
      if (!(await candidates.get(id)))
        throw new AppError('not_found', 'There is no such candidate.');
      return {
        body: await visits.history(
          { ...query, candidateId: id },
          await settings.get('office_time_zone'),
        ),
      };
    },
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/visits/export.csv',
    query: visitExportQuerySchema,
    userRateLimit: { max: 2 },
    handler: async (request, { query }) => {
      const actor = actorOf(request);
      const zone = await settings.get('office_time_zone');
      visits.assertExportRange(query);
      const counter = { rows: 0 };
      const lines = (async function* () {
        yield* visits.exportCsv(query, zone, counter);
        // Written once the whole file has been produced: the filters and the row count.
        await uow.run((ctx) =>
          visits.auditExport(
            ctx,
            actor,
            { from: query.from, to: query.to, interviewerId: query.interviewerId },
            counter.rows,
          ),
        );
      })();
      return {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="visits-${query.from}-to-${query.to}.csv"`,
          'cache-control': 'no-store',
        },
        body: Readable.from(lines),
      };
    },
  });
}
