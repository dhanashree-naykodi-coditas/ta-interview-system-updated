import type { FastifyInstance } from 'fastify';
import {
  checkInExpectedQuerySchema,
  checkInSchema,
  checkInSearchQuerySchema,
  interviewIdParamsSchema,
} from '@ta/contracts';
import type { CheckInService } from '../../modules/chk/index.js';
import type { SettingsService } from '../../modules/set/index.js';
import { AppError, parseWith } from '../../platform/errors.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { idempotently } from '../idempotent.js';
import { defineRoute } from '../routes.js';

export interface CheckInRouteDeps {
  readonly checkIns: CheckInService;
  readonly settings: SettingsService;
  readonly uow: UnitOfWork;
}

const todayIn = (now: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

/** Search, the Expected list and check-in (docs/modules/CHK/design.md section 4). */
export function registerCheckInRoutes(app: FastifyInstance, deps: CheckInRouteDeps): void {
  const { checkIns, settings, uow } = deps;

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/check-in/search',
    query: checkInSearchQuerySchema,
    handler: async (_request, { query }) => {
      const timeZone = await settings.get('office_time_zone');
      const now = await uow.run((ctx) => Promise.resolve(ctx.now));
      return {
        body: await checkIns.search(query.q, query.date ?? todayIn(now, timeZone), timeZone, now),
      };
    },
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/check-in/expected',
    query: checkInExpectedQuerySchema,
    handler: async (_request, { query }) => {
      const timeZone = await settings.get('office_time_zone');
      const now = await uow.run((ctx) => Promise.resolve(ctx.now));
      return { body: await checkIns.expected(query.date ?? todayIn(now, timeZone), timeZone) };
    },
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews/:id/check-in',
    body: checkInSchema,
    handler: (request, { body }) => {
      const id = parseWith(interviewIdParamsSchema, request.params).id;
      const actor = request.actor;
      if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
      // `confirm` answers a warning, so it is not part of what the key stands for (see extensions).
      return idempotently(
        uow,
        request,
        { id, noticeShown: body.noticeShown === true },
        async (ctx) => {
          const result = await checkIns.checkIn(ctx, actor, id, body);
          return { status: result.alreadyCheckedIn ? 200 : 201, body: result };
        },
      );
    },
  });
}
