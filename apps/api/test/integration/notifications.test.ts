import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { generateVAPIDKeys } from 'web-push';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { InterviewCreateInput } from '@ta/contracts';
import { createTestDb, type TestDb } from '../support/db.js';
import { FakeClock } from '../support/fake-clock.js';
import { FakePushService } from '../support/fake-push-service.js';
import { createDb, type Db } from '../../src/platform/db.js';
import { AppError } from '../../src/platform/errors.js';
import { EventBus } from '../../src/platform/events.js';
import { PortRegistry } from '../../src/platform/ports.js';
import type { Actor } from '../../src/platform/request-context.js';
import { UnitOfWork } from '../../src/platform/unit-of-work.js';
import { SettingsService } from '../../src/modules/set/index.js';
import { AuthService } from '../../src/modules/auth/index.js';
import { CandidateReferenceHandlerPort, CandidateService } from '../../src/modules/cand/index.js';
import { InterviewService, VisitStateReaderPort } from '../../src/modules/int/index.js';
import { ExtensionCountProviderPort, VisitService } from '../../src/modules/vis/index.js';
import { ExtensionService } from '../../src/modules/ext/index.js';
import { TimeService } from '../../src/modules/time/index.js';
import {
  NotificationService,
  WebPushSender,
  type PushMessage,
  type PushOutcome,
  type PushSender,
  type PushTarget,
} from '../../src/modules/not/index.js';

// TC-NOT-01, 02, 04, 05, 08 to 13, 15 (T-NOT-01 to 05, 07): alerts are created once from the
// server-side scan, go to the right people, are re-checked before sending, and retry or give up.
// Lives in test/integration because it needs CAND, AUTH and EXT for fixtures. Synthetic data only.

class RecordingSender implements PushSender {
  readonly sent: { target: PushTarget; message: PushMessage }[] = [];
  outcome: PushOutcome = { kind: 'sent' };
  async send(target: PushTarget, message: PushMessage): Promise<PushOutcome> {
    this.sent.push({ target, message });
    return this.outcome;
  }
}

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
let admin: pg.Client;
let clock: FakeClock;
let candidates: CandidateService;
let interviews: InterviewService;
let visits: VisitService;
let extensions: ExtensionService;
let notifications: NotificationService;
let sender: RecordingSender;
let actor: Actor;
let otherUser: Actor;
let counter = 0;

const policy = { hosts: ['push.example.test'], allowInsecureLoopback: true };

async function newUser(name: string): Promise<Actor> {
  const id = randomUUID();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, $2, $3, 'x', now(), now())`,
    [id, name, name],
  );
  return { userId: id, username: name, csrfToken: 'c', mustChangePassword: false };
}

function subscriptionKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
}

const subscribe = (who: Actor, endpoint = `https://push.example.test/sub-${++counter}`) =>
  uow.run((ctx) =>
    notifications.subscribe(ctx, who, { endpoint, keys: subscriptionKeys() }, 'Chrome on Windows'),
  );

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 8);
  clock = new FakeClock('2027-09-01T04:00:00.000Z');
  uow = new UnitOfWork(db, clock, new EventBus(() => undefined));
  const ports = new PortRegistry();
  const settings = new SettingsService(db);
  const auth = new AuthService({ db, uow, settings, ports });
  candidates = new CandidateService({ db, ports });
  interviews = new InterviewService({ db, ports, candidates });
  visits = new VisitService({ db, ports, interviews });
  extensions = new ExtensionService({ db, interviews, visits });
  ports.register(VisitStateReaderPort, visits.stateReader());
  ports.register(CandidateReferenceHandlerPort, interviews.candidateReferenceHandler());
  ports.register(ExtensionCountProviderPort, extensions.countProvider());
  sender = new RecordingSender();
  notifications = new NotificationService({
    db,
    time: new TimeService({ interviews, visits }),
    interviews,
    visits,
    candidates,
    auth,
    settings,
    sender,
    policy,
  });
  admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  actor = await newUser('ta.alert');
  otherUser = await newUser('ta.other');
});
afterAll(async () => {
  await admin.end();
  await db.destroy();
  await testDb.destroy();
});
beforeEach(async () => {
  sender.sent.length = 0;
  sender.outcome = { kind: 'sent' };
  // Each test starts with no subscriptions and no open alerts from earlier tests.
  await admin.query('update alert set resolved_at = now() where resolved_at is null');
  await admin.query('update alert_delivery set state = $1 where state in ($2, $3)', [
    'cancelled',
    'pending',
    'sending',
  ]);
  await admin.query('delete from push_subscription');
  // Visits left open by earlier tests would be overdue too, and each test must see only its own.
  await admin.query(
    `update visit set checked_out_at = checked_in_at + interval '1 minute', checked_out_by = checked_in_by
     where checked_out_at is null and voided_at is null`,
  );
});

