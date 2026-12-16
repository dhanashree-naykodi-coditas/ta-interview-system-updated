import type { Logger } from 'pino';
import { describeError } from '../platform/errors.js';
import type { UnitOfWork } from '../platform/unit-of-work.js';

/**
 * The background worker (ADR-0006, docs/architecture.md section 9). A single loop: each tick it
 * writes a heartbeat and runs every task in turn. Tasks find their own work by reading database
 * state, so a missed tick or a restart loses nothing; the next tick catches up. A failing task is
 * logged and never stops the loop or the other tasks.
 */

export interface WorkerTaskContext {
  readonly uow: UnitOfWork;
  readonly signal: AbortSignal;
}

export interface WorkerTask {
  readonly name: string;
  run(context: WorkerTaskContext): Promise<void>;
}

export interface WorkerOptions {
  /** Heartbeat row name; /readyz reads the row called "worker". */
  readonly name: string;
  readonly uow: UnitOfWork;
  readonly logger: Logger;
  readonly tickMs: number;
  readonly tasks: readonly WorkerTask[];
  /** Aborting stops the loop after the tick in progress finishes. */
  readonly signal: AbortSignal;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

async function beat(options: WorkerOptions): Promise<void> {
  const { uow, name } = options;
  await uow.run(async ({ trx, now }) => {
    await trx
      .insertInto('worker_heartbeat')
      .values({ name, last_seen_at: now })
      .onConflict((oc) => oc.column('name').doUpdateSet({ last_seen_at: now }))
      .execute();
  });
}

export async function runWorker(options: WorkerOptions): Promise<void> {
  const { logger, tasks, signal, uow } = options;
  logger.info(
    { event: 'worker.started', tickMs: options.tickMs, tasks: tasks.map((t) => t.name) },
    'worker started',
  );
  while (!signal.aborted) {
    try {
      await beat(options);
    } catch (error) {
      logger.error(
        { event: 'worker.heartbeat_failed', err: describeError(error) },
        'heartbeat failed',
      );
    }
    for (const task of tasks) {
      try {
        await task.run({ uow, signal });
      } catch (error) {
        logger.error(
          { event: 'worker.task_failed', task: task.name, err: describeError(error) },
          'worker task failed',
        );
      }
    }
    await sleep(options.tickMs, signal);
  }
  logger.info({ event: 'worker.stopped' }, 'worker stopped');
}
