import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  interviewCancelSchema,
  interviewConflictsSchema,
  interviewCreateSchema,
  interviewDelaySchema,
  interviewIdParamsSchema,
  interviewListQuerySchema,
  interviewRescheduleSchema,
  interviewUpdateSchema,
  interviewerCreateSchema,
  interviewerListQuerySchema,
  interviewerUpdateSchema,
  INTERVIEW_OVERLAP_WARNING,
} from '@ta/contracts';
import type { InterviewService } from '../../modules/int/index.js';
import { AppError, parseWith } from '../../platform/errors.js';
import type { Actor } from '../../platform/request-context.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { idempotently } from '../idempotent.js';
import { defineRoute } from '../routes.js';

export interface InterviewRouteDeps {
  readonly interviews: InterviewService;
  readonly uow: UnitOfWork;
}

/** Interviewer and interview endpoints (docs/modules/INT/design.md section 7). */
export function registerInterviewRoutes(app: FastifyInstance, deps: InterviewRouteDeps): void {
  const { interviews, uow } = deps;
  const actorOf = (request: FastifyRequest): Actor => {
    if (!request.actor) throw new AppError('unauthenticated', 'Sign in to continue.');
    return request.actor;
  };
  const idOf = (request: FastifyRequest) => parseWith(interviewIdParamsSchema, request.params).id;

  // ----- interviewers ---------------------------------------------------------------------

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/interviewers',
    query: interviewerListQuerySchema,
    handler: async (_request, { query }) => ({
      body: { items: await interviews.listInterviewers({ activeOnly: query.active === 'true' }) },
    }),
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviewers',
    body: interviewerCreateSchema,
    handler: (request, { body }) =>
      idempotently(uow, request, body, async (ctx) => ({
        status: 201,
        body: await interviews.createInterviewer(ctx, actorOf(request), body),
      })),
  });

  defineRoute(app, {
    method: 'PATCH',
    url: '/api/v1/interviewers/:id',
    body: interviewerUpdateSchema,
    handler: async (request, { body }) => ({
      body: await uow.run((ctx) =>
        interviews.updateInterviewer(ctx, actorOf(request), idOf(request), body),
      ),
    }),
  });

  // ----- interviews -----------------------------------------------------------------------

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/interviews',
    query: interviewListQuerySchema,
    handler: async (_request, { query }) => ({
      body: {
        items: await interviews.list({
          ...(query.candidateId ? { candidateId: query.candidateId } : {}),
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
          limit: query.limit,
        }),
      },
    }),
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews',
    body: interviewCreateSchema,
    handler: (request, { body }) =>
      idempotently(uow, request, body, async (ctx) => {
        const { interview, existing } = await interviews.createInterview(
          ctx,
          actorOf(request),
          body,
        );
        // The exact same booking already exists: the caller gets it back (200), not a second one.
        return { status: existing ? 200 : 201, body: interview };
      }),
  });

  // Read-only despite POST: the booking form asks before it saves. No idempotency key.
  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews/conflicts',
    body: interviewConflictsSchema,
    handler: async (_request, { body }) => {
      const matches = await interviews.findConflicts(body);
      return {
        body: {
          warnings: matches.length > 0 ? [{ code: INTERVIEW_OVERLAP_WARNING, matches }] : [],
        },
      };
    },
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/interviews/:id',
    handler: async (request) => {
      const found = await interviews.get(idOf(request));
      if (!found) throw new AppError('not_found', 'There is no such interview.');
      return { body: found };
    },
  });

  defineRoute(app, {
    method: 'PATCH',
    url: '/api/v1/interviews/:id',
    body: interviewUpdateSchema,
    handler: async (request, { body }) => ({
      body: await uow.run((ctx) =>
        interviews.updateInterview(ctx, actorOf(request), idOf(request), body),
      ),
    }),
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews/:id/cancel',
    body: interviewCancelSchema,
    handler: (request, { body }) => {
      const id = idOf(request);
      return idempotently(uow, request, { id, ...body }, async (ctx) => ({
        status: 200,
        body: await interviews.cancelInterview(ctx, actorOf(request), id, body.reason),
      }));
    },
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews/:id/reschedule',
    body: interviewRescheduleSchema,
    handler: (request, { body }) => {
      const id = idOf(request);
      return idempotently(uow, request, { id, ...body }, async (ctx) => ({
        status: 200,
        body: await interviews.rescheduleInterview(ctx, actorOf(request), id, body),
      }));
    },
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews/:id/delay',
    body: interviewDelaySchema,
    handler: (request, { body }) => {
      const id = idOf(request);
      return idempotently(uow, request, { id, ...body }, async (ctx) => ({
        status: 200,
        body: await interviews.delayInterview(ctx, actorOf(request), id, body),
      }));
    },
  });
}
