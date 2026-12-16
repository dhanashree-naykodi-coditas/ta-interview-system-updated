import { sql } from 'kysely';
import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import type { Db } from '../platform/db.js';
import { AppError, describeError } from '../platform/errors.js';
import { defineRoute } from './routes.js';

const HEARTBEAT_MAX_AGE_MS = 60_000;
const CLOCK_DRIFT_WARN_MS = 5_000;
const CHECK_TIMEOUT_MS = 2_000;

export interface HealthOptions {
  readonly db: Db;
  readonly logger: Logger;
  /** This process's clock, compared with the database's to spot drift. Tests replace it. */
  readonly appNow?: () => number;
}

/**
 * Liveness and readiness (docs/architecture.md section 13). Both are public so a load balancer or
 * monitor can call them, and both answer pass or fail only: which check failed goes to the log,
 * never to the caller.
 */
export function registerHealthRoutes(app: FastifyInstance, options: HealthOptions): void {
  const { db, logger } = options;
  const appNow = options.appNow ?? Date.now;

  defineRoute(app, {
    method: 'GET',
    url: '/healthz',
    public: true,
    handler: async () => ({ body: { status: 'ok' } }),
  });

  defineRoute(app, {
    method: 'GET',
    url: '/readyz',
    public: true,
    handler: async () => {
      let timer: NodeJS.Timeout | undefined;
      try {
        const query = sql<{ now: Date; heartbeat: Date | null }>`
          select now() as now,
                 (select max(last_seen_at) from worker_heartbeat where name = 'worker') as heartbeat`.execute(
          db,
        );
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('readiness check timed out')),
            CHECK_TIMEOUT_MS,
          );
        });
        const { rows } = await Promise.race([query, timeout]);
        const row = rows[0];
        if (!row) throw new Error('no row');

        const drift = Math.abs(row.now.getTime() - appNow());
        if (drift > CLOCK_DRIFT_WARN_MS) {
          logger.warn(
            { event: 'health.clock_drift', driftMs: drift },
            'application and database clocks differ',
          );
        }
        if (!row.heartbeat) {
          logger.error({ event: 'health.not_ready', reason: 'worker_never_beat' }, 'not ready');
          throw new AppError('not_ready', 'The service is not ready.');
        }
        if (row.now.getTime() - row.heartbeat.getTime() > HEARTBEAT_MAX_AGE_MS) {
          logger.error(
            { event: 'health.not_ready', reason: 'worker_heartbeat_stale' },
            'not ready',
          );
          throw new AppError('not_ready', 'The service is not ready.');
        }
        return { body: { status: 'ok' } };
      } catch (error) {
        if (error instanceof AppError) throw error;
        logger.error(
          { event: 'health.not_ready', reason: 'database', err: describeError(error) },
          'not ready',
        );
        throw new AppError('not_ready', 'The service is not ready.');
      } finally {
        clearTimeout(timer);
      }
    },
  });
}