const ist = (hhmm: string, day = '2027-09-01') => `${day}T${hhmm}:00+05:30`;
const at = (hhmm: string) => clock.set(new Date(ist(hhmm)));

async function problem(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected AppError ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

/** An interview 10:15 to 11:00 IST (45 minutes), assigned to `assigned`, the candidate checked in at 10:20. */
async function overrunning(assigned: Actor | null = actor, checkIn = '10:20') {
  at('09:30');
  const candidate = await uow.run((ctx) =>
    candidates.create(ctx, actor, {
      fullName: `Alert Candidate ${++counter}`,
      email: `alert${counter}@example.test`,
      confirm: ['possible_duplicate_candidate'],
    }),
  );
  const interviewer = await uow.run((ctx) =>
    interviews.createInterviewer(ctx, actor, { name: `Alert Interviewer ${++counter}` }),
  );
  const input: InterviewCreateInput = {
    candidateId: candidate.id,
    interviewerId: interviewer.id,
    start: ist('10:15'),
    durationMinutes: 45,
    confirm: ['interview_overlap'],
    ...(assigned ? { assignedTaId: assigned.userId } : {}),
  };
  const { interview } = await uow.run((ctx) => interviews.createInterview(ctx, actor, input));
  if (assigned === null) {
    await admin.query('update interview set assigned_ta_id = null where id = $1', [interview.id]);
  }
  at(checkIn);
  await uow.run((ctx) => visits.recordCheckIn(ctx, actor, interview.id, {}));
  return { interview, candidate, interviewer };
}
const alertsOf = async (interviewId: string) =>
  (
    await admin.query('select * from alert where interview_id = $1 order by created_at', [
      interviewId,
    ])
  ).rows;
const deliveriesOf = async (alertId: string) =>
  (await admin.query('select * from alert_delivery where alert_id = $1', [alertId])).rows;

describe('creating alerts from the server-side scan (TC-NOT-01, 04, 05)', () => {
  it('creates nothing before the effective end', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    at('10:59');
    await notifications.tick(uow);
    expect(await alertsOf(interview.id)).toHaveLength(0);
  });

  it('creates one alert after the end, for the assigned TA, and does not repeat on later ticks', async () => {
    const { interview } = await overrunning();
    const mine = await subscribe(actor);
    await subscribe(otherUser);
    at('11:03');
    await notifications.tick(uow);
    await notifications.tick(uow);
    at('11:05');
    await notifications.tick(uow);
    const alerts = await alertsOf(interview.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].recipient_mode).toBe('assigned');
    const deliveries = await deliveriesOf(alerts[0].id);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].subscription_id).toBe(mine.id);
    expect(sender.sent).toHaveLength(1);
  });

  it('falls back to every subscribed user when the assigned TA has no subscription', async () => {
    const { interview } = await overrunning();
    await subscribe(otherUser);
    at('11:02');
    await notifications.tick(uow);
    const [alert] = await alertsOf(interview.id);
    expect(alert.recipient_mode).toBe('fallback');
    expect(sender.sent).toHaveLength(1);
  });

  it('goes to everyone when nobody was assigned', async () => {
    const { interview } = await overrunning(null);
    await subscribe(otherUser);
    at('11:02');
    await notifications.tick(uow);
    expect((await alertsOf(interview.id))[0].recipient_mode).toBe('all');
  });

  it('records no_subscribers when nobody can be reached, and still creates it once', async () => {
    const { interview } = await overrunning();
    at('11:02');
    await notifications.tick(uow);
    await notifications.tick(uow);
    const alerts = await alertsOf(interview.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].state).toBe('no_subscribers');
    expect(sender.sent).toHaveLength(0);
  });

  it('does not push a candidate who arrived after the effective end', async () => {
    const { interview } = await overrunning(actor, '11:10');
    await subscribe(actor);
    at('11:20');
    await notifications.tick(uow);
    expect(await alertsOf(interview.id)).toHaveLength(0);
  });

  it('creates a second alert after an extension moves the end and the candidate is still IN', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    at('11:02');
    await notifications.tick(uow);
    await uow.run((ctx) => extensions.grantExtension(ctx, actor, interview.id, {}));
    at('11:18');
    await notifications.tick(uow);
    const alerts = await alertsOf(interview.id);
    expect(alerts).toHaveLength(2);
    expect(alerts[0].resolved_at).not.toBeNull();
  });
});

