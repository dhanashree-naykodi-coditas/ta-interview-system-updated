import { stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../platform/errors.js';

const ONE_YEAR_SECONDS = 31_536_000;

export interface WebFilesOptions {
  /** The directory the web build wrote (it contains index.html and assets/). */
  readonly root: string;
}

/** True for /api and everything under it, in any letter case. Those paths belong to the API. */
export function isApiPath(url: string): boolean {
  const path = (url.split('?')[0] ?? '').toLowerCase();
  return path === '/api' || path.startsWith('/api/');
}

/**
 * Serves the built web app from the API's own origin (docs/architecture.md section 4, T-PLAT-16):
 * the content-security policy and the session cookie then apply to a real page, and there is no
 * CORS. What is served, and nothing else:
 *   - /assets/*  the hashed build files, cached for a year as immutable;
 *   - any other GET or HEAD path that is not a file (no extension), as index.html, never cached,
 *     so the app's own router decides what to show.
 * Source maps, dotfiles and anything outside the root are refused. A missing file is a problem+json
 * 404, not the index page, so a broken link to a script cannot look like a working app. /api paths
 * are left to the API: the pipeline's authentication hook still runs for them.
 *
 * These routes carry `config.web`, which the pipeline treats as public except under /api. They are
 * deliberately not in the route inventory: the inventory is the list of API routes, and a test
 * asserts that every one of those refuses an anonymous call.
 */
export async function registerWebFiles(
  app: FastifyInstance,
  options: WebFilesOptions,
): Promise<void> {
  const root = resolve(options.root);
  try {
    if (!(await stat(join(root, 'index.html'))).isFile()) throw new Error('not a file');
  } catch {
    throw new Error(`The web root ${root} has no index.html. Build the web app before starting.`);
  }

  // The plugin only supplies reply.sendFile (which refuses paths outside the root); the routes and
  // their rules are ours.
  await app.register(fastifyStatic, { root, serve: false, decorateReply: true });

  const notFound = () => new AppError('not_found', 'There is nothing at this address.');

  app.route({
    method: 'GET',
    url: '/assets/*',
    config: { web: true },
    handler: async (request, reply) => {
      const file = (request.params as { '*': string })['*'];
      const hidden = file.split('/').some((part) => part.startsWith('.'));
      if (file === '' || hidden || file.endsWith('.map')) throw notFound();
      reply.header('cache-control', `public, max-age=${ONE_YEAR_SECONDS}, immutable`);
      return reply.sendFile(`assets/${file}`, root, { cacheControl: false, dotfiles: 'deny' });
    },
  });

  app.route({
    method: 'GET',
    url: '/*',
    config: { web: true },
    handler: async (request, reply) => {
      const path = request.url.split('?')[0] ?? '/';
      const lastSegment = path.split('/').pop() ?? '';
      // Under /api this handler is reached only by a signed-in caller: an unknown API path.
      // A path with an extension is a file that is not there; /assets is a folder, not a page.
      if (isApiPath(path) || lastSegment.includes('.') || path === '/assets') throw notFound();
      reply.header('cache-control', 'no-cache');
      return reply.sendFile('index.html', root, { cacheControl: false });
    },
  });
}
