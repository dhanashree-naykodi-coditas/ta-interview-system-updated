import { sql } from 'kysely';
import type {
  DashboardAlertBanner,
  DashboardDay,
  DashboardDayQuery,
  DashboardRow,
  DashboardStatus,
} from '@ta/contracts';
import type { Db } from '../../../platform/db.js';
import type { CandidateService } from '../../cand/index.js';
import type { ExtensionService } from '../../ext/index.js';
import type { InterviewService } from '../../int/index.js';
import type { NotificationService } from '../../not/index.js';
import type { SettingsService } from '../../set/index.js';
import { minutesOver, overrunOf } from '../../time/index.js';
import type { VisitService } from '../../vis/index.js';

const MAX_ROWS = 500;

export interface DashboardServiceDeps {
  readonly db: Db;
  readonly interviews: InterviewService;
  readonly candidates: CandidateService;
  readonly visits: VisitService;
  readonly extensions: ExtensionService;
  readonly notifications: NotificationService;
  readonly settings: SettingsService;
}

/** Today's date in the office time zone, as YYYY-MM-DD. */
function dayIn(zone: string, at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * The day view (docs/modules/DASH/design.md). It owns no table and holds no business rule: statuses
 * and flags come from VIS and TIME, the number of extensions from EXT, alerts from NOT, and
 * `actions` mirror the checks the write endpoints run (those still re-validate).
 */
export class DashboardService {
  constructor(private readonly deps: DashboardServiceDeps) {}

  async day(userId: string, query: DashboardDayQuery, nowOverride?: Date): Promise<DashboardDay> {
    const { db, interviews, candidates, visits, extensions, notifications, settings } = this.deps;
    const now =
      nowOverride ?? (await sql<{ now: Date }>`SELECT now() AS now`.execute(db)).rows[0]!.now;
    const [zone, lateFlagMinutes] = await Promise.all([
      settings.get('office_time_zone'),
      settings.get('late_flag_minutes'),
    ]);
    const date = query.date ?? dayIn(zone, now);
    const list = await interviews.listForDay(date, zone, {
      ...(query.interviewerId ? { interviewerId: query.interviewerId } : {}),
    });
    const ids = list.map((i) => i.id);
    const [people, interviewers, visitByInterview, usage, alertStates, openAlerts, mine] =
      await Promise.all([
        candidates.getMany([...new Set(list.map((i) => i.candidateId))]),
        interviews.listInterviewers(),
        visits.visitsFor(ids),
        extensions.usedFor(ids),
        notifications.alertStatesFor(ids),
        notifications.listOpenAlerts(),
        notifications.listMine(userId),
      ]);
    const personById = new Map(people.map((c) => [c.id, c]));
    const interviewerById = new Map(interviewers.map((i) => [i.id, i]));

    const all: DashboardRow[] = list.map((interview) => {
      const visit = visitByInterview.get(interview.id) ?? null;
      const person = personById.get(interview.candidateId);
      const interviewer = interviewerById.get(interview.interviewerId);
      const used = usage.get(interview.id) ?? { used: 0, remaining: 2 };
      const scheduled = interview.status === 'scheduled';
      const status: DashboardStatus =
        interview.status === 'cancelled'
          ? 'Cancelled'
          : interview.status === 'rescheduled'
            ? 'Rescheduled'
            : !visit
              ? 'Expected'
              : visit.checkedOutAt
                ? 'OUT'
                : 'IN';
      const isIn = status === 'IN';
      const { overrun, minutesOver: over } = overrunOf(interview.effectiveEnd, visit, now);
      const alert = alertStates.get(interview.id);
      return {
        interviewId: interview.id,
        candidate: {
          id: interview.candidateId,
          name: person?.fullName ?? 'Unknown candidate',
          email: person?.email ?? null,
          phone: person?.phone ?? null,
        },
        interviewer: {
          id: interview.interviewerId,
          name: interviewer?.name ?? 'Unknown interviewer',
        },
        start: interview.start,
        scheduledEnd: new Date(
          Date.parse(interview.start) + interview.durationMinutes * 60_000,
        ).toISOString(),
        effectiveEnd: interview.effectiveEnd,
        durationMinutes: interview.durationMinutes,
        status,
        visit: visit
          ? { id: visit.id, checkedInAt: visit.checkedInAt, checkedOutAt: visit.checkedOutAt }
          : null,
        extensionsUsed: used.used,
        extensionsRemaining: used.remaining,
        flags: {
          overrun,
          minutesOver: over,
          late: visit !== null && visit.lateMinutes > lateFlagMinutes,
          noCheckIn:
            scheduled &&
            !visit &&
            now.getTime() > Date.parse(interview.start) + lateFlagMinutes * 60_000,
        },
        alert: alert ? { state: alert.state, acknowledged: alert.acknowledged } : null,
        actions: {
          checkIn: scheduled && status === 'Expected',
          extend: isIn && used.used < 2,
          checkOut: isIn,
          cancel: scheduled && !visit,
        },
      };
    });

    // Summary counts ignore the status filter but respect the interviewer filter (FR-DASH-07).
    const count = (s: DashboardStatus) => all.filter((r) => r.status === s).length;
    const summary = {
      expected: count('Expected'),
      in: count('IN'),
      out: count('OUT'),
      overrun: all.filter((r) => r.flags.overrun).length,
      cancelled: count('Cancelled'),
      rescheduled: count('Rescheduled'),
    };
    const wanted = query.status ?? 'active';
    const keep = (r: DashboardRow) =>
      wanted === 'all'
        ? true
        : wanted === 'active'
          ? r.status === 'Expected' || r.status === 'IN' || r.status === 'OUT'
          : r.status.toLowerCase() === wanted;
    const shown = all.filter(keep);

    // Open alerts may belong to another day, so their names are read separately.
    const alertInterviews = await interviews.getMany([
      ...new Set(openAlerts.map((a) => a.interviewId)),
    ]);
    const alertById = new Map(alertInterviews.map((i) => [i.id, i]));
    const alertPeople = await candidates.getMany([
      ...new Set(alertInterviews.map((i) => i.candidateId)),
    ]);
    const alertPersonById = new Map(alertPeople.map((c) => [c.id, c]));
    const openAlertBanners: DashboardAlertBanner[] = openAlerts.flatMap((a) => {
      const interview = alertById.get(a.interviewId);
      if (!interview) return [];
      return [
        {
          alertId: a.id,
          interviewId: a.interviewId,
          candidateName:
            alertPersonById.get(interview.candidateId)?.fullName ?? 'Unknown candidate',
          interviewer: interviewerById.get(interview.interviewerId)?.name ?? 'Unknown interviewer',
          minutesOver: minutesOver(interview.effectiveEnd, now),
          state: a.state,
          recipientMode: a.recipientMode,
        },
      ];
    });

    return {
      date,
      serverNow: now.toISOString(),
      zone,
      summary,
      rows: shown.slice(0, MAX_ROWS),
      truncated: shown.length > MAX_ROWS,
      banners: {
        openAlerts: openAlertBanners,
        myPushActive: mine.some((s) => s.status === 'active'),
      },
    };
  }
}