describe('what is sent (TC-NOT-09, BR-N-06)', () => {
  it('carries the first name, the interviewer and the minutes over, and nothing else about the candidate', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    at('11:04');
    await notifications.tick(uow);
    const { message } = sender.sent[0]!;
    expect(message.title).toBe('Interview overrun');
    expect(message.body).toMatch(/^Alert with Alert Interviewer \d+ is 4 min over$/);
    expect(message.body).not.toMatch(/example\.test|Candidate/);
    expect(message.tag).toMatch(/^alert-/);
    expect(message.url).toContain(interview.id);
  });
});

describe('re-checking before sending (TC-NOT-08, 12)', () => {
  it('sends nothing if the candidate was checked out before the delivery ran', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    at('11:02');
    await uow.run((ctx) => notifications.createAlerts(ctx));
    await uow.run((ctx) => visits.checkOut(ctx, actor, interview.id));
    await notifications.tick(uow);
    expect(sender.sent).toHaveLength(0);
    const [alert] = await alertsOf(interview.id);
    expect(alert.state).toBe('suppressed');
    expect(alert.resolved_at).not.toBeNull();
  });

  it('sends nothing if an extension moved the end before the delivery ran', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    at('11:02');
    await uow.run((ctx) => notifications.createAlerts(ctx));
    await uow.run((ctx) => extensions.grantExtension(ctx, actor, interview.id, {}));
    await notifications.tick(uow);
    expect(sender.sent).toHaveLength(0);
  });
});

