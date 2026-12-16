import { describe, expect, it } from 'vitest';
import { createLogger } from './logging.js';
import { getRequestContext, runWithRequestContext } from './request-context.js';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: 'debug',
    destination: { write: (chunk: string) => void lines.push(JSON.parse(chunk)) },
  });
  return { lines, logger };
}

// TC-AUD-04, TC-PLAT-09 (T-AUD-01, T-PLAT-08, NFR-OBS): structured logs that never carry secrets or personal data.
describe('createLogger', () => {
  it('writes one JSON object per event with the service name and an ISO time', () => {
    const { lines, logger } = capture();
    logger.info({ event: 'worker.tick', durationMs: 4 }, 'tick');
    expect(lines[0]).toMatchObject({
      level: 'info',
      service: 'ta-interview',
      event: 'worker.tick',
      msg: 'tick',
    });
    expect(String(lines[0]?.time)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it.each([
    ['password', { password: 'hunter2' }],
    ['newPassword', { newPassword: 'hunter2' }],
    ['token', { token: 'hunter2' }],
    ['csrfToken', { csrfToken: 'hunter2' }],
    ['cookie header', { req: { headers: { cookie: 'sid=hunter2' } } }],
    ['authorization header', { req: { headers: { authorization: 'Bearer hunter2' } } }],
    ['push keys', { subscription: { keys: { p256dh: 'hunter2', auth: 'hunter2' } } }],
    ['email', { email: 'hunter2@example.test' }],
    ['phone', { phone: 'hunter2' }],
    ['photo bytes', { photo: 'hunter2' }],
    ['body', { body: { anything: 'hunter2' } }],
    ['vapid key', { vapidPrivateKey: 'hunter2' }],
    ['password hash', { passwordHash: 'hunter2' }],
    ['set-cookie header', { res: { headers: { 'set-cookie': '__Host-session=hunter2' } } }],
    ['csrf header', { req: { headers: { 'x-csrf-token': 'hunter2' } } }],
    ['push endpoint', { subscription: { endpoint: 'https://push.example.test/hunter2' } }],
    ['photo ciphertext', { photo: { ciphertext: 'hunter2' } }],
    ['candidate name', { candidate: { fullName: 'hunter2' } }],
    ['interview notes', { interview: { notes: 'hunter2' } }],
  ])('redacts %s', (_name, payload) => {
    const { lines, logger } = capture();
    logger.info(payload, 'event');
    expect(JSON.stringify(lines[0])).not.toContain('hunter2');
  });

  it('adds the request id and user id from the current request context', () => {
    const { lines, logger } = capture();
    runWithRequestContext(
      {
        requestId: 'req-42',
        actor: { userId: 'user-7', username: 'ta.one', csrfToken: 'x', mustChangePassword: false },
      },
      () => {
        logger.info('inside');
      },
    );
    logger.info('outside');
    expect(lines[0]).toMatchObject({ requestId: 'req-42', userId: 'user-7' });
    expect(lines[1]).not.toHaveProperty('requestId');
  });
});

describe('request context', () => {
  it('keeps concurrent requests apart', async () => {
    const seen: string[] = [];
    await Promise.all(
      ['a', 'b', 'c'].map((id, i) =>
        runWithRequestContext({ requestId: id, actor: null }, async () => {
          await new Promise((resolve) => setTimeout(resolve, 20 - i * 5));
          seen.push(`${id}:${getRequestContext()?.requestId}`);
        }),
      ),
    );
    expect(seen.sort()).toEqual(['a:a', 'b:b', 'c:c']);
  });

  it('is undefined outside a request', () => {
    expect(getRequestContext()).toBeUndefined();
  });
});
