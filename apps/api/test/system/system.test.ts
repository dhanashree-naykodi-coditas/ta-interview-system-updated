import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type Container } from '../../src/composition.js';
import { createServerApp } from '../../src/http/server-app.js';
import { generatePhotoKey } from '../../src/modules/chk/index.js';
import { createTestDb, type TestDb } from '../support/db.js';
import { FakeClock } from '../support/fake-clock.js';
import { FakePushService } from '../support/fake-push-service.js';
import { makeJpeg } from '../support/jpeg.js';

// Phase 9, scenarios X-01, X-02, X-04, X-06, X-08 (docs/testing-strategy.md section 6): the whole
// server as a browser would use it: real sign-in, session cookie, CSRF token, idempotency keys,
// the worker's tick and a fake push service. Synthetic data only.

const ORIGIN = 'https://ta.example.test';
const DAY = '2026-12-16'; // the office-zone day of the fake clock
const PASSWORD = 'Correct-horse-battery-9';
const OPERATOR = { type: 'operator' as const, id: 'ops', label: 'System Test' };

let testDb: TestDb;
let container: Container;
let app: Awaited<ReturnType<typeof createServerApp>>;
let clock: FakeClock;
const push = new FakePushService();
let pushBase = '';
let client = 0;

beforeAll(async () => {
  testDb = await createTestDb();
  pushBase = await push.start();
  const vapid = generateVAPIDKeys();
  clock = new FakeClock('2026-12-16T09:00:00.000Z'); // 14:30 in the office zone, so the day stays 2026-12-16
  container = createContainer(
    {
      NODE_ENV: 'test',
      DATABASE_URL: testDb.appUrl,
      DATABASE_URL_RETENTION: testDb.retentionUrl,
      APP_ORIGIN: ORIGIN,
      LOG_LEVEL: 'fatal',
      PHOTO_KEYS: generatePhotoKey('k1'),
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
      VAPID_SUBJECT: 'mailto:ops@example.test',
      PUSH_ALLOW_LOOPBACK: 'true',
    },
    { clock },
  );
  app = await createServerApp(container);
});
afterAll(async () => {
  await app.close();
  await container.shutdown();
  await push.stop();
  await testDb.destroy();
});

interface Session {
  readonly username: string;
  readonly cookie: string;
  readonly csrf: string;
  readonly userId: string;
}

const cookieOf = (res: { headers: Record<string, unknown> }) => {
  const header = res.headers['set-cookie'];
  return String(Array.isArray(header) ? header[0] : header).split(';')[0] ?? '';
};
const remote = () => `10.7.${Math.floor(++client / 250)}.${(client % 250) + 1}`;

/** Operator creates the account; the person signs in with the one-time password and chooses their own. */
async function newUser(name: string): Promise<Session> {
  const username = `${name}${++client}`;
  const created = await container.auth.createUser({ username, displayName: name }, OPERATOR);
  const first = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password: created.oneTimePassword },
    remoteAddress: remote(),
  });
  expect(first.statusCode).toBe(200);
  expect(first.json().mustChangePassword).toBe(true);
  const changed = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/change-password',
    payload: { currentPassword: created.oneTimePassword, newPassword: PASSWORD },
    headers: { cookie: cookieOf(first), 'x-csrf-token': first.json().csrfToken, origin: ORIGIN },
    remoteAddress: remote(),
  });
  expect(changed.statusCode).toBeLessThan(300);
  return signIn(username, created.id);
}
async function signIn(username: string, userId: string): Promise<Session> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password: PASSWORD },
    remoteAddress: remote(),
  });
  expect(res.statusCode).toBe(200);
  return { username, userId, cookie: cookieOf(res), csrf: res.json().csrfToken };
}

const asUser = (s: Session) => ({
  cookie: s.cookie,
  'x-csrf-token': s.csrf,
  origin: ORIGIN,
});
const call = (
  s: Session,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  key?: string,
) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      ...asUser(s),
      ...(method === 'GET' ? {} : { 'idempotency-key': key ?? randomUUID() }),
    },
    ...(payload === undefined ? {} : { payload: payload as object }),
    remoteAddress: remote(),
  });

let n = 0;
/** A candidate, an interviewer and an interview that starts now (fake clock) and lasts `minutes`. */
async function booked(s: Session, minutes = 30, interviewerId?: string) {
  const candidate = (
    await call(s, 'POST', '/candidates', {
      fullName: `System Candidate ${++n}`,
      email: `system${n}@example.test`,
      phone: `+9198770${String(n).padStart(5, '0')}`,
      confirm: ['possible_duplicate_candidate'],
    })
  ).json();
  const interviewer =
    interviewerId ??
    (await call(s, 'POST', '/interviewers', { name: `System Interviewer ${n}` })).json().id;
  const res = await call(s, 'POST', '/interviews', {
    candidateId: candidate.id,
    interviewerId: interviewer,
    start: new Date(clock.nowMs()).toISOString(),
    durationMinutes: minutes,
    assignedTaId: s.userId,
  });
  expect(res.statusCode, res.body).toBe(201);
  return { candidate, interviewerId: interviewer, interview: res.json().interview ?? res.json() };
}