describe('delivery outcomes and retry (TC-NOT-10, 11)', () => {
  it('marks the alert sent after a 201', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    at('11:02');
    await notifications.tick(uow);
    const [alert] = await alertsOf(interview.id);
    expect(alert.state).toBe('sent');
    expect((await deliveriesOf(alert.id))[0].state).toBe('sent');
  });

  it('retries a failing push later, then gives up after five attempts', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    sender.outcome = { kind: 'retry' };
    at('11:02');
    await notifications.tick(uow);
    let [alert] = await alertsOf(interview.id);
    let [delivery] = await deliveriesOf(alert.id);
    expect(delivery.state).toBe('pending');
    expect(delivery.attempts).toBe(1);
    expect(new Date(delivery.next_attempt_at).getTime()).toBeGreaterThan(clock.nowMs());
    await notifications.tick(uow); // not due yet: no second attempt
    expect(sender.sent).toHaveLength(1);
    for (const minutes of [2, 6, 17, 40]) {
      clock.advanceMinutes(minutes);
      await notifications.tick(uow);
    }
    [alert] = await alertsOf(interview.id);
    [delivery] = await deliveriesOf(alert.id);
    expect(sender.sent).toHaveLength(5);
    expect(delivery.state).toBe('failed');
    expect(alert.state).toBe('failed');
  });

  it('treats 404 or 410 as gone and expires the subscription', async () => {
    const { interview } = await overrunning();
    const sub = await subscribe(actor);
    sender.outcome = { kind: 'gone' };
    at('11:02');
    await notifications.tick(uow);
    const [alert] = await alertsOf(interview.id);
    expect((await deliveriesOf(alert.id))[0].state).toBe('gone');
    const row = await admin.query('select status from push_subscription where id = $1', [sub.id]);
    expect(row.rows[0].status).toBe('expired');
  });

  it('fails at once on a configuration fault and does not retry', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    sender.outcome = { kind: 'fatal', status: 403 };
    at('11:02');
    await notifications.tick(uow);
    const [alert] = await alertsOf(interview.id);
    const [delivery] = await deliveriesOf(alert.id);
    expect(delivery.state).toBe('failed');
    expect(delivery.last_status).toBe(403);
    expect(delivery.attempts).toBe(1);
  });

  it('picks up a delivery whose worker died while sending', async () => {
    const { interview } = await overrunning();
    await subscribe(actor);
    at('11:02');
    await uow.run((ctx) => notifications.createAlerts(ctx));
    const [alert] = await alertsOf(interview.id);
    await admin.query(
      `update alert_delivery set state = 'sending', lease_until = $2 where alert_id = $1`,
      [alert.id, new Date(clock.nowMs() - 5 * 60_000)],
    );
    await notifications.tick(uow);
    expect(sender.sent).toHaveLength(1);
  });
});

describe('the sender over HTTP (TC-NOT-09, 15)', () => {
  const fake = new FakePushService();
  const keys = generateVAPIDKeys();
  let real: WebPushSender;
  beforeAll(async () => {
    await fake.start();
    real = new WebPushSender({
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      subject: 'mailto:ops@example.test',
    });
  });
  afterAll(() => fake.stop());

  const target = (path: string): PushTarget => ({
    endpoint: `${fake.baseUrl}${path}`,
    ...subscriptionKeys(),
  });
  const message: PushMessage = {
    title: 'Interview overrun',
    body: 'Asha with Dev is 4 min over',
    tag: 'alert-1',
    url: '/',
    alertId: 'a1',
  };

  it('posts an encrypted body with VAPID, TTL, urgency and a topic', async () => {
    const outcome = await real.send(target('/ok'), message, { topic: 'topic1', ttl: 600 });
    expect(outcome).toEqual({ kind: 'sent' });
    const [request] = fake.requestsTo('/ok');
    expect(request!.headers['ttl']).toBe('600');
    expect(request!.headers['urgency']).toBe('high');
    expect(request!.headers['topic']).toBe('topic1');
    expect(String(request!.headers['authorization'])).toMatch(/^vapid /);
    expect(request!.headers['content-encoding']).toBe('aes128gcm');
    expect(request!.body.toString('utf8')).not.toContain('Asha');
  });

  it.each([
    [201, { kind: 'sent' }],
    [404, { kind: 'gone' }],
    [410, { kind: 'gone' }],
    [429, { kind: 'retry' }],
    [503, { kind: 'retry' }],
    [403, { kind: 'fatal', status: 403 }],
    [400, { kind: 'fatal', status: 400 }],
  ])('maps a %i answer to %j', async (status, expected) => {
    fake.respondWith(`/s${status}`, status);
    expect(await real.send(target(`/s${status}`), message, { topic: 't', ttl: 600 })).toMatchObject(
      expected,
    );
  });

  it('treats an unreachable push service as a retry, not a crash', async () => {
    const outcome = await real.send(
      { endpoint: 'http://127.0.0.1:9/x', ...subscriptionKeys() },
      message,
      { topic: 't', ttl: 600 },
    );
    expect(outcome.kind).toBe('retry');
  });
});

