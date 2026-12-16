import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publicSettingsSchema } from '@ta/contracts';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { SettingsService } from '../../modules/set/index.js';
import { createDb, type Db } from '../../platform/db.js';
import { createLogger } from '../../platform/logging.js';
import { buildApp, type Actor } from '../app.js';
import { registerSettingsRoutes } from './settings.js';

// TC-SET-06 (T-SET-05): public settings need a session and return only the documented subset.

const config = {
  nodeEnv: 'test' as const,
  port: 3000,
  databaseUrl: 'postgres://unused',
  appOrigin: 'http://localhost:3000',
  trustProxy: false as const,
  logLevel: 'debug' as const,
  workerTickSeconds: 10,
  dbPoolMax: 10,
  webRoot: null,
};
const SESSION: Actor = {
  userId: 'u-1',
  username: 'ta.one',
  csrfToken: 'c',
  mustChangePassword: false,
};

let testDb: TestDb;
let db: Db;
beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 2);
});
afterAll(async () => {
  await db.destroy();
  await testDb.destroy();
});

async function appFor() {
  const logger = createLogger({ level: 'silent' });
  const app = await buildApp({
    config,
    logger,
    authenticate: async (req) => (req.headers['x-test-user'] ? SESSION : null),
  });
  registerSettingsRoutes(app, { settings: new SettingsService(db) });
  return app;
}

describe('GET /api/v1/settings/public', () => {
  it('answers 401 without a session', async () => {
    const app = await appFor();
    const res = await app.inject({ method: 'GET', url: '/api/v1/settings/public' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('returns exactly the documented subset, including the two constants', async () => {
    const app = await appFor();
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/settings/public',
      headers: { 'x-test-user': '1' },
    });
    expect(res.statusCode).toBe(200);
    const body = publicSettingsSchema.strict().parse(res.json());
    expect(body).toMatchObject({
      officeTimeZone: 'Asia/Kolkata',
      extensionMinutes: 15,
      maxExtensions: 2,
      earlyCheckInMinutes: 60,
      lateFlagMinutes: 5,
    });
    await app.close();
  });
});
