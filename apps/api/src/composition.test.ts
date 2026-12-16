import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeClock } from '../test/support/fake-clock.js';
import { createTestDb, type TestDb } from '../test/support/db.js';
import { createContainer } from './composition.js';
import { ConfigError } from './platform/config.js';
import { definePort } from './platform/ports.js';

// TC-PLAT-02 (T-PLAT-09): one place builds the object graph; a wiring mistake stops start-up.

let testDb: TestDb;
beforeAll(async () => {
  testDb = await createTestDb();
});
afterAll(async () => {
  await testDb.destroy();
});

const envFor = (databaseUrl: string) => ({
  NODE_ENV: 'test',
  DATABASE_URL: databaseUrl,
  APP_ORIGIN: 'http://localhost:3000',
  LOG_LEVEL: 'error',
});

describe('createContainer', () => {
  it('builds config, logger, database, clock, bus, ports and unit of work from the environment', async () => {
    const container = createContainer({ ...envFor(testDb.appUrl), LOG_LEVEL: 'error' });
    try {
      expect(container.config.appOrigin).toBe('http://localhost:3000');
      const { rows } = await container.db
        .selectFrom('worker_heartbeat')
        .select('name')
        .limit(1)
        .execute()
        .then((r) => ({ rows: r }));
      expect(Array.isArray(rows)).toBe(true);
      const now = await container.uow.run(async ({ now: t }) => t);
      expect(Math.abs(now.getTime() - Date.now())).toBeLessThan(5_000);
    } finally {
      await container.shutdown();
    }
  });

  it('uses a clock passed in, so tests control time', async () => {
    const container = createContainer(
      { ...envFor(testDb.appUrl), LOG_LEVEL: 'error' },
      { clock: new FakeClock('2026-12-16T09:00:00.000Z') },
    );
    try {
      const now = await container.uow.run(async ({ now: t }) => t);
      expect(now.toISOString()).toBe('2026-12-16T09:00:00.000Z');
    } finally {
      await container.shutdown();
    }
  });

  it('refuses to start with a bad configuration, naming the variable', () => {
    expect(() => createContainer({ NODE_ENV: 'test' })).toThrowError(ConfigError);
    expect(() => createContainer({ NODE_ENV: 'test' })).toThrowError(/DATABASE_URL/);
  });

  it('reports a failing event subscriber to the log and keeps going', async () => {
    const lines: Record<string, unknown>[] = [];
    const container = createContainer(
      { ...envFor(testDb.appUrl), LOG_LEVEL: 'error' },
      { logDestination: { write: (chunk: string) => void lines.push(JSON.parse(chunk)) } },
    );
    try {
      container.bus.subscribe('x.happened', () => {
        throw new Error('subscriber failed');
      });
      await container.bus.publish({ type: 'x.happened', ids: {} });
      expect(lines.find((l) => l.event === 'event.subscriber_failed')).toMatchObject({
        type: 'x.happened',
        level: 'error',
      });
    } finally {
      await container.shutdown();
    }
  });

  it('shares one port registry so modules can register and look up implementations', async () => {
    const port = definePort<{ id: string }>('TestPort');
    const container = createContainer({ ...envFor(testDb.appUrl), LOG_LEVEL: 'error' });
    try {
      container.ports.register(port, { id: 'a' });
      expect(container.ports.all(port)).toEqual([{ id: 'a' }]);
    } finally {
      await container.shutdown();
    }
  });
});