describe('subscriptions (TC-NOT-13, 16)', () => {
  it('stores a subscription without exposing its keys, and lists only mine', async () => {
    await subscribe(actor);
    await subscribe(otherUser);
    const mine = await notifications.listMine(actor.userId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ label: 'Chrome on Windows', status: 'active' });
    expect(JSON.stringify(mine)).not.toMatch(/p256dh|auth"|endpoint/);
  });

  it('refuses an endpoint on a host that is not allowed, or over plain http', async () => {
    await problem(subscribe(actor, 'https://evil.example.org/x'), 'invalid_subscription');
    await problem(subscribe(actor, 'http://push.example.test/x'), 'invalid_subscription');
    await problem(subscribe(actor, 'not a url'), 'invalid_subscription');
  });

  it('refuses malformed keys', async () => {
    await problem(
      uow.run((ctx) =>
        notifications.subscribe(
          ctx,
          actor,
          { endpoint: 'https://push.example.test/k', keys: { p256dh: 'short', auth: 'short' } },
          'x',
        ),
      ),
      'invalid_subscription',
    );
  });

  it('re-binds a browser that another user signed in on, instead of duplicating it', async () => {
    const endpoint = 'https://push.example.test/shared-browser';
    await subscribe(actor, endpoint);
    await subscribe(otherUser, endpoint);
    expect(await notifications.listMine(actor.userId)).toHaveLength(0);
    expect(await notifications.listMine(otherUser.userId)).toHaveLength(1);
  });

  it('allows at most ten active subscriptions per user', async () => {
    for (let i = 0; i < 10; i += 1) await subscribe(actor);
    await problem(subscribe(actor), 'invalid_subscription');
  });

  it("removes a subscription, only the caller's own", async () => {
    const mine = await subscribe(actor);
    await problem(
      uow.run((ctx) => notifications.unsubscribe(ctx, otherUser, mine.id)),
      'not_found',
    );
    await uow.run((ctx) => notifications.unsubscribe(ctx, actor, mine.id));
    expect(await notifications.listMine(actor.userId)).toHaveLength(0);
  });
});

describe('the missed-alert list and acknowledging (TC-NOT-12, 18)', () => {
  it('lists an alert that was not delivered until someone acknowledges it', async () => {
    const { interview } = await overrunning();
    at('11:02');
    await notifications.tick(uow); // no subscribers
    const open = await notifications.listOpenAlerts();
    const mine = open.find((a) => a.interviewId === interview.id)!;
    expect(mine.state).toBe('no_subscribers');
    await uow.run((ctx) => notifications.acknowledge(ctx, actor, mine.id));
    await uow.run((ctx) => notifications.acknowledge(ctx, otherUser, mine.id)); // a second call changes nothing
    expect((await notifications.listOpenAlerts()).some((a) => a.id === mine.id)).toBe(false);
    const row = await admin.query('select acknowledged_by from alert where id = $1', [mine.id]);
    expect(row.rows[0].acknowledged_by).toBe(actor.userId);
  });

  it('drops an alert from the list once the visit is checked out', async () => {
    const { interview } = await overrunning();
    at('11:02');
    await notifications.tick(uow);
    await uow.run((ctx) => visits.checkOut(ctx, actor, interview.id));
    await notifications.tick(uow);
    expect((await notifications.listOpenAlerts()).some((a) => a.interviewId === interview.id)).toBe(
      false,
    );
  });
});

describe('push not configured', () => {
  it('fails the delivery with a clear code instead of sending', async () => {
    const quiet = new NotificationService({
      db,
      time: new TimeService({ interviews, visits }),
      interviews,
      visits,
      candidates,
      auth: new AuthService({
        db,
        uow,
        settings: new SettingsService(db),
        ports: new PortRegistry(),
      }),
      settings: new SettingsService(db),
      sender: null,
      policy,
    });
    const { interview } = await overrunning();
    await subscribe(actor);
    at('11:02');
    await quiet.tick(uow);
    const [alert] = await alertsOf(interview.id);
    const [delivery] = await deliveriesOf(alert.id);
    expect(delivery.state).toBe('failed');
    expect(delivery.last_error).toBe('not_configured');
  });
});
