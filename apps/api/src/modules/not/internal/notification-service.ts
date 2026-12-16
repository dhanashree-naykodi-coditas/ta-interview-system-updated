import { randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import type { Database } from '../../../platform/schema.js';
import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import type { Actor } from '../../../platform/request-context.js';
import type { TxContext, UnitOfWork } from '../../../platform/unit-of-work.js';
import { record } from '../../aud/index.js';
import type { AuthService, UserLifecycleHandler } from '../../auth/index.js';
import type { CandidateService } from '../../cand/index.js';
import type { InterviewService } from '../../int/index.js';
import type { SettingsService } from '../../set/index.js';
import { minutesOver, type TimeService } from '../../time/index.js';
import type { VisitService } from '../../vis/index.js';
import { endpointAllowed, type EndpointPolicy } from './endpoint-policy.js';
import { topicFor, type PushMessage, type PushOutcome, type PushSender } from './push-sender.js';

const MAX_ATTEMPTS = 5;
const RETRY_MINUTES = [1, 2, 5, 10] as const;
const LEASE_SECONDS = 60;
const CLAIM_LIMIT = 20;
const SEND_CONCURRENCY = 5;
const MAX_ACTIVE_PER_USER = 10;
const TEST_LIMIT_PER_MINUTE = 3;
const PUSH_TTL_SECONDS = 600;
const BASE64URL_P256DH = /^[A-Za-z0-9_-]{87}$/;
const BASE64URL_AUTH = /^[A-Za-z0-9_-]{22}$/;

export interface NotificationServiceDeps {
  readonly db: Db;
  readonly time: TimeService;
  readonly interviews: InterviewService;
  readonly visits: VisitService;
  readonly candidates: CandidateService;
  readonly auth: AuthService;
  readonly settings: SettingsService;
  /** Null when VAPID keys are not configured: alerts are recorded but cannot be pushed. */
  readonly sender: PushSender | null;
  readonly policy: EndpointPolicy;
  readonly publicKey?: string | null;
}

export interface SubscriptionView {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly createdAt: string;
  readonly lastSuccessAt: string | null;
  readonly lastFailureAt: string | null;
}

export interface OpenAlertView {
  readonly id: string;
  readonly interviewId: string;
  readonly visitId: string;
  readonly state: string;
  readonly recipientMode: string;
  readonly effectiveEnd: string;
  readonly createdAt: string;
  readonly deliveries: { readonly sent: number; readonly failed: number; readonly pending: number };
}

export interface TestResult {
  readonly subscriptionId: string;
  readonly label: string;
  readonly outcome: 'sent' | 'gone' | 'failed';
}

type Result =
  | { readonly kind: 'outcome'; readonly outcome: PushOutcome }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'not_configured' };

interface Planned {
  readonly deliveryId: string;
  readonly alertId: string;
  readonly subscriptionId: string;
  readonly attempts: number;
  readonly target: { endpoint: string; p256dh: string; auth: string };
  readonly message: PushMessage;
}

interface Claimed {
  id: string;
  alert_id: string;
  subscription_id: string | null;
  attempts: number;
}

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);
const userActor = (actor: Actor) => ({
  type: 'user' as const,
  id: actor.userId,
  label: actor.username,
});
const SYSTEM = { type: 'system' as const, label: 'worker' };

const invalid = (detail: string) => new AppError('invalid_subscription', detail);

