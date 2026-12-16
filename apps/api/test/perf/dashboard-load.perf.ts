import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type Container } from '../../src/composition.js';
import { createServerApp } from '../../src/http/server-app.js';
import { createTestDb, type TestDb } from '../support/db.js';
import { FakeClock } from '../support/fake-clock.js';

// Phase 9, performance (docs/testing-strategy.md section 2; numbers confirmed in DEC-41):
// one office day at the agreed size, 200 interviews, then the day view and the actions are timed.
//   - day view p95 <= 2 s, with 20 users asking at once
//   - actions (check-in, extend, check-out) p95 <= 1 s
// Runs the whole server in one process with Fastify `inject`, so the numbers cover the API code and
// PostgreSQL but not the network, TLS or the browser: a staging run must repeat them end to end.
// On demand only: `npm run test:perf`. Synthetic data only.

const ORIGIN = 'https://ta.example.test';
const PASSWORD = 'Correct-horse-battery-9';
const DAY = '2026-12-16';
const INTERVIEWERS = 8;
const SLOTS = 25; // per interviewer: 8 x 25 = 200 interviews
const SLOT_MINUTES = 20;
const DAY_BUDGET_MS = 2000;
const ACTION_BUDGET_MS = 1000;

let testDb: TestDb;
let container: Container;
let app: Awaited<ReturnType<typeof createServerApp>>;
let clock: FakeClock;
let client = 0;
const remote = () => `10.8.${Math.floor(++client / 250)}.${(client % 250) + 1}`;

beforeAll(async () => {
  testDb = await createTestDb();
  clock = new FakeClock('2026-12-16T09:00:00.000Z'); // 14:30 in the office zone
  container = createContainer(
    { NODE_ENV: 'test', DATABASE_URL: testDb.appUrl, APP_ORIGIN: ORIGIN, LOG_LEVEL: 'fatal' },
    { clock },
  );
  app = await createServerApp(container);
}, 120_000);
afterAll(async () => {
  await app.close();
  await container.shutdown();
  await testDb.destroy();
});

interface Session {
  readonly cookie: string;
  readonly csrf: string;
  readonly userId: string;
}
const cookieOf = (res: { headers: Record<string, unknown> }) => {
  const header = res.headers['set-cookie'];
  return String(Array.isArray(header) ? header[0] : header).split(';')[0] ?? '';
};

async function newSession(name: string): Promise<Session> {
  const username = `${name}${++client}`;
  const created = await container.auth.createUser(
    { username, displayName: name },
    { type: 'operator', id: 'ops', label: 'Perf Test' },
  );
  const first = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password: created.oneTimePassword },
    remoteAddress: remote(),
  });
  await app.inject({
    method: 'POST',
    url: '/api/v1/auth/change-password',
    payload: { currentPassword: created.oneTimePassword, newPassword: PASSWORD },
    headers: { cookie: cookieOf(first), 'x-csrf-token': first.json().csrfToken, origin: ORIGIN },
    remoteAddress: remote(),
  });
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password: PASSWORD },
    remoteAddress: remote(),
  });
  return { cookie: cookieOf(res), csrf: res.json().csrfToken, userId: created.id };
}

const call = (s: Session, method: 'GET' | 'POST', url: string, payload?: unknown) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      cookie: s.cookie,
      'x-csrf-token': s.csrf,
      origin: ORIGIN,
      ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as object }),
    remoteAddress: remote(),
  });

/** Runs `fn`, returns how many milliseconds it took. */
async function timed(fn: () => Promise<{ statusCode: number; body: string }>): Promise<number> {
  const start = performance.now();
  const res = await fn();
  const ms = performance.now() - start;
  expect(res.statusCode, res.body.slice(0, 300)).toBeLessThan(300);
  return ms;
}
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
};
const report: string[] = [];
const summary = (label: string, values: number[]) => {
  const line = `${label.padEnd(34)} n=${String(values.length).padStart(3)}  p50=${percentile(values, 50).toFixed(0).padStart(4)} ms  p95=${percentile(values, 95).toFixed(0).padStart(4)} ms  max=${Math.max(
    ...values,
  )
    .toFixed(0)
    .padStart(4)} ms`;
  report.push(line);
  return line;
};