const subscriptionBody = (path: string) => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint: `${pushBase}/${path}`,
    keys: {
      p256dh: ecdh.getPublicKey().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  };
};

describe('X-01: a day in the life, over HTTP', () => {
  it('books, checks in with a photo, extends twice, refuses a third, alerts, checks out and shows history', async () => {
    const ta = await newUser('Dayta');
    const sub = await call(ta, 'POST', '/push/subscriptions', subscriptionBody('day-1'));
    expect(sub.statusCode).toBe(201);

    const { interview } = await booked(ta, 20);

    // Expected on the dashboard before arrival.
    const before = (await call(ta, 'GET', `/dashboard/day?date=${DAY}`)).json();
    expect(before.rows.some((r: { interviewId: string }) => r.interviewId === interview.id)).toBe(
      true,
    );

    // Check in, then add the optional photo; the check-in does not depend on it.
    const checkedIn = await call(ta, 'POST', `/interviews/${interview.id}/check-in`, {
      noticeShown: true,
    });
    expect(checkedIn.statusCode).toBe(201);
    const visitId = checkedIn.json().visit.id as string;
    const photo = await app.inject({
      method: 'PUT',
      url: `/api/v1/visits/${visitId}/photo`,
      headers: { ...asUser(ta), 'content-type': 'image/jpeg', 'idempotency-key': randomUUID() },
      payload: makeJpeg(),
      remoteAddress: remote(),
    });
    expect(photo.statusCode).toBeLessThan(300);

    // Two extensions are granted, the third is refused; the end moves 15 minutes each time.
    const e1 = await call(ta, 'POST', `/interviews/${interview.id}/extensions`, {});
    const e2 = await call(ta, 'POST', `/interviews/${interview.id}/extensions`, {});
    const e3 = await call(ta, 'POST', `/interviews/${interview.id}/extensions`, {});
    expect([e1.statusCode, e2.statusCode]).toEqual([201, 201]);
    expect(e3.statusCode).toBe(409);
    expect(e3.json().code).toBe('extension_limit_reached');
    expect(e2.json()).toMatchObject({ extensionsUsed: 2, extensionsRemaining: 0 });

    // The candidate stays past the effective end (20 + 2 x 15 minutes): the worker alerts the
    // assigned TA's browser, with no browser tab involved.
    clock.advance(51 * 60_000); // under the 60-minute idle limit, so the session is still valid
    await container.notifications.tick(container.uow);
    const alertsRes = await call(ta, 'GET', '/alerts?open=true');
    expect(alertsRes.statusCode, alertsRes.body).toBe(200);
    const alerts = alertsRes.json();
    expect(alerts.items ?? alerts).toHaveLength(1);
    expect(push.requests.filter((r) => r.path === '/day-1')).toHaveLength(1);
    const alertId = (alerts.items ?? alerts)[0].id as string;
    expect((await call(ta, 'POST', `/alerts/${alertId}/acknowledge`)).statusCode).toBe(204);
    expect(((await call(ta, 'GET', '/alerts?open=true')).json().items ?? []).length).toBe(0);

    // Check out; history shows the visit with its overrun, and the CSV has a header and one row.
    const out = await call(ta, 'POST', `/interviews/${interview.id}/check-out`, {});
    expect(out.statusCode).toBeLessThan(300);
    const history = (await call(ta, 'GET', '/visits')).json();
    const item = history.items.find((i: { interviewId: string }) => i.interviewId === interview.id);
    expect(item).toMatchObject({ extensionsUsed: 2 });
    expect(item.checkedOutAt).not.toBeNull();
    const csv = await call(ta, 'GET', `/visits/export.csv?from=${DAY}&to=${DAY}`);
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.body).not.toMatch(/example\.test/); // no email or phone in the export (C-05)
  });

  it('works without a photo and without push set up', async () => {
    const ta = await newUser('Nophoto');
    const { interview } = await booked(ta, 30);
    const res = await call(ta, 'POST', `/interviews/${interview.id}/check-in`, {});
    expect(res.statusCode).toBe(201);
    expect(
      (await call(ta, 'POST', `/interviews/${interview.id}/check-out`, {})).statusCode,
    ).toBeLessThan(300);
  });
});

