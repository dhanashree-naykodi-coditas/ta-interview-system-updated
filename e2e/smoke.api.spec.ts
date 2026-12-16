import { expect, test } from '@playwright/test';

// The first end-to-end check: the built server starts, answers health, refuses anonymous access to
// protected routes and sends the hardening headers. Needs no browser.

test('liveness answers without signing in', async ({ request }) => {
  const res = await request.get('/healthz');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('a protected route refuses an anonymous call with a problem body', async ({ request }) => {
  const res = await request.get('/api/v1/anything');
  expect(res.status()).toBe(401);
  expect(res.headers()['content-type']).toContain('application/problem+json');
  const body = await res.json();
  expect(body.code).toBe('unauthenticated');
  expect(body.requestId).toBe(res.headers()['x-request-id']);
});

test('responses carry the strict content-security policy', async ({ request }) => {
  const res = await request.get('/healthz');
  const csp = res.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toContain('unsafe-eval');
});
