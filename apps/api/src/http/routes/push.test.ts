import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { AuthService } from '../../modules/auth/index.js';
import { CandidateService } from '../../modules/cand/index.js';
import { InterviewService } from '../../modules/int/index.js';
import { NotificationService } from '../../modules/not/index.js';
import { SettingsService } from '../../modules/set/index.js';
import { TimeService } from '../../modules/time/index.js';
import { VisitService } from '../../modules/vis/index.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { createLogger } from '../../platform/logging.js';
import { PortRegistry } from '../../platform/ports.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { buildApp, type Actor } from '../app.js';
import { registerPushRoutes } from './push.js';

// TC-NOT-13, 16 at the HTTP layer (T-NOT-02, 07, 08): subscribing, listing, the missed-alert list,
// and acknowledging. Delivery itself is tested in test/integration/notifications.test.ts.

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
const PUBLIC_KEY = 'B'.repeat(87);

let testDb: TestDb;
let db: Db;
let actor: Actor;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 6);
  const userId = randomUUID();
  const admin = new pg.Client({ connectionString: testDb.adminUrl });
  await admin.connect();
  await admin.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.push', 'TA Push', 'x', now(), now())`,
    [userId],
  );
  await admin.end();
  actor = { userId, username: 'ta.push', csrfToken: 'csrf-1', mustChangePassword: false };
  const uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
  const ports = new PortRegistry();
  const settings = new SettingsService(db);
  const candidates = new CandidateService({ db, ports });
  const interviews = new InterviewService({ db, ports, candidates });
  const visits = new VisitService({ db, ports, interviews });
  const notifications = new NotificationService({
    db,
    time: new TimeService({ interviews, visits }),
    interviews,
    visits,
    candidates,
    auth: new AuthService({ db, uow, settings, ports }),
    settings,
    sender: null,
    policy: { hosts: ['push.example.test'], allowInsecureLoopback: false },
    publicKey: PUBLIC_KEY,
  });
  app = await buildApp({
    config,
    logger: createLogger({ level: 'fatal' }),
    authenticate: async (req) => (req.headers['x-test-user'] ? actor : null),
  });
  registerPushRoutes(app, { notifications, uow });
});
afterAll(async () => {
  await app.close();
  await db.destroy();
  await testDb.destroy();
});

const signedIn = { 'x-test-user': '1', 'x-csrf-token': 'csrf-1' };
const keys = () => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
};
const subscribe = (endpoint: string, body: object = { endpoint, keys: keys() }) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/push/subscriptions',
    headers: { ...signedIn, 'user-agent': 'Mozilla/5.0 Chrome/130.0 Safari/537.36' },
    payload: body,
  });

describe('push routes', () => {
  it('needs a signed-in user', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/push/public-key' });
    expect(response.statusCode).toBe(401);
  });

  it('serves the public key the browser needs to subscribe', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/push/public-key',
      headers: signedIn,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ publicKey: PUBLIC_KEY });
  });

  it('stores a subscription, lists it without its keys, and removes it', async () => {
    const created = await subscribe('https://push.example.test/route-1');
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body.label).toMatch(/Chrome/);
    expect(JSON.stringify(body)).not.toMatch(/p256dh|auth"|endpoint/);

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/push/subscriptions/mine',
      headers: signedIn,
    });
    expect(list.json()).toHaveLength(1);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/v1/push/subscriptions/${body.id}`,
      headers: signedIn,
    });
    expect(removed.statusCode).toBe(204);
    const after = await app.inject({
      method: 'GET',
      url: '/api/v1/push/subscriptions/mine',
      headers: signedIn,
    });
    expect(after.json()).toHaveLength(0);
  });

  it('answers 422 invalid_subscription for a host that is not allowed', async () => {
    const response = await subscribe('https://evil.example.org/x');
    expect(response.statusCode).toBe(422);
    expect(response.json().code).toBe('invalid_subscription');
  });

  it('answers 422 for a body that is not a subscription', async () => {
    const response = await subscribe('x', { endpoint: 'nope' });
    expect(response.statusCode).toBe(422);
  });

  it('answers 404 when acknowledging an alert that does not exist', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/alerts/${randomUUID()}/acknowledge`,
      headers: signedIn,
    });
    expect(response.statusCode).toBe(404);
  });

  it('lists open alerts (none yet)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/alerts?open=true',
      headers: signedIn,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it('says alerts are not set up when the server has no push keys', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/push/test',
      headers: signedIn,
    });
    expect(response.statusCode).toBe(503);
  });
});
