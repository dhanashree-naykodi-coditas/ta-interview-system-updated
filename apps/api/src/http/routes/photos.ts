import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MAX_PHOTO_BYTES, type PhotoService } from '../../modules/chk/index.js';
import { AppError, parseWith } from '../../platform/errors.js';
import type { UnitOfWork } from '../../platform/unit-of-work.js';
import { defineRoute } from '../routes.js';

export interface PhotoRouteDeps {
  readonly photos: PhotoService;
  readonly uow: UnitOfWork;
}

const visitIdParamsSchema = z.strictObject({ id: z.uuid() });

/**
 * The check-in photo (docs/modules/CHK/design.md section 4). The upload is the raw JPEG bytes, read
 * only on this route with its own 1 MB limit; the download needs a session, is audited and is never
 * cached or sniffed, so the picture is not reachable from a link anyone could share.
 */
export function registerPhotoRoutes(app: FastifyInstance, deps: PhotoRouteDeps): void {
  const { photos, uow } = deps;
  app.addContentTypeParser(
    'image/jpeg',
    { parseAs: 'buffer', bodyLimit: MAX_PHOTO_BYTES },
    (_request, body, done) => done(null, body),
  );

  defineRoute(app, {
    method: 'PUT',
    url: '/api/v1/visits/:id/photo',
    bodyLimit: MAX_PHOTO_BYTES,
    userRateLimit: { max: 10 },
    handler: async (request) => {
      const id = parseWith(visitIdParamsSchema, request.params).id;
      const actor = request.actor;
      if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
      if (!Buffer.isBuffer(request.body)) {
        throw new AppError('unsupported_media_type', 'Send the photo as image/jpeg.');
      }
      const bytes = request.body;
      await uow.run((ctx) => photos.putPhoto(ctx, actor, id, bytes));
      return { status: 204 };
    },
  });

  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/visits/:id/photo',
    handler: async (request) => {
      const id = parseWith(visitIdParamsSchema, request.params).id;
      const actor = request.actor;
      if (!actor) throw new AppError('unauthenticated', 'Sign in to continue.');
      const bytes = await uow.run((ctx) => photos.getPhoto(ctx, actor, id));
      return {
        headers: {
          'content-type': 'image/jpeg',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'content-disposition': 'inline',
          'content-security-policy': 'sandbox',
        },
        body: bytes,
      };
    },
  });
}