describe('one office day at the agreed volume', () => {
  const checkInMs: number[] = [];
  const extendMs: number[] = [];
  const checkOutMs: number[] = [];
  let ta: Session;
  const interviewIds: string[][] = []; // [interviewer][slot]

  it('books 200 interviews, checks in 120, checks out 64 and extends 40, timing each action', async () => {
    // One TA session per interviewer, as in an office: the per-user write limit (300 a minute) is a
    // real control and stays on.
    const tas = await Promise.all(
      Array.from({ length: INTERVIEWERS }, (_, j) => newSession(`Perfta${j}`)),
    );
    const first = Date.parse('2026-12-16T03:30:00.000Z'); // 09:00 office time
    for (let j = 0; j < INTERVIEWERS; j += 1) {
      const s = tas[j] as Session;
      const interviewer = await call(s, 'POST', '/interviewers', { name: `Perf Interviewer ${j}` });
      interviewIds[j] = [];
      for (let k = 0; k < SLOTS; k += 1) {
        const n = j * SLOTS + k;
        const candidate = await call(s, 'POST', '/candidates', {
          fullName: `Perf Candidate ${n}`,
          email: `perf${n}@example.test`,
          phone: `+9197000${String(n).padStart(5, '0')}`,
          confirm: ['possible_duplicate_candidate'],
        });
        const interview = await call(s, 'POST', '/interviews', {
          candidateId: candidate.json().id,
          interviewerId: interviewer.json().id,
          start: new Date(first + k * SLOT_MINUTES * 60_000).toISOString(),
          durationMinutes: SLOT_MINUTES,
          assignedTaId: s.userId,
          reason: 'Backfilled for the performance check',
        });
        expect(interview.statusCode, interview.body).toBe(201);
        interviewIds[j]?.push((interview.json().interview ?? interview.json()).id);
      }
    }
    // 120 arrive (the first 15 slots of every interviewer), 64 of them leave, 40 of those still in
    // get a 15-minute extension.
    for (let j = 0; j < INTERVIEWERS; j += 1) {
      const s = tas[j] as Session;
      for (let k = 0; k < 15; k += 1) {
        const id = interviewIds[j]?.[k] as string;
        checkInMs.push(await timed(() => call(s, 'POST', `/interviews/${id}/check-in`, {})));
      }
      for (let k = 0; k < 8; k += 1) {
        const id = interviewIds[j]?.[k] as string;
        checkOutMs.push(await timed(() => call(s, 'POST', `/interviews/${id}/check-out`, {})));
      }
      for (let k = 8; k < 13; k += 1) {
        const id = interviewIds[j]?.[k] as string;
        extendMs.push(
          await timed(() =>
            call(s, 'POST', `/interviews/${id}/extensions`, { confirm: ['interview_overlap'] }),
          ),
        );
      }
    }
    expect(checkInMs).toHaveLength(120);
    expect(checkOutMs).toHaveLength(64);
    expect(extendMs).toHaveLength(40);
  }, 300_000);

  it('raises the overrun alerts for everyone still in after the end', async () => {
    clock.advance(90 * 60_000); // 10:30 UTC: every visitor still IN is past the effective end
    await container.notifications.tick(container.uow);
    ta = await newSession('Perfview'); // the first session is past its idle limit now
    const day = (await call(ta, 'GET', `/dashboard/day?date=${DAY}`)).json();
    expect(day.rows).toHaveLength(200);
    expect(day.rows.filter((r: { flags: { overrun: boolean } }) => r.flags.overrun).length).toBe(
      56,
    );
  }, 120_000);

  it('answers the day view in under 2 s at the 95th percentile, one user and 20 at once', async () => {
    const url = `/dashboard/day?date=${DAY}`;
    const one: number[] = [];
    for (let i = 0; i < 40; i += 1) one.push(await timed(() => call(ta, 'GET', url)));
    const filtered: number[] = [];
    for (let i = 0; i < 20; i += 1)
      filtered.push(await timed(() => call(ta, 'GET', `${url}&status=in`)));
    const users = await Promise.all(
      Array.from({ length: 20 }, (_, i) => newSession(`Perfuser${i}`)),
    );
    const many: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      many.push(...(await Promise.all(users.map((u) => timed(() => call(u, 'GET', url))))));
    }
    summary('day view, one user', one);
    summary('day view, status=IN filter', filtered);
    summary('day view, 20 users at once', many);
    summary('check-in', checkInMs);
    summary('extension', extendMs);
    summary('check-out', checkOutMs);
    const header = `Phase 9 performance, ${200} interviews, ${new Date().toISOString().slice(0, 10)} (in-process, no network)`;
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/perf-summary.txt', `${header}\n${report.join('\n')}\n`);
    expect(percentile(one, 95)).toBeLessThan(DAY_BUDGET_MS);
    expect(percentile(many, 95)).toBeLessThan(DAY_BUDGET_MS);
    expect(percentile(checkInMs, 95)).toBeLessThan(ACTION_BUDGET_MS);
    expect(percentile(extendMs, 95)).toBeLessThan(ACTION_BUDGET_MS);
    expect(percentile(checkOutMs, 95)).toBeLessThan(ACTION_BUDGET_MS);
  }, 300_000);
});