describe('X-02: two TAs at once', () => {
  it('three simultaneous extensions: exactly two succeed', async () => {
    const a = await newUser('Racea');
    const b = await newUser('Raceb');
    const { interview } = await booked(a, 60);
    await call(a, 'POST', `/interviews/${interview.id}/check-in`, {});
    const results = await Promise.all([
      call(a, 'POST', `/interviews/${interview.id}/extensions`, {}),
      call(b, 'POST', `/interviews/${interview.id}/extensions`, {}),
      call(a, 'POST', `/interviews/${interview.id}/extensions`, {}),
    ]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(2);
    expect(codes.filter((c) => c === 409)).toHaveLength(1); // a clean refusal, not a database error
    expect(results.find((r) => r.statusCode === 409)?.json().code).toBe('extension_limit_reached');
    const used = (await call(a, 'GET', `/dashboard/day?date=${DAY}`))
      .json()
      .rows.find((r: { interviewId: string }) => r.interviewId === interview.id);
    expect(used.extensionsUsed).toBe(2);
  });

  it('a double check-in leaves one visit, and an extension after check-out is refused', async () => {
    const a = await newUser('Dblcheck');
    const b = await newUser('Dblcheckb');
    const { interview } = await booked(a, 30);
    const both = await Promise.all([
      call(a, 'POST', `/interviews/${interview.id}/check-in`, {}),
      call(b, 'POST', `/interviews/${interview.id}/check-in`, {}),
    ]);
    expect(both.map((r) => r.statusCode).every((c) => c < 500)).toBe(true);
    const visits = (await call(a, 'GET', `/visits`))
      .json()
      .items.filter((i: { interviewId: string }) => i.interviewId === interview.id);
    expect(visits).toHaveLength(1);
    await call(a, 'POST', `/interviews/${interview.id}/check-out`, {});
    expect(
      (await call(b, 'POST', `/interviews/${interview.id}/extensions`, {})).statusCode,
    ).toBeGreaterThanOrEqual(400);
  });

  it('the same Idempotency-Key twice creates one extension', async () => {
    const a = await newUser('Idem');
    const { interview } = await booked(a, 60);
    await call(a, 'POST', `/interviews/${interview.id}/check-in`, {});
    const key = randomUUID();
    const first = await call(a, 'POST', `/interviews/${interview.id}/extensions`, {}, key);
    const second = await call(a, 'POST', `/interviews/${interview.id}/extensions`, {}, key);
    expect(first.statusCode).toBe(201);
    expect(second.json()).toEqual(first.json());
    const row = (await call(a, 'GET', `/dashboard/day?date=${DAY}`))
      .json()
      .rows.find((r: { interviewId: string }) => r.interviewId === interview.id);
    expect(row.extensionsUsed).toBe(1);
  });
});

describe('X-04 and X-06: alert guarantees', () => {
  // Each test looks at the alert of its own interview (by id), so tests do not disturb each other
  // even though they share one database and one fake clock.
  const alertsFor = async (s: Session, interviewId: string) => {
    const res = await call(s, 'GET', '/alerts');
    expect(res.statusCode, res.body).toBe(200);
    return (
      res.json() as {
        interviewId: string;
        visitId: string;
        recipientMode: string;
        deliveries: { sent: number };
      }[]
    ).filter((a) => a.interviewId === interviewId);
  };

  it('a second tick or a second worker adds no second alert and no second push for the same end', async () => {
    const ta = await newUser('Twice');
    await call(ta, 'POST', '/push/subscriptions', subscriptionBody('twice-1'));
    const { interview } = await booked(ta, 20);
    await call(ta, 'POST', `/interviews/${interview.id}/check-in`, {});
    clock.advance(25 * 60_000);
    await Promise.all([
      container.notifications.tick(container.uow),
      container.notifications.tick(container.uow),
    ]);
    await container.notifications.tick(container.uow);
    const alerts = await alertsFor(ta, interview.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.recipientMode).toBe('assigned');
    expect(alerts[0]?.deliveries.sent).toBe(1);
  });

  it('a TA with no subscription falls back to everyone who has one', async () => {
    const quiet = await newUser('Quiet');
    const loud = await newUser('Loud');
    await call(loud, 'POST', '/push/subscriptions', subscriptionBody('loud-1'));
    const { interview } = await booked(quiet, 20);
    await call(quiet, 'POST', `/interviews/${interview.id}/check-in`, {});
    clock.advance(25 * 60_000);
    await container.notifications.tick(container.uow);
    const alerts = await alertsFor(quiet, interview.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.recipientMode).toBe('fallback');
    expect(alerts[0]?.deliveries.sent).toBeGreaterThanOrEqual(1);
  });

  it('a late arrival (after the end) is on the dashboard but raises no alert', async () => {
    const ta = await newUser('Latecomer');
    await call(ta, 'POST', '/push/subscriptions', subscriptionBody('late-1'));
    const { interview } = await booked(ta, 20);
    clock.advance(30 * 60_000);
    expect((await call(ta, 'POST', `/interviews/${interview.id}/check-in`, {})).statusCode).toBe(
      201,
    );
    await container.notifications.tick(container.uow);
    expect(await alertsFor(ta, interview.id)).toHaveLength(0);
    const day = (await call(ta, 'GET', `/dashboard/day?date=${DAY}`)).json();
    const row = day.rows.find((r: { interviewId: string }) => r.interviewId === interview.id);
    expect(row).toMatchObject({ status: 'IN', flags: { overrun: true } });
  });

  it('a voided check-in removes its photo and raises no alert; the redone check-in does', async () => {
    const ta = await newUser('Voided');
    await call(ta, 'POST', '/push/subscriptions', subscriptionBody('void-1'));
    const { interview } = await booked(ta, 20);
    const first = (
      await call(ta, 'POST', `/interviews/${interview.id}/check-in`, { noticeShown: true })
    ).json().visit.id;
    await app.inject({
      method: 'PUT',
      url: `/api/v1/visits/${first}/photo`,
      headers: { ...asUser(ta), 'content-type': 'image/jpeg', 'idempotency-key': randomUUID() },
      payload: makeJpeg(),
      remoteAddress: remote(),
    });
    const voided = await call(ta, 'POST', `/visits/${first}/corrections`, {
      kind: 'void',
      reason: 'Wrong candidate checked in',
    });
    expect(voided.statusCode, voided.body).toBeLessThan(300);
    expect((await call(ta, 'GET', `/visits/${first}/photo`)).statusCode).toBe(404);

    // The right candidate is checked in again before the end, and then stays past it.
    const second = (await call(ta, 'POST', `/interviews/${interview.id}/check-in`, {})).json().visit
      .id as string;
    expect(second).not.toBe(first);
    clock.advance(25 * 60_000);
    await container.notifications.tick(container.uow);
    const alerts = await alertsFor(ta, interview.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.visitId).toBe(second);
  });
});

describe('X-08: accounts and sessions', () => {
  it('deactivating a user ends their session and removes their push subscriptions', async () => {
    const ta = await newUser('Leaver');
    await call(ta, 'POST', '/push/subscriptions', subscriptionBody('leaver-1'));
    expect((await call(ta, 'GET', '/auth/session')).statusCode).toBe(200);
    await container.auth.deactivateUser(ta.username, OPERATOR);
    expect((await call(ta, 'GET', '/auth/session')).statusCode).toBe(401);
    const left = await container.db
      .selectFrom('push_subscription')
      .select('id')
      .where('user_id', '=', ta.userId)
      .execute();
    expect(left).toHaveLength(0);
  });

  it('locks an account after repeated wrong passwords, even for the right password', async () => {
    const ta = await newUser('Locked');
    for (let i = 0; i < 6; i += 1) {
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: ta.username, password: `Wrong-${i}-password-xx` },
        remoteAddress: remote(),
      });
    }
    const right = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: ta.username, password: PASSWORD },
      remoteAddress: remote(),
    });
    expect(right.statusCode).toBeGreaterThanOrEqual(400);
    expect(right.statusCode).toBeLessThan(500);
  });
});

