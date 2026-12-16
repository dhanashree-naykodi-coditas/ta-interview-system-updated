import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { Db } from '../../../platform/db.js';
import { purgeExpiredIdempotency } from '../../../platform/idempotency.js';
import type { UnitOfWork } from '../../../platform/unit-of-work.js';
import { purgeOlderThan, record } from '../../aud/index.js';
import type { AuthService } from '../../auth/index.js';
import type { CandidateService } from '../../cand/index.js';
import type { PhotoService } from '../../chk/index.js';
import type { ExtensionService } from '../../ext/index.js';
import type { InterviewService } from '../../int/index.js';
import type { NotificationService } from '../../not/index.js';
import type { SettingsService } from '../../set/index.js';
import type { VisitService } from '../../vis/index.js';

const DAY_MS = 86_400_000;
const BATCH = 1000;
const TIME_BUDGET_MS = 30 * 60_000;
/** Any constant works; it only has to be the same in every process that claims a run. */
const LOCK_KEY = 7_305_001;
/** A run still marked "running" after this long is taken to have died. */
const STALE_RUNNING_MS = 2 * 3_600_000;

export interface RetentionServiceDeps {
  readonly db: Db;
  /** Connected as the retention role; the only connection that deletes (BR-P-03). */
  readonly retentionDb: Db;
  readonly uow: UnitOfWork;
  readonly settings: SettingsService;
  readonly interviews: InterviewService;
  readonly visits: VisitService;
  readonly extensions: ExtensionService;
  readonly notifications: NotificationService;
  readonly candidates: CandidateService;
  readonly photos: PhotoService;
  readonly auth: AuthService;
}

export interface RetentionResult {
  readonly outcome: 'ok' | 'partial';
  readonly counts: Record<string, number>;
  readonly failedSteps: string[];
}

export type TickResult = 'not_due' | 'already_ran_today' | 'already_running' | 'ran';

function officeHour(zone: string, at: Date): number {
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(at);
  return Number(text);
}

/**
 * The daily retention run (docs/modules/PRIV/design.md section 3). It deletes nothing itself: each
 * owning module removes its own rows, through the retention connection, in dependency order, in
 * batches. A step that fails is recorded and the others still run (a failed photo purge must not
 * stop the audit purge).
 */
export class RetentionService {
  constructor(private readonly deps: RetentionServiceDeps) {}

  /** Called by the worker every tick; starts a run only once a day, after the configured hour. */
  async tick(now: Date): Promise<TickResult> {
    const { db, settings } = this.deps;
    const [zone, hour] = await Promise.all([
      settings.get('office_time_zone'),
      settings.get('retention_run_hour'),
    ]);
    if (officeHour(zone, now) < hour) return 'not_due';

    const claimed = await db.transaction().execute(async (trx) => {
      const lock = await sql<{ ok: boolean }>`
        SELECT pg_try_advisory_xact_lock(${LOCK_KEY}) AS ok
      `.execute(trx);
      if (!lock.rows[0]?.ok) return 'already_running' as const;
      const staleBefore = new Date(now.getTime() - STALE_RUNNING_MS);
      const running = await sql`
        SELECT 1 FROM retention_run WHERE outcome = 'running' AND started_at > ${staleBefore}
      `.execute(trx);
      if (running.rows.length > 0) return 'already_running' as const;
      const done = await sql`
        SELECT 1 FROM retention_run
        WHERE outcome IN ('ok', 'partial')
          AND (started_at AT TIME ZONE ${zone})::date = (${now}::timestamptz AT TIME ZONE ${zone})::date
      `.execute(trx);
      if (done.rows.length > 0) return 'already_ran_today' as const;
      const id = randomUUID();
      await trx
        .insertInto('retention_run')
        .values({ id, started_at: now, finished_at: null, outcome: 'running', error: null })
        .execute();
      return id;
    });
    if (claimed === 'already_running' || claimed === 'already_ran_today') return claimed;
    await this.execute(claimed, now, false);
    return 'ran';
  }

  /** One run now (the operator command and the tests). `dryRun` counts interviews and changes nothing. */
  async run(now: Date, options: { dryRun?: boolean } = {}): Promise<RetentionResult> {
    if (options.dryRun) return this.steps(now, true);
    const id = randomUUID();
    await this.deps.db
      .insertInto('retention_run')
      .values({ id, started_at: now, finished_at: null, outcome: 'running', error: null })
      .execute();
    return this.execute(id, now, false);
  }

