import { randomUUID, timingSafeEqual } from 'node:crypto';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import Fastify, {
  LogController,
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { Logger } from 'pino';
import { statusForCode } from '@ta/contracts';
import type { PlatformConfig } from '../platform/config.js';
import { AppError, describeError, toProblem } from '../platform/errors.js';
import type { Actor } from '../platform/request-context.js';
import { RateWindow } from './rate-window.js';
import { isApiPath } from './web-files.js';

export type { Actor } from '../platform/request-context.js';

export interface RouteInfo {
  readonly method: string;
  readonly url: string;
  readonly public: boolean;
}

export interface LimitSetting {
  readonly max: number;
  readonly timeWindowMs: number;
}

declare module 'fastify' {
  interface FastifyInstance {
    routeInventory(): RouteInfo[];
    recordRoute(info: RouteInfo): void;
  }
  interface FastifyRequest {
    actor: Actor | null;
  }
  interface FastifyContextConfig {
    public?: boolean;
    /** A route of the web app's own files: public, except for a path under /api. */
    web?: boolean;
    allowDuringPasswordChange?: boolean;
    userRateLimit?: { max: number; timeWindowMs?: number };
  }
}

export interface BuildAppOptions {
  readonly config: PlatformConfig;
  readonly logger: Logger;
  /** Resolves the signed-in user from the request, or null. AUTH supplies the real one. */
  readonly authenticate: (request: FastifyRequest) => Promise<Actor | null>;
  /** Coarse limit per client address (default 600 a minute). */
  readonly ipRateLimit?: LimitSetting;
  /** Default limit per signed-in user (default 300 a minute). */
  readonly userRateLimit?: LimitSetting;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAX_BODY_BYTES = 64 * 1024;

// Plugins and hooks registered through `skip-override` apply to the whole app, not a child scope.
function appWide<T extends (...args: never[]) => unknown>(plugin: T): T {
  (plugin as unknown as Record<symbol, boolean>)[Symbol.for('skip-override')] = true;
  return plugin;
}

function csrfMatches(sent: unknown, expected: string): boolean {
  if (typeof sent !== 'string') return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Turns anything thrown into the AppError the client should see, or null for an unexpected failure. */
function asClientError(error: unknown): AppError | null {
  if (error instanceof AppError) return error;
  const e = error as Partial<FastifyError> | null;
  if (!e || typeof e !== 'object') return null;
  if (e.statusCode === 413 || e.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    return new AppError('payload_too_large', 'The request body is too large.');
  }
  if (e.statusCode === 415 || e.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
    return new AppError('unsupported_media_type', 'Send the body as application/json.');
  }
  if (e.statusCode === 400 && typeof e.code === 'string' && e.code.startsWith('FST_ERR_CTP')) {
    return new AppError('validation_failed', 'The request body is not valid JSON.', {
      fieldErrors: [
        { field: '(body)', code: 'malformed_json', message: 'The body is not valid JSON.' },
      ],
    });
  }
  return null;
}

/**
 * Builds the HTTP application with the request pipeline of docs/architecture.md section 4:
 * request id and headers, coarse address limit, authentication, CSRF, per-user limit, validation
 * (in `defineRoute`), the handler, and problem+json error mapping. It is async because the
 * plugins must be loaded before routes exist, or they would not apply to them. Routes are added
 * afterwards with `defineRoute`, which is the only way to register one.
 */
export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config, logger } = options;
  const ipLimit = options.ipRateLimit ?? { max: 600, timeWindowMs: 60_000 };
  const userLimit = options.userRateLimit ?? { max: 300, timeWindowMs: 60_000 };

  const app = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    // Fastify's own per-request lines are off: the access log below is the single record (SC-8).
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    trustProxy: config.trustProxy === false ? false : [...config.trustProxy],
    bodyLimit: MAX_BODY_BYTES,
  });

  // Fastify parses text/plain by default; this API accepts JSON only, so other types get 415.
  app.removeContentTypeParser('text/plain');

  const inventory: RouteInfo[] = [];
  app.decorate('recordRoute', (info: RouteInfo) => void inventory.push(info));
  app.decorate('routeInventory', () => [...inventory]);
  app.decorateRequest('actor', null);

  // 1. Headers (strict content-security policy, HSTS and friends: SC-2).
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'img-src': ["'self'", 'blob:'],
        'connect-src': ["'self'"],
        'worker-src': ["'self'"],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"],
      },
    },
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
  });

  // 2. Coarse limit per client address (a per-route override is how sign-in gets its tighter limit).
  await app.register(fastifyRateLimit, {
    global: true,
    max: ipLimit.max,
    timeWindow: ipLimit.timeWindowMs,
    hook: 'onRequest',
    keyGenerator: (request) => request.ip,
    errorResponseBuilder: () =>
      Object.assign(new AppError('rate_limited', 'Too many requests. Try again shortly.'), {
        statusCode: statusForCode('rate_limited'),
      }),
  });

  const siteOrigin = new URL(config.appOrigin).origin;
  const userWindows = new RateWindow();
  const routeWindows = new RateWindow();

  await app.register(
    appWide(async (instance: FastifyInstance) => {
      // 3. Authentication, then 4. CSRF for writes, then 5. per-user limits.
      instance.addHook('onRequest', async (request, reply) => {
        const routeConfig = request.routeOptions?.config ?? {};
        request.actor = null;
        if (routeConfig.public === true) return;
        // The web app's own files need no session; a path under /api never counts as one of them.
        if (routeConfig.web === true && !isApiPath(request.url)) return;

        const actor = await options.authenticate(request);
        if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
        request.actor = actor;

        if (!SAFE_METHODS.has(request.method)) {
          // A browser always sends Origin on a write; one that names another site is refused. A
          // client that sends none (a script, a test) still needs the matching CSRF token.
          const origin = request.headers.origin;
          const wrongOrigin = origin !== undefined && origin !== siteOrigin;
          if (wrongOrigin || !csrfMatches(request.headers['x-csrf-token'], actor.csrfToken)) {
            throw new AppError(
              'csrf_failed',
              'The request could not be verified. Reload the page and try again.',
            );
          }
        }

        // A one-time password must be changed before anything else works (FR-AUTH-06).
        if (actor.mustChangePassword && routeConfig.allowDuringPasswordChange !== true) {
          throw new AppError('password_change_required', 'Change your password to continue.');
        }

        const checks = [
          userWindows.hit(`u:${actor.userId}`, userLimit.max, userLimit.timeWindowMs),
        ];
        const perRoute = routeConfig.userRateLimit;
        if (perRoute) {
          checks.push(
            routeWindows.hit(
              `r:${actor.userId}:${request.routeOptions.method}:${request.routeOptions.url}`,
              perRoute.max,
              perRoute.timeWindowMs ?? 60_000,
            ),
          );
        }
        const blocked = checks.find((check) => !check.allowed);
        if (blocked && !blocked.allowed) {
          reply.header('retry-after', String(blocked.retryAfterSeconds));
          throw new AppError('rate_limited', 'Too many requests. Try again shortly.');
        }
      });

      instance.addHook('onSend', async (request, reply, payload) => {
        reply.header('x-request-id', request.id);
        reply.header('permissions-policy', 'camera=(self), microphone=(), geolocation=()');
        if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
        return payload;
      });

      // Access log: the route pattern, never the URL, so ids and query values stay out (SC-8).
      instance.addHook('onResponse', async (request, reply) => {
        logger.info(
          {
            event: 'http.request',
            requestId: request.id,
            method: request.method,
            route: request.routeOptions?.url ?? 'unmatched',
            status: reply.statusCode,
            durationMs: Math.round(reply.elapsedTime),
            userId: request.actor?.userId,
          },
          'request',
        );
      });
    }),
  );

  const send = (reply: FastifyReply, request: FastifyRequest, error: AppError): FastifyReply =>
    reply
      .status(error.status)
      .type('application/problem+json; charset=utf-8')
      .send(toProblem(error, request.id, config.appOrigin));

  app.setErrorHandler((error, request, reply) => {
    const known = asClientError(error);
    if (known) return send(reply, request, known);
    logger.error(
      { event: 'http.unhandled_error', requestId: request.id, err: describeError(error) },
      'unhandled error',
    );
    return reply
      .status(500)
      .type('application/problem+json; charset=utf-8')
      .send(toProblem(error, request.id, config.appOrigin));
  });

  app.setNotFoundHandler((request, reply) =>
    send(reply, request, new AppError('not_found', 'There is nothing at this address.')),
  );

  return app;
}