describe('security over HTTP', () => {
  it('refuses a write without the CSRF token or from another origin', async () => {
    const ta = await newUser('Csrf');
    const noToken = await app.inject({
      method: 'POST',
      url: '/api/v1/candidates',
      headers: { cookie: ta.cookie, origin: ORIGIN, 'idempotency-key': randomUUID() },
      payload: { fullName: 'No Token', email: 'notoken@example.test' },
      remoteAddress: remote(),
    });
    expect(noToken.statusCode).toBe(403);
    const wrongOrigin = await app.inject({
      method: 'POST',
      url: '/api/v1/candidates',
      headers: {
        ...asUser(ta),
        origin: 'https://evil.example.test',
        'idempotency-key': randomUUID(),
      },
      payload: { fullName: 'Wrong Origin', email: 'origin@example.test' },
      remoteAddress: remote(),
    });
    expect(wrongOrigin.statusCode).toBe(403);
  });

  it('sets the security headers on API answers and never caches personal data', async () => {
    const ta = await newUser('Headers');
    const res = await call(ta, 'GET', '/candidates?q=System');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(String(res.headers['content-security-policy'])).toContain("default-src 'self'");
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(String(res.headers['cache-control'])).toMatch(/no-store|no-cache|private/);
  });

  it('answers a hostile or malformed input with a 4xx problem and no stack trace', async () => {
    const ta = await newUser('Hostile');
    const res = await call(ta, 'POST', '/candidates', {
      fullName: "<script>alert(1)</script>'; DROP TABLE candidate;--",
      email: 'not-an-email',
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(res.body).not.toMatch(/at .*\.ts|node_modules|pg_/);
    expect((await call(ta, 'GET', '/candidates/not-a-uuid')).statusCode).toBeLessThan(500);
  });
});
