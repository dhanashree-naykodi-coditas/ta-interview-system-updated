import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  alertListQuerySchema,
  pushIdParamsSchema,
  pushSubscriptionBodySchema,
} from '@ta/contracts';
import type { NotificationService } from '../../modules/not/index.js';
import { AppError, parseWith } from '../../platform/errors.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { defineRoute } from '../routes.js';

export interface PushRouteDeps {
  readonly notifications: NotificationService;
  readonly uow: UnitOfWork;
}

function actorOf(request: FastifyRequest) {
  const actor = request.actor;
  if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
  return actor;
}

/** A readable name for the browser, from its user agent, so people can tell their browsers apart. */
export function browserLabel(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const system = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /Macintosh|Mac OS/.test(ua)
        ? 'macOS'
        : /Linux/.test(ua)
          ? 'Linux'
          : '';
  return system ? `${browser} on ${system}` : browser;
}

/** Subscriptions, the missed-alert list and the test notification (docs/modules/NOT/design.md section 7). */
export function registerPushRoutes(app: FastifyInstance, deps: PushRouteDeps): void {
  const { notifications, uow } = deps;

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/push/public-key',
    handler: async () => ({ body: { publicKey: notifications.publicKey } }),
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/push/subscriptions/mine',
    handler: async (request) => ({ body: await notifications.listMine(actorOf(request).userId) }),
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/push/subscriptions',
    body: pushSubscriptionBodySchema,
    handler: async (request, { body }) => {
      const actor = actorOf(request);
      const label = browserLabel(request.headers['user-agent']);
      const subscription = await uow.run((ctx) => notifications.subscribe(ctx, actor, body, label));
      return { status: 201, body: subscription };
    },
  });

  defineRoute(app, {
    method: 'DELETE',
    url: '/api/v1/push/subscriptions/:id',
    handler: async (request) => {
      const actor = actorOf(request);
      const { id } = parseWith(pushIdParamsSchema, request.params);
      await uow.run((ctx) => notifications.unsubscribe(ctx, actor, id));
      return { status: 204 };
    },
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/push/test',
    userRateLimit: { max: 6 },
    handler: async (request) => ({
      body: { results: await notifications.sendTest(uow, actorOf(request)) },
    }),
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/alerts',
    query: alertListQuerySchema,
    handler: async () => ({ body: await notifications.listOpenAlerts() }),
  });

  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/alerts/:id/acknowledge',
    handler: async (request) => {
      const actor = actorOf(request);
      const { id } = parseWith(pushIdParamsSchema, request.params);
      await uow.run((ctx) => notifications.acknowledge(ctx, actor, id));
      return { status: 204 };
    },
  });
}
