import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '../platform/logging.js';
import { buildApp, type Actor } from './app.js';
import { defineRoute } from './routes.js';
import { registerWebFiles } from './web-files.js';

// T-PLAT-16 / RV-PLAT-04: the API serves the built web app from the same origin, so the content
// security policy and the cookie rules apply to a real page. Only GET and HEAD, only files under
// the web root, and never a source map; every path that is not a file is the app's index page,
// except under /api, which keeps answering as the API.

const INDEX = '<!doctype html><title>TA Interviews</title><div id="root"></div>';
const SECRET = 'top secret, outside the web root';

let parent: string;
let root: string;

const USER: Actor = { userId: 'u1', username: 'ta.one', csrfToken: 'c', mustChangePassword: false };
const config = {
  nodeEnv: 'test' as const,
  port: 3000,
  databaseUrl: 'postgres://unused',
  appOrigin: 'http://localhost:3000',
  trustProxy: false as const,
  logLevel: 'fatal' as const,
  workerTickSeconds: 10,
  dbPoolMax: 10,
  webRoot: null,
};

async function setup(withWeb = true) {
  const app = await buildApp({
    config,
    logger: createLogger({ level: 'fatal' }),
    authenticate: (req) => Promise.resolve(req.headers['x-test-user'] ? USER : null),
  });
  defineRoute(app, {
    method: 'GET',
    url: '/api/v1/ping',
    handler: async () => ({ body: { pong: true } }),
  });
  if (withWeb) await registerWebFiles(app, { root });
  return app;
}

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), 'ta-web-'));
  root = join(parent, 'dist');
  await mkdir(join(root, 'assets'), { recursive: true });
  await writeFile(join(root, 'index.html'), INDEX);
  await writeFile(join(root, 'assets', 'index-abc123.js'), 'console.log("app")');
  await writeFile(join(root, 'assets', 'index-abc123.js.map'), '{"sources":["secret.ts"]}');
  await writeFile(join(root, 'assets', 'style-def456.css'), 'body{margin:0}');
  await writeFile(join(root, 'assets', '.hidden'), 'dotfile');
  await writeFile(join(parent, 'secret.txt'), SECRET);
});
afterAll(async () => {
  await rm(parent, { recursive: true, force: true });
});

describe('serving the web app', () => {
  it('serves the index page at / without a session, never cached, with the security headers', async () => {
    const app = await setup();
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.body).toBe(INDEX);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['set-cookie']).toBeUndefined();
    await app.close();
  });

  it('serves a hashed asset without a session, cached for a year as immutable', async () => {
    const app = await setup();
    const js = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toMatch(/javascript/);
    expect(js.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(js.body).toBe('console.log("app")');
    const css = await app.inject({ method: 'GET', url: '/assets/style-def456.css' });
    expect(css.statusCode).toBe(200);
    expect(css.headers['content-type']).toMatch(/css/);
    await app.close();
  });

  it('answers a client-side route, with or without a query, with the index page', async () => {
    const app = await setup();
    for (const url of ['/audit', '/sign-in', '/interviews/abc/check-in', '/audit?action=x']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toBe(INDEX);
      expect(res.headers['cache-control'], url).toBe('no-cache');
    }
    await app.close();
  });

  it('answers HEAD like GET without a body', async () => {
    const app = await setup();
    const res = await app.inject({ method: 'HEAD', url: '/audit' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('');
    await app.close();
  });

  it('does not make a missing file look like the app: 404 problem+json, not the index page', async () => {
    const app = await setup();
    for (const url of ['/assets/missing.js', '/favicon.ico', '/assets/', '/assets']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.headers['content-type'], url).toMatch(/application\/problem\+json/);
      expect(res.body, url).not.toContain('TA Interviews');
    }
    await app.close();
  });

  it('never serves a source map, a dotfile or a file outside the web root', async () => {
    const app = await setup();
    const attempts = [
      '/assets/index-abc123.js.map',
      '/assets/.hidden',
      '/../secret.txt',
      '/assets/../../secret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/assets/%2e%2e/%2e%2e/secret.txt',
      '/%2e%2e%2fsecret.txt',
      '/assets/..%5c..%5csecret.txt',
      '/assets/%00',
    ];
    for (const url of attempts) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.body, url).not.toContain(SECRET);
      expect(res.body, url).not.toContain('secret.ts');
      expect(res.body, url).not.toContain('dotfile');
      expect(res.statusCode, url).toBeGreaterThanOrEqual(400);
    }
    await app.close();
  });

  it('serves only GET and HEAD: a write to a page is refused, never answered with the index page', async () => {
    const app = await setup();
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH'] as const) {
      // Anonymous: 401, as for any other unknown route (the API discloses nothing).
      const anonymous = await app.inject({ method, url: '/audit', payload: {} });
      expect(anonymous.statusCode, method).toBe(401);
      // Signed in (with the CSRF token a write needs): 404.
      const signedIn = await app.inject({
        method,
        url: '/audit',
        payload: {},
        headers: { 'x-test-user': '1', 'x-csrf-token': 'c' },
      });
      expect(signedIn.statusCode, method).toBe(404);
      expect(signedIn.body, method).not.toContain('TA Interviews');
    }
    await app.close();
  });
});

describe('the API keeps answering as the API', () => {
  it('still answers 401 to an anonymous call to an unknown API path, and 404 once signed in', async () => {
    const app = await setup();
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/no-such-thing' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ code: 'unauthenticated' });
    const signedIn = await app.inject({
      method: 'GET',
      url: '/api/v1/no-such-thing',
      headers: { 'x-test-user': '1' },
    });
    expect(signedIn.statusCode).toBe(404);
    expect(signedIn.json()).toMatchObject({ code: 'not_found' });
    expect(signedIn.body).not.toContain('TA Interviews');
    await app.close();
  });

  it('still protects a real API route and never caches API answers', async () => {
    const app = await setup();
    expect((await app.inject({ method: 'GET', url: '/api/v1/ping' })).statusCode).toBe(401);
    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/ping',
      headers: { 'x-test-user': '1' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    await app.close();
  });

  it('treats /api itself and a differently cased /API as API paths, not pages', async () => {
    const app = await setup();
    for (const url of ['/api', '/api/', '/API/v1/x', '/Api']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(401);
      expect(res.body, url).not.toContain('TA Interviews');
    }
    await app.close();
  });
});

describe('without a web build', () => {
  it('serves no pages when no web root is configured: / is an unauthenticated 401 as before', async () => {
    const app = await setup(false);
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('refuses to start when the web root has no index.html, so a bad image fails at once', async () => {
    const app = await buildApp({
      config,
      logger: createLogger({ level: 'fatal' }),
      authenticate: () => Promise.resolve(null),
    });
    await expect(registerWebFiles(app, { root: join(parent, 'nowhere') })).rejects.toThrow(
      /index\.html/,
    );
    await app.close();
  });
});
