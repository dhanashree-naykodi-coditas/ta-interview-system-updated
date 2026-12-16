import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  candidateCreateSchema,
  candidateIdParamsSchema,
  candidateMergeSchema,
  candidateSearchQuerySchema,
  candidateUpdateSchema,
} from '@ta/contracts';
import type { CandidateService } from '../../modules/cand/index.js';
import { AppError, parseWith } from '../../platform/errors.js';
import type { Actor } from '../../platform/request-context.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { idempotently } from '../idempotent.js';
import { defineRoute } from '../routes.js';

export interface CandidateRouteDeps {
  readonly candidates: CandidateService;
  readonly uow: UnitOfWork;
}

/** Candidate endpoints (docs/modules/CAND/design.md section 7). */
export function registerCandidateRoutes(app: FastifyInstance, deps: CandidateRouteDeps): void {
  const { candidates, uow } = deps;
  const actorOf = (request: FastifyRequest): Actor => {
    if (!request.actor) throw new AppError('unauthenticated', 'Sign in to continue.');
    return request.actor;
  };

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/candidates',
    query: candidateSearchQuerySchema,
    handler: async (_request, { query }) => ({ body: await candidates.search(query.q) }),
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/candidates',
    body: candidateCreateSchema,
    handler: (request, { body }) =>
      idempotently(uow, request, body, async (ctx) => ({
        status: 201,
        body: await candidates.create(ctx, actorOf(request), body),
      })),
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/candidates/:id',
    handler: async (request) => {
      const { id } = parseWith(candidateIdParamsSchema, request.params);
      const found = await candidates.get(id);
      if (!found) throw new AppError('not_found', 'There is no such candidate.');
      return { body: found };
    },
  });

  defineRoute(app, {
    method: 'PATCH',
    url: '/api/v1/candidates/:id',
    body: candidateUpdateSchema,
    handler: async (request, { body }) => {
      const { id } = parseWith(candidateIdParamsSchema, request.params);
      const updated = await uow.run((ctx) => candidates.update(ctx, actorOf(request), id, body));
      return { body: updated };
    },
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/candidates/:id/merge',
    body: candidateMergeSchema,
    handler: (request, { body }) => {
      const { id } = parseWith(candidateIdParamsSchema, request.params);
      return idempotently(uow, request, { id, ...body }, async (ctx) => ({
        status: 200,
        body: await candidates.merge(ctx, actorOf(request), id, body.intoId, body.reason),
      }));
    },
  });
}
