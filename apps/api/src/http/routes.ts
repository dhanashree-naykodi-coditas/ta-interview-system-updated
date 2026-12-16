import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodType } from 'zod';
import { parseWith } from '../platform/errors.js';
import { runWithRequestContext, type Actor } from '../platform/request-context.js';
import type { LimitSetting } from './app.js';

export interface RouteContext<B, Q> {
  readonly actor: Actor | null;
  readonly body: B;
  readonly query: Q;
}

export interface RouteResult {
  readonly status?: number;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

export interface RouteSpec<B = undefined, Q = undefined> {
  readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  readonly url: string;
  /** Skips authentication and CSRF. Only sign-in and the health endpoints are public. */
  readonly public?: boolean;
  /** Still works while the user must change a one-time password: sign-out, session and the change itself. */
  readonly allowDuringPasswordChange?: boolean;
  /** Build it with `z.strictObject` so unknown fields are rejected, not ignored. */
  readonly body?: ZodType<B>;
  readonly query?: ZodType<Q>;
  readonly bodyLimit?: number;
  /** Tighter limit per client address, for example sign-in at 10 a minute. */
  readonly ipRateLimit?: LimitSetting;
  /** Tighter limit per signed-in user, for example export at 2 a minute. */
  readonly userRateLimit?: { max: number; timeWindowMs?: number };
  handler(request: FastifyRequest, context: RouteContext<B, Q>): Promise<RouteResult>;
}

/**
 * The only way to add a route. It records the route in the inventory (so a test can prove every
 * non-public route refuses an anonymous call), validates the body and query, and runs the handler
 * with the request id and user available to logs.
 */
export function defineRoute<B = undefined, Q = undefined>(
  app: FastifyInstance,
  spec: RouteSpec<B, Q>,
): void {
  app.recordRoute({ method: spec.method, url: spec.url, public: spec.public === true });
  app.route({
    method: spec.method,
    url: spec.url,
    ...(spec.bodyLimit ? { bodyLimit: spec.bodyLimit } : {}),
    config: {
      public: spec.public === true,
      ...(spec.allowDuringPasswordChange ? { allowDuringPasswordChange: true } : {}),
      ...(spec.userRateLimit ? { userRateLimit: spec.userRateLimit } : {}),
      ...(spec.ipRateLimit
        ? { rateLimit: { max: spec.ipRateLimit.max, timeWindow: spec.ipRateLimit.timeWindowMs } }
        : {}),
    },
    handler: async (request, reply) => {
      const body = (spec.body ? parseWith(spec.body, request.body) : undefined) as B;
      const query = (spec.query ? parseWith(spec.query, request.query) : undefined) as Q;
      const result = await runWithRequestContext(
        { requestId: request.id, actor: request.actor, ip: request.ip },
        () => spec.handler(request, { actor: request.actor, body, query }),
      );
      for (const [name, value] of Object.entries(result.headers ?? {})) reply.header(name, value);
      reply.status(result.status ?? (result.body === undefined ? 204 : 200));
      return reply.send(result.body);
    },
  });
}
