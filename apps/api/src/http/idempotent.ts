import type { FastifyRequest } from 'fastify';
import { AppError } from '../platform/errors.js';
import {
  hashRequest,
  parseIdempotencyKey,
  runIdempotent,
  type IdempotentResult,
} from '../platform/idempotency.js';
import type { TxContext, UnitOfWork } from '../platform/unit-of-work.js';
import type { RouteResult } from './routes.js';

/**
 * Runs a state-changing route's work once per `Idempotency-Key` (docs/api-specification.md section 4).
 * The work, its audit row and the key commit together; a repeat returns the stored answer with
 * `Idempotent-Replay: true`. A refused attempt (a warning to confirm, a validation error) stores
 * nothing, so the same key works again once the caller has fixed it.
 */
export async function idempotently(
  uow: UnitOfWork,
  request: FastifyRequest,
  body: unknown,
  work: (context: TxContext) => Promise<IdempotentResult>,
): Promise<RouteResult> {
  const actor = request.actor;
  if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
  const key = parseIdempotencyKey(
    typeof request.headers['idempotency-key'] === 'string'
      ? request.headers['idempotency-key']
      : undefined,
  );
  const path = request.routeOptions.url ?? request.url;
  const { result, replayed } = await runIdempotent(
    uow,
    {
      userId: actor.userId,
      key,
      endpoint: `${request.method} ${path}`,
      requestHash: hashRequest(request.method, request.url.split('?')[0] ?? '', body),
    },
    work,
  );
  return {
    status: result.status,
    body: result.body,
    ...(replayed ? { headers: { 'idempotent-replay': 'true' } } : {}),
  };
}
