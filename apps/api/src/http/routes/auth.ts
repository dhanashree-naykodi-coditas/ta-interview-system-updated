import type { FastifyInstance } from 'fastify';
import {
  SESSION_COOKIE_NAME,
  changePasswordBodySchema,
  loginBodySchema,
  logoutBodySchema,
  type SessionView,
} from '@ta/contracts';
import type { AuthService, AuthSession } from '../../modules/auth/index.js';
import type { NotificationService } from '../../modules/not/index.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { AppError } from '../../platform/errors.js';
import { sessionOf, sessionTokenOf } from '../auth-hook.js';
import { defineRoute } from '../routes.js';

export interface AuthRouteDeps {
  readonly auth: AuthService;
  /** With both, sign-out also removes this browser's push subscription (ADR-0008). */
  readonly notifications?: NotificationService;
  readonly uow?: UnitOfWork;
}

const COOKIE_ATTRIBUTES = 'HttpOnly; Secure; SameSite=Strict; Path=/';

function viewOf(session: Omit<AuthSession, 'sessionId'>): SessionView {
  return {
    user: session.user,
    csrfToken: session.csrfToken,
    serverTime: new Date().toISOString(),
    idleExpiresAt: session.idleExpiresAt.toISOString(),
    absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
    mustChangePassword: session.mustChangePassword,
  };
}

function requireSession(request: Parameters<typeof sessionOf>[0]): AuthSession {
  const session = sessionOf(request);
  if (!session) throw new AppError('unauthenticated', 'Sign in to continue.');
  return session;
}

/**
 * Sign-in, sign-out, session, change-password and the user list (docs/modules/AUTH/design.md
 * section 4). Only `POST /auth/login` is public. Creating users, resetting passwords and
 * deactivating accounts are operator commands, not endpoints (FR-AUTH-02).
 */
export function registerAuthRoutes(app: FastifyInstance, deps: AuthRouteDeps): void {
  const { auth } = deps;

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/auth/login',
    public: true,
    ipRateLimit: { max: 10, timeWindowMs: 60_000 },
    body: loginBodySchema,
    handler: async (request, { body }) => {
      const result = await auth.signIn({
        username: body.username,
        password: body.password,
        ip: request.ip,
        userAgent: String(request.headers['user-agent'] ?? ''),
      });
      return {
        body: viewOf(result),
        headers: { 'set-cookie': `${SESSION_COOKIE_NAME}=${result.token}; ${COOKIE_ATTRIBUTES}` },
      };
    },
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/auth/logout',
    allowDuringPasswordChange: true,
    body: logoutBodySchema.optional(),
    handler: async (request, { body }) => {
      const token = sessionTokenOf(request);
      const actor = request.actor;
      // This browser stops receiving this person's alerts (ADR-0008). A failure here must not keep
      // someone signed in, so it is swallowed after the sign-out below has run.
      const unsubscribe =
        body?.pushEndpoint && actor && deps.notifications && deps.uow
          ? deps.uow
              .run((ctx) => deps.notifications!.unsubscribeEndpoint(ctx, actor, body.pushEndpoint!))
              .catch(() => undefined)
          : Promise.resolve();
      if (token) await auth.signOut(token);
      await unsubscribe;
      return {
        status: 204,
        headers: {
          'set-cookie': `${SESSION_COOKIE_NAME}=; Max-Age=0; ${COOKIE_ATTRIBUTES}`,
        },
      };
    },
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/auth/session',
    allowDuringPasswordChange: true,
    handler: async (request) => ({ body: viewOf(requireSession(request)) }),
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/auth/change-password',
    allowDuringPasswordChange: true,
    userRateLimit: { max: 5 },
    body: changePasswordBodySchema,
    handler: async (request, { actor, body }) => {
      const token = sessionTokenOf(request);
      if (!actor || !token) throw new AppError('unauthenticated', 'Sign in to continue.');
      await auth.changePassword({
        userId: actor.userId,
        keepSessionToken: token,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
      });
      return { status: 204 };
    },
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/users',
    handler: async () => ({ body: await auth.listActiveUsers() }),
  });
}
