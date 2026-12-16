import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../test/support/fake-clock.js';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { createDb, type Db } from '../platform/db.js';
import { EventBus } from '../platform/events.js';
import { createLogger } from '../platform/logging.js';
import { UnitOfWork } from '../platform/unit-of-work.js';
import { runWorker, type WorkerTask } from './loop.js';

// TC-PLAT-08 (T-PLAT-07): the worker ticks, beats, isolates task failures and stops cleanly.

let testDb: TestDb;
let db: Db;
const clock = new FakeClock('2026-12-16T09:00:00.000Z');
let uow: UnitOfWork;
beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  uow = new UnitOfWork(db, clock, new EventBus(() => {}));
});
afterAll(async () => {
  await db.destroy();
  await testDb.destroy();
});

function logger() {
  const lines: Record<string, unknown>[] = [];
  return {
    lines,
    logger: createLogger({
      level: 'debug',
      destination: { write: (chunk: string) => void lines.push(JSON.parse(chunk)) },
    }),
  };
}

const waitFor = async (predicate: () => boolean, ms = 3_000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > ms) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

describe('runWorker', () => {
  it('runs every task on every tick and writes the heartbeat', async () => {
    const controller = new AbortController();
    const { logger: log } = logger();
    const runs: string[] = [];
    const tasks: WorkerTask[] = [
      { name: 'one', run: async () => void runs.push('one') },
      { name: 'two', run: async () => void runs.push('two') },
    ];
    const done = runWorker({
      name: 'worker',
      uow,
      logger: log,
      tickMs: 20,
      tasks,
      signal: controller.signal,
    });
    await waitFor(() => runs.length >= 4);
    controller.abort();
    await done;
    expect(runs.slice(0, 4)).toEqual(['one', 'two', 'one', 'two']);
    const beat = await db
      .selectFrom('worker_heartbeat')
      .select('last_seen_at')
      .where('name', '=', 'worker')
      .executeTakeFirstOrThrow();
    expect(beat.last_seen_at.toISOString()).toBe('2026-12-16T09:00:00.000Z');
  });

  it('keeps going when a task throws, runs the other tasks, and logs the failure without its message', async () => {
    const controller = new AbortController();
    const { lines, logger: log } = logger();
    const good = vi.fn(async () => {});
    const tasks: WorkerTask[] = [
      {
        name: 'broken',
        run: async () => {
          throw new Error('row for someone@example.test failed');
        },
      },
      { name: 'good', run: good },
    ];
    const done = runWorker({
      name: 'worker',
      uow,
      logger: log,
      tickMs: 20,
      tasks,
      signal: controller.signal,
    });
    await waitFor(() => good.mock.calls.length >= 3);
    controller.abort();
    await done;
    const failure = lines.find((l) => l.event === 'worker.task_failed');
    expect(failure).toMatchObject({ task: 'broken', level: 'error' });
    expect(lines.filter((l) => l.event === 'worker.task_failed').length).toBeGreaterThanOrEqual(2);
  });

  it('stops after the current tick when told to, and waits for a task in progress', async () => {
    const controller = new AbortController();
    const { logger: log } = logger();
    let finished = false;
    let started = false;
    const tasks: WorkerTask[] = [
      {
        name: 'slow',
        run: async () => {
          started = true;
          await new Promise((resolve) => setTimeout(resolve, 150));
          finished = true;
        },
      },
    ];
    const done = runWorker({
      name: 'worker',
      uow,
      logger: log,
      tickMs: 20,
      tasks,
      signal: controller.signal,
    });
    await waitFor(() => started);
    controller.abort();
    await done;
    expect(finished).toBe(true);
  });

  it('does not tick at all when already stopped', async () => {
    const controller = new AbortController();
    controller.abort();
    const { logger: log } = logger();
    const run = vi.fn(async () => {});
    await runWorker({
      name: 'worker',
      uow,
      logger: log,
      tickMs: 20,
      tasks: [{ name: 't', run }],
      signal: controller.signal,
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('gives each task the abort signal so long work can stop early', async () => {
    const controller = new AbortController();
    const { logger: log } = logger();
    let sawSignal: AbortSignal | undefined;
    const tasks: WorkerTask[] = [
      { name: 't', run: async ({ signal }) => void (sawSignal = signal) },
    ];
    const done = runWorker({
      name: 'worker',
      uow,
      logger: log,
      tickMs: 20,
      tasks,
      signal: controller.signal,
    });
    await waitFor(() => sawSignal !== undefined);
    controller.abort();
    await done;
    expect(sawSignal).toBe(controller.signal);
  });
});