function render(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/**
 * Notification management (docs/modules/NOT/design.md): subscriptions, alerts made from the
 * server-side overrun scan, and delivery with retries. The database is the queue: every step reads
 * its own work from tables, so a restart or a second worker loses and duplicates nothing.
 */
export class NotificationService {
  private readonly testSends = new Map<string, number[]>();

  constructor(private readonly deps: NotificationServiceDeps) {}

  get publicKey(): string | null {
    return this.deps.publicKey ?? null;
  }

  // ----- subscriptions --------------------------------------------------------------------

  async subscribe(
    ctx: TxContext,
    actor: Actor,
    input: { endpoint: string; keys: { p256dh: string; auth: string } },
    label: string,
  ): Promise<SubscriptionView> {
    if (!endpointAllowed(input.endpoint, this.deps.policy)) {
      throw invalid('This browser’s push address is not one we can send to.');
    }
    if (!BASE64URL_P256DH.test(input.keys.p256dh) || !BASE64URL_AUTH.test(input.keys.auth)) {
      throw invalid('The browser sent malformed push keys.');
    }
    const active = await ctx.trx
      .selectFrom('push_subscription')
      .select(({ fn }) => fn.countAll<string>().as('n'))
      .where('user_id', '=', actor.userId)
      .where('status', '=', 'active')
      .where('endpoint', '<>', input.endpoint)
      .executeTakeFirstOrThrow();
    if (Number(active.n) >= MAX_ACTIVE_PER_USER) {
      throw invalid(`At most ${MAX_ACTIVE_PER_USER} browsers can receive alerts per person.`);
    }
    const shortLabel = label.slice(0, 80);
    // The same browser signing in as someone else re-binds to them instead of duplicating (ADR-0008).
    const row = await ctx.trx
      .insertInto('push_subscription')
      .values({
        user_id: actor.userId,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        label: shortLabel,
        status: 'active',
        created_at: ctx.now,
        last_success_at: null,
        last_failure_at: null,
      })
      .onConflict((oc) =>
        oc.column('endpoint').doUpdateSet({
          user_id: actor.userId,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          label: shortLabel,
          status: 'active',
        }),
      )
      .returningAll()
      .executeTakeFirstOrThrow();
    await record(ctx, {
      action: 'push.subscribed',
      targetType: 'push_subscription',
      targetId: row.id,
      after: { label: row.label },
      actor: userActor(actor),
    });
    return toSubscriptionView(row);
  }

  async unsubscribe(ctx: TxContext, actor: Actor, id: string): Promise<void> {
    const row = await ctx.trx
      .selectFrom('push_subscription')
      .select(['id', 'label'])
      .where('id', '=', id)
      .where('user_id', '=', actor.userId)
      .executeTakeFirst();
    if (!row) throw new AppError('not_found', 'That browser is not subscribed.');
    await this.removeSubscription(ctx, actor, row.id, row.label);
  }

  /** Used at sign-out: the browser sends its own endpoint, so it stops receiving this person's alerts. */
  async unsubscribeEndpoint(ctx: TxContext, actor: Actor, endpoint: string): Promise<void> {
    const row = await ctx.trx
      .selectFrom('push_subscription')
      .select(['id', 'label'])
      .where('endpoint', '=', endpoint)
      .where('user_id', '=', actor.userId)
      .executeTakeFirst();
    if (row) await this.removeSubscription(ctx, actor, row.id, row.label);
  }

  private async removeSubscription(ctx: TxContext, actor: Actor, id: string, label: string) {
    await this.cancelDeliveries(ctx.trx, { subscriptionId: id });
    await ctx.trx.deleteFrom('push_subscription').where('id', '=', id).execute();
    await record(ctx, {
      action: 'push.unsubscribed',
      targetType: 'push_subscription',
      targetId: id,
      after: { label },
      actor: userActor(actor),
    });
  }

  async listMine(userId: string): Promise<SubscriptionView[]> {
    const rows = await this.deps.db
      .selectFrom('push_subscription')
      .selectAll()
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .execute();
    return rows.map(toSubscriptionView);
  }

  lifecycleHandler(): UserLifecycleHandler {
    return {
      onDeactivated: async (trx, userId) => {
        await this.cancelDeliveries(trx, { userId });
        await trx.deleteFrom('push_subscription').where('user_id', '=', userId).execute();
      },
    };
  }

  /** Cancels deliveries not yet sent and brings the affected alerts' states up to date. */
  private async cancelDeliveries(
    trx: Transaction<Database>,
    which: { subscriptionId: string } | { userId: string },
  ): Promise<void> {
    let query = trx
      .updateTable('alert_delivery')
      .set({ state: 'cancelled', lease_until: null })
      .where('state', 'in', ['pending', 'sending']);
    query =
      'subscriptionId' in which
        ? query.where('subscription_id', '=', which.subscriptionId)
        : query.where('user_id', '=', which.userId);
    const touched = await query.returning('alert_id').execute();
    for (const alertId of new Set(touched.map((t) => t.alert_id))) {
      await this.recomputeState(trx, alertId);
    }
  }

  // ----- the worker pipeline --------------------------------------------------------------

  /** One worker tick: create alerts, drop stale ones, send what is due, record the outcomes. */
  async tick(uow: UnitOfWork): Promise<void> {
    await uow.run((ctx) => this.createAlerts(ctx));
    await uow.run((ctx) => this.resolveAlerts(ctx));
    const claimed = await uow.run((ctx) => this.claim(ctx));
    if (claimed.length === 0) return;
    const planned = await uow.run((ctx) => this.plan(ctx, claimed));
    const results: { planned: Planned; result: Result }[] = [];
    for (let i = 0; i < planned.length; i += SEND_CONCURRENCY) {
      const batch = planned.slice(i, i + SEND_CONCURRENCY);
      const sent = await Promise.all(
        batch.map(async (p) => ({ planned: p, result: await this.send(p) })),
      );
      results.push(...sent);
    }
    if (results.length > 0) await uow.run((ctx) => this.recordOutcomes(ctx, results));
  }

  /** Step 1: an alert for every open visit that has run past its effective end (once per end). */
  async createAlerts(ctx: TxContext): Promise<number> {
    const due = await this.deps.time.scanOverruns(ctx.now);
    if (due.length === 0) return 0;
    const activeIds = new Set((await this.deps.auth.listActiveUsers()).map((u) => u.id));
    const subscriptions = (
      await ctx.trx
        .selectFrom('push_subscription')
        .select(['id', 'user_id'])
        .where('status', '=', 'active')
        .execute()
    ).filter((s) => activeIds.has(s.user_id));
    let created = 0;
    for (const item of due) {
      const assignedActive = item.assignedTaId !== null && activeIds.has(item.assignedTaId);
      const mine = assignedActive
        ? subscriptions.filter((s) => s.user_id === item.assignedTaId)
        : [];
      const mode = mine.length > 0 ? 'assigned' : item.assignedTaId ? 'fallback' : 'all';
      const recipients = mine.length > 0 ? mine : subscriptions;
      const inserted = await ctx.trx
        .insertInto('alert')
        .values({
          interview_id: item.interviewId,
          visit_id: item.visitId,
          effective_end: new Date(item.effectiveEnd),
          state: recipients.length > 0 ? 'pending' : 'no_subscribers',
          recipient_mode: mode,
          created_at: ctx.now,
          resolved_at: null,
          acknowledged_by: null,
          acknowledged_at: null,
        })
        .onConflict((oc) => oc.columns(['visit_id', 'effective_end']).doNothing())
        .returning('id')
        .executeTakeFirst();
      if (!inserted) continue;
      created += 1;
      if (recipients.length > 0) {
        await ctx.trx
          .insertInto('alert_delivery')
          .values(
            recipients.map((s) => ({
              alert_id: inserted.id,
              subscription_id: s.id,
              user_id: s.user_id,
              state: 'pending',
              attempts: 0,
              next_attempt_at: ctx.now,
              lease_until: null,
              last_status: null,
              last_error: null,
              sent_at: null,
              created_at: ctx.now,
            })),
          )
          .execute();
      }
      await record(ctx, {
        action: 'alert.created',
        targetType: 'alert',
        targetId: inserted.id,
        after: { interviewId: item.interviewId, mode, recipients: recipients.length },
        actor: SYSTEM,
      });
    }
    return created;
  }

  /** Step 2: an alert stops mattering once the visit closed, the end moved or the interview changed. */
  async resolveAlerts(ctx: TxContext): Promise<void> {
    const open = await ctx.trx
      .selectFrom('alert')
      .selectAll()
      .where('resolved_at', 'is', null)
      .execute();
    if (open.length === 0) return;
    const ids = [...new Set(open.map((a) => a.interview_id))];
    const [interviews, visits] = await Promise.all([
      this.deps.interviews.getMany(ids),
      this.deps.visits.visitsFor(ids),
    ]);
    const byId = new Map(interviews.map((i) => [i.id, i]));
    for (const alert of open) {
      if (this.isStale(alert, byId.get(alert.interview_id), visits.get(alert.interview_id))) {
        await this.resolve(ctx.trx, alert.id, ctx.now);
      }
    }
  }

  private isStale(
    alert: { visit_id: string; effective_end: Date },
    interview: { status: string; effectiveEnd: string } | undefined,
    visit: { id: string; checkedOutAt: string | null; voidedAt: string | null } | undefined,
  ): boolean {
    if (!interview || interview.status !== 'scheduled') return true;
    if (!visit || visit.id !== alert.visit_id || visit.checkedOutAt || visit.voidedAt) return true;
    return Date.parse(interview.effectiveEnd) !== alert.effective_end.getTime();
  }

  private async resolve(trx: Transaction<Database>, alertId: string, now: Date): Promise<void> {
    await trx.updateTable('alert').set({ resolved_at: now }).where('id', '=', alertId).execute();
    await trx
      .updateTable('alert_delivery')
      .set({ state: 'cancelled', lease_until: null })
      .where('alert_id', '=', alertId)
      .where('state', 'in', ['pending', 'sending'])
      .execute();
    await this.recomputeState(trx, alertId);
  }

  private async recomputeState(trx: Transaction<Database>, alertId: string): Promise<void> {
    const rows = await trx
      .selectFrom('alert_delivery')
      .select('state')
      .where('alert_id', '=', alertId)
      .execute();
    if (rows.length === 0) return;
    const has = (...states: string[]) => rows.some((r) => states.includes(r.state));
    const state = has('pending', 'sending')
      ? 'pending'
      : has('sent')
        ? 'sent'
        : has('failed', 'gone')
          ? 'failed'
          : 'suppressed';
    await trx.updateTable('alert').set({ state }).where('id', '=', alertId).execute();
  }

  /** Step 3: take due deliveries; a lease that ran out means that worker died mid-send. */
  private async claim(ctx: TxContext): Promise<Claimed[]> {
    const lease = new Date(ctx.now.getTime() + LEASE_SECONDS * 1000);
    const result = await sql<Claimed>`
      UPDATE alert_delivery SET state = 'sending', lease_until = ${lease}
      WHERE id IN (
        SELECT id FROM alert_delivery
        WHERE (state = 'pending' AND next_attempt_at <= ${ctx.now})
           OR (state = 'sending' AND lease_until < ${ctx.now})
        ORDER BY next_attempt_at
        LIMIT ${CLAIM_LIMIT}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, alert_id, subscription_id, attempts
    `.execute(ctx.trx);
    return result.rows;
  }

  /** Step 4: look again before sending (BR-N-02) and build the message. */
  private async plan(ctx: TxContext, claimed: Claimed[]): Promise<Planned[]> {
    const alerts = new Map(
      (
        await ctx.trx
          .selectFrom('alert')
          .selectAll()
          .where('id', 'in', [...new Set(claimed.map((c) => c.alert_id))])
          .execute()
      ).map((a) => [a.id, a]),
    );
    const interviewIds = [...new Set([...alerts.values()].map((a) => a.interview_id))];
    const [interviews, visits, interviewers] = await Promise.all([
      this.deps.interviews.getMany(interviewIds),
      this.deps.visits.visitsFor(interviewIds),
      this.deps.interviews.listInterviewers(),
    ]);
    const interviewById = new Map(interviews.map((i) => [i.id, i]));
    const candidates = await this.deps.candidates.getMany([
      ...new Set(interviews.map((i) => i.candidateId)),
    ]);
    const candidateById = new Map(candidates.map((c) => [c.id, c]));
    const interviewerName = new Map(interviewers.map((i) => [i.id, i.name]));
    const subscriptionIds = claimed.flatMap((c) => (c.subscription_id ? [c.subscription_id] : []));
    const subscriptions = new Map(
      (subscriptionIds.length
        ? await ctx.trx
            .selectFrom('push_subscription')
            .selectAll()
            .where('id', 'in', subscriptionIds)
            .execute()
        : []
      ).map((s) => [s.id, s]),
    );
    const [titleTemplate, bodyTemplate, timeZone] = await Promise.all([
      this.deps.settings.get('push_title_template'),
      this.deps.settings.get('push_body_template'),
      this.deps.settings.get('office_time_zone'),
    ]);

    const planned: Planned[] = [];
    const touched = new Set<string>();
    for (const delivery of claimed) {
      const alert = alerts.get(delivery.alert_id);
      if (!alert) continue;
      const interview = interviewById.get(alert.interview_id);
      if (this.isStale(alert, interview, visits.get(alert.interview_id))) {
        await this.resolve(ctx.trx, alert.id, ctx.now);
        continue;
      }
      const subscription = delivery.subscription_id
        ? subscriptions.get(delivery.subscription_id)
        : undefined;
      if (!subscription || subscription.status !== 'active' || !interview) {
        await ctx.trx
          .updateTable('alert_delivery')
          .set({ state: 'cancelled', lease_until: null })
          .where('id', '=', delivery.id)
          .execute();
        touched.add(alert.id);
        continue;
      }
      const candidate = candidateById.get(interview.candidateId);
      const values = {
        firstName: candidate?.fullName.trim().split(/\s+/)[0] ?? 'A candidate',
        interviewer: interviewerName.get(interview.interviewerId) ?? 'the interviewer',
        minutesOver: String(minutesOver(interview.effectiveEnd, ctx.now)),
        time: new Intl.DateTimeFormat('en-GB', {
          timeZone,
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(interview.effectiveEnd)),
      };
      planned.push({
        deliveryId: delivery.id,
        alertId: alert.id,
        subscriptionId: subscription.id,
        attempts: delivery.attempts,
        target: {
          endpoint: subscription.endpoint,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
        message: {
          title: render(titleTemplate, values),
          body: render(bodyTemplate, values),
          tag: `alert-${alert.id}`,
          url: `/interviews/${interview.id}?ack=${alert.id}`,
          alertId: alert.id,
        },
      });
    }
    for (const alertId of touched) await this.recomputeState(ctx.trx, alertId);
    return planned;
  }

  /** Step 5: the push itself, outside any transaction. */
  private async send(planned: Planned): Promise<Result> {
    if (!this.deps.sender) return { kind: 'not_configured' };
    if (!endpointAllowed(planned.target.endpoint, this.deps.policy)) return { kind: 'blocked' };
    const outcome = await this.deps.sender.send(planned.target, planned.message, {
      topic: topicFor(planned.alertId),
      ttl: PUSH_TTL_SECONDS,
    });
    return { kind: 'outcome', outcome };
  }

  /** Step 6: sent, gone, retry later or failed; then bring each alert's state up to date. */
  private async recordOutcomes(
    ctx: TxContext,
    results: { planned: Planned; result: Result }[],
  ): Promise<void> {
    const alertIds = new Set<string>();
    for (const { planned, result } of results) {
      alertIds.add(planned.alertId);
      const attempts = planned.attempts + 1;
      const base = { attempts, lease_until: null };
      const delivery = () =>
        ctx.trx.updateTable('alert_delivery').where('id', '=', planned.deliveryId);
      const subscription = () =>
        ctx.trx.updateTable('push_subscription').where('id', '=', planned.subscriptionId);
      if (result.kind === 'not_configured' || result.kind === 'blocked') {
        await delivery()
          .set({
            ...base,
            state: 'failed',
            last_error: result.kind === 'blocked' ? 'endpoint_not_allowed' : 'not_configured',
          })
          .execute();
        continue;
      }
      const { outcome } = result;
      if (outcome.kind === 'sent') {
        await delivery()
          .set({ ...base, state: 'sent', last_status: 201, last_error: null, sent_at: ctx.now })
          .execute();
        await subscription().set({ last_success_at: ctx.now }).execute();
      } else if (outcome.kind === 'gone') {
        await delivery()
          .set({ ...base, state: 'gone', last_status: 410, last_error: 'gone' })
          .execute();
        await subscription().set({ status: 'expired', last_failure_at: ctx.now }).execute();
      } else if (outcome.kind === 'retry') {
        const waitSeconds = Math.max(
          (RETRY_MINUTES[attempts - 1] ?? RETRY_MINUTES[RETRY_MINUTES.length - 1]!) * 60,
          outcome.retryAfterSeconds ?? 0,
        );
        await delivery()
          .set(
            attempts < MAX_ATTEMPTS
              ? {
                  ...base,
                  state: 'pending',
                  next_attempt_at: new Date(ctx.now.getTime() + waitSeconds * 1000),
                  last_error: 'push_unavailable',
                }
              : { ...base, state: 'failed', last_error: 'push_unavailable' },
          )
          .execute();
        await subscription().set({ last_failure_at: ctx.now }).execute();
      } else {
        await delivery()
          .set({ ...base, state: 'failed', last_status: outcome.status, last_error: 'rejected' })
          .execute();
        await subscription().set({ last_failure_at: ctx.now }).execute();
      }
    }
    for (const alertId of alertIds) await this.recomputeState(ctx.trx, alertId);
  }

  // ----- reading and acknowledging --------------------------------------------------------

  /** Alerts that nobody has acknowledged and that still matter (FR-NOT-08). */
  async listOpenAlerts(): Promise<OpenAlertView[]> {
    const alerts = await this.deps.db
      .selectFrom('alert')
      .selectAll()
      .where('acknowledged_at', 'is', null)
      .where('resolved_at', 'is', null)
      .where('state', '<>', 'suppressed')
      .orderBy('created_at')
      .execute();
    if (alerts.length === 0) return [];
    const counts = await this.deps.db
      .selectFrom('alert_delivery')
      .select(['alert_id', 'state', ({ fn }) => fn.countAll<string>().as('n')])
      .where(
        'alert_id',
        'in',
        alerts.map((a) => a.id),
      )
      .groupBy(['alert_id', 'state'])
      .execute();
    return alerts.map((a) => {
      const mine = counts.filter((c) => c.alert_id === a.id);
      const count = (...states: string[]) =>
        mine.filter((c) => states.includes(c.state)).reduce((sum, c) => sum + Number(c.n), 0);
      return {
        id: a.id,
        interviewId: a.interview_id,
        visitId: a.visit_id,
        state: a.state,
        recipientMode: a.recipient_mode,
        effectiveEnd: a.effective_end.toISOString(),
        createdAt: a.created_at.toISOString(),
        deliveries: {
          sent: count('sent'),
          failed: count('failed', 'gone'),
          pending: count('pending', 'sending'),
        },
      };
    });
  }

  /** Retention: the alerts of interviews being deleted, with their deliveries (retention role). */
  async purge(retentionDb: Db, interviewIds: readonly string[]): Promise<{ deleted: number }> {
    if (interviewIds.length === 0) return { deleted: 0 };
    return retentionDb.transaction().execute(async (trx) => {
      const alerts = (
        await trx
          .selectFrom('alert')
          .select('id')
          .where('interview_id', 'in', [...interviewIds])
          .execute()
      ).map((a) => a.id);
      if (alerts.length === 0) return { deleted: 0 };
      await trx.deleteFrom('alert_delivery').where('alert_id', 'in', alerts).execute();
      const result = await trx.deleteFrom('alert').where('id', 'in', alerts).executeTakeFirst();
      return { deleted: Number(result.numDeletedRows) };
    });
  }

  /** The latest alert of each interview, for the dashboard rows (FR-NOT-12). */
  async alertStatesFor(
    interviewIds: readonly string[],
  ): Promise<Map<string, { state: string; recipientMode: string; acknowledged: boolean }>> {
    if (interviewIds.length === 0) return new Map();
    const rows = await this.deps.db
      .selectFrom('alert')
      .select(['interview_id', 'state', 'recipient_mode', 'acknowledged_at'])
      .where('interview_id', 'in', [...interviewIds])
      .orderBy('created_at')
      .execute();
    // Ordered oldest first, so the last row of each interview wins.
    return new Map(
      rows.map((r) => [
        r.interview_id,
        {
          state: r.state,
          recipientMode: r.recipient_mode,
          acknowledged: r.acknowledged_at !== null,
        },
      ]),
    );
  }

  /** The first acknowledgement wins; later ones change nothing. */
  async acknowledge(ctx: TxContext, actor: Actor, alertId: string): Promise<void> {
    const row = await ctx.trx
      .selectFrom('alert')
      .select(['id', 'interview_id', 'acknowledged_at'])
      .where('id', '=', alertId)
      .executeTakeFirst();
    if (!row) throw new AppError('not_found', 'That alert does not exist.');
    if (row.acknowledged_at) return;
    await ctx.trx
      .updateTable('alert')
      .set({ acknowledged_by: actor.userId, acknowledged_at: ctx.now })
      .where('id', '=', alertId)
      .where('acknowledged_at', 'is', null)
      .execute();
    await record(ctx, {
      action: 'alert.acknowledged',
      targetType: 'alert',
      targetId: alertId,
      after: { interviewId: row.interview_id },
      actor: userActor(actor),
    });
  }

  // ----- test notification ----------------------------------------------------------------

  /** Sends a test message to the caller's own browsers so they can see alerts work (FR-NOT-13). */
  async sendTest(uow: UnitOfWork, actor: Actor): Promise<TestResult[]> {
    const nowMs = Date.now();
    const recent = (this.testSends.get(actor.userId) ?? []).filter((t) => nowMs - t < 60_000);
    if (recent.length >= TEST_LIMIT_PER_MINUTE) {
      throw new AppError('rate_limited', 'Wait a minute before sending another test.');
    }
    this.testSends.set(actor.userId, [...recent, nowMs]);
    const sender = this.deps.sender;
    if (!sender) throw new AppError('not_ready', 'Alerts are not set up on this server yet.');
    const subscriptions = await this.deps.db
      .selectFrom('push_subscription')
      .selectAll()
      .where('user_id', '=', actor.userId)
      .where('status', '=', 'active')
      .execute();
    const results: TestResult[] = [];
    for (const s of subscriptions) {
      const alertId = randomUUID();
      const outcome: PushOutcome = endpointAllowed(s.endpoint, this.deps.policy)
        ? await sender.send(
            { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth },
            {
              title: 'Test notification',
              body: 'Alerts are working on this browser.',
              tag: 'test',
              url: '/',
              alertId,
            },
            { topic: topicFor(alertId), ttl: PUSH_TTL_SECONDS },
          )
        : { kind: 'fatal', status: 0 };
      results.push({
        subscriptionId: s.id,
        label: s.label,
        outcome: outcome.kind === 'sent' ? 'sent' : outcome.kind === 'gone' ? 'gone' : 'failed',
      });
    }
    await uow.run(async (ctx) => {
      for (const r of results.filter((x) => x.outcome === 'gone')) {
        await ctx.trx
          .updateTable('push_subscription')
          .set({ status: 'expired', last_failure_at: ctx.now })
          .where('id', '=', r.subscriptionId)
          .execute();
      }
      await record(ctx, {
        action: 'push.test_sent',
        targetType: 'user',
        targetId: actor.userId,
        after: {
          browsers: results.length,
          sent: results.filter((r) => r.outcome === 'sent').length,
        },
        actor: userActor(actor),
      });
    });
    return results;
  }
}

function toSubscriptionView(row: {
  id: string;
  label: string;
  status: string;
  created_at: Date;
  last_success_at: Date | null;
  last_failure_at: Date | null;
}): SubscriptionView {
  return {
    id: row.id,
    label: row.label,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    lastSuccessAt: iso(row.last_success_at),
    lastFailureAt: iso(row.last_failure_at),
  };
}
