import type { FastifyInstance } from 'fastify';
import { extensionGrantSchema, interviewIdParamsSchema } from '@ta/contracts';
import type { ExtensionService } from '../../modules/ext/index.js';
import { AppError, parseWith } from '../../platform/errors.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { idempotently } from '../idempotent.js';
import { defineRoute } from '../routes.js';

export interface ExtensionRouteDeps {
  readonly extensions: ExtensionService;
  readonly uow: UnitOfWork;
}

/** `POST /interviews/:id/extensions` (docs/modules/EXT/design.md section 5): one 15-minute extension per call. */
export function registerExtensionRoutes(app: FastifyInstance, deps: ExtensionRouteDeps): void {
  defineRoute(app, {
    method: 'POST',
    url: '/api/v1/interviews/:id/extensions',
    body: extensionGrantSchema,
    handler: (request, { body }) => {
      const id = parseWith(interviewIdParamsSchema, request.params).id;
      const actor = request.actor;
      if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
      // `confirm` is the user's answer to a warning, so it is left out of what the key stands for:
      // sending it again after the warning must keep the same key.
      return idempotently(deps.uow, request, { id, reason: body.reason }, async (ctx) => ({
        status: 201,
        body: await deps.extensions.grantExtension(ctx, actor, id, body),
      }));
    },
  });
}