  private async execute(id: string, now: Date, dryRun: boolean): Promise<RetentionResult> {
    const result = await this.steps(now, dryRun);
    await this.deps.db
      .updateTable('retention_run')
      .set({
        outcome: result.outcome,
        finished_at: now,
        counts: JSON.stringify(result.counts) as never,
        error: result.failedSteps.length > 0 ? result.failedSteps.join(',') : null,
      })
      .where('id', '=', id)
      .execute();
    await this.deps.uow.run((ctx) =>
      record(ctx, {
        action: 'retention.run',
        targetType: 'retention',
        targetId: id,
        after: { outcome: result.outcome, counts: result.counts },
        actor: { type: 'system', label: 'retention' },
      }),
    );
    return result;
  }

  private async steps(now: Date, dryRun: boolean): Promise<RetentionResult> {
    const { retentionDb, settings } = this.deps;
    const [historyDays, auditDays] = await Promise.all([
      settings.get('retention_history_days'),
      settings.get('retention_audit_days'),
    ]);
    const historyCutoff = new Date(now.getTime() - historyDays * DAY_MS);
    const auditCutoff = new Date(now.getTime() - auditDays * DAY_MS);
    const deadline = Date.now() + TIME_BUDGET_MS;

    const counts: Record<string, number> = {
      photos: 0,
      interviews: 0,
      extensions: 0,
      alerts: 0,
      visits: 0,
      candidates: 0,
      audit: 0,
      sessions: 0,
      idempotency: 0,
    };
    const failedSteps: string[] = [];
    const step = async (name: string, work: () => Promise<void>) => {
      try {
        await work();
      } catch {
        failedSteps.push(name);
      }
    };

    // 1. Expired photos (the visit must be closed; the photo service checks).
    if (!dryRun)
      await step('photos', async () => {
        counts.photos = (await this.deps.photos.purgeExpired(retentionDb, now)).deleted;
      });

    // 2. Interviews with everything that refers to them, in dependency order.
    await step('interviews', async () => {
      for (;;) {
        const doomed = await this.deps.db
          .transaction()
          .execute((trx) => this.deps.interviews.listPurgeable(trx, historyCutoff, BATCH));
        if (doomed.length === 0) break;
        if (dryRun) {
          // Without deleting, the same rows would come back; count one batch and stop.
          counts.interviews = doomed.length;
          break;
        }
        counts.extensions =
          (counts.extensions ?? 0) +
          (await this.deps.extensions.purge(retentionDb, doomed)).deleted;
        counts.alerts =
          (counts.alerts ?? 0) + (await this.deps.notifications.purge(retentionDb, doomed)).deleted;
        counts.visits =
          (counts.visits ?? 0) + (await this.deps.visits.purge(retentionDb, doomed)).deleted;
        counts.interviews =
          (counts.interviews ?? 0) +
          (await this.deps.interviews.purge(retentionDb, doomed)).deleted;
        if (Date.now() > deadline) throw new Error('time_budget');
      }
    });
    if (dryRun) return { outcome: 'ok', counts, failedSteps };

    // 3. Candidates that nothing refers to any more.
    await step('candidates', async () => {
      for (;;) {
        const ids = await this.deps.candidates.listCreatedBefore(historyCutoff, BATCH);
        if (ids.length === 0) break;
        const { deleted } = await this.deps.candidates.purgeUnreferenced(retentionDb, ids);
        counts.candidates = (counts.candidates ?? 0) + deleted;
        if (deleted === 0 || Date.now() > deadline) break;
      }
    });

    // 4. Audit rows past their window, 5. ended sessions and old idempotency keys.
    await step('audit', async () => {
      counts.audit = await purgeOlderThan(retentionDb, auditCutoff);
    });
    await step('sessions', async () => {
      counts.sessions = await this.deps.auth.purgeExpiredSessions(retentionDb, now);
    });
    await step('idempotency', async () => {
      counts.idempotency = await purgeExpiredIdempotency(retentionDb, now);
    });

    return { outcome: failedSteps.length === 0 ? 'ok' : 'partial', counts, failedSteps };
  }
}
