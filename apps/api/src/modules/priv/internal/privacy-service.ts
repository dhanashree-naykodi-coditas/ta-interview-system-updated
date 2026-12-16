import type { CandidateView, InterviewView, VisitView } from '@ta/contracts';
import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import type { UnitOfWork } from '../../../platform/unit-of-work.js';
import { record, scrubPersonalValues } from '../../aud/index.js';
import type { CandidateService } from '../../cand/index.js';
import type { PhotoService } from '../../chk/index.js';
import type { ExtensionService } from '../../ext/index.js';
import type { InterviewService } from '../../int/index.js';
import type { VisitService } from '../../vis/index.js';

export interface PrivacyServiceDeps {
  readonly db: Db;
  readonly retentionDb: Db;
  readonly uow: UnitOfWork;
  readonly candidates: CandidateService;
  readonly interviews: InterviewService;
  readonly visits: VisitService;
  readonly extensions: ExtensionService;
  readonly photos: PhotoService;
}

export interface OperatorRef {
  readonly type: 'operator';
  readonly id: string;
  readonly label: string;
}

export interface ErasureSummary {
  readonly dryRun: boolean;
  readonly alreadyErased: boolean;
  readonly candidatesErased: number;
  readonly photosDeleted: number;
  readonly interviewsScrubbed: number;
  readonly auditRowsScrubbed: number;
}

export interface AccessExport {
  readonly candidate: CandidateView;
  readonly interviews: ReadonlyArray<
    Pick<
      InterviewView,
      | 'id'
      | 'start'
      | 'durationMinutes'
      | 'effectiveEnd'
      | 'status'
      | 'round'
      | 'location'
      | 'notes'
    > & {
      readonly interviewer: string;
      readonly extensionsUsed: number;
      readonly visit: {
        readonly checkedInAt: string;
        readonly checkedOutAt: string | null;
        readonly lateMinutes: number;
        readonly voided: boolean;
        readonly hasPhoto: boolean;
      } | null;
    }
  >;
}

const MAX_INTERVIEWS = 200;

/**
 * Erasure and access export, run only from the operator tool (FR-PRIV-04, DEC-42). Neither is an
 * API route. Each owning module does its own part; this service only orders them and records the
 * result with the operator as the actor.
 */
export class PrivacyService {
  constructor(private readonly deps: PrivacyServiceDeps) {}

  async erase(
    operator: OperatorRef,
    input: { candidateId: string; reason: string; dryRun?: boolean },
  ): Promise<ErasureSummary> {
    const { db, retentionDb, uow, candidates, interviews, visits, photos } = this.deps;
    const dryRun = input.dryRun === true;
    const main = await candidates.get(input.candidateId);
    if (!main) throw new AppError('not_found', 'There is no such candidate.');

    // The candidate and every record merged into it (a merged duplicate still holds contacts).
    const mergedIds = await candidates.listMergedInto(main.id);
    const family = [main.id, ...mergedIds];
    const toErase = (main.anonymised ? [] : [main.id]).concat(mergedIds);

    for (const id of toErase) {
      if (await visits.hasOpenVisit(db, id)) {
        throw new AppError(
          'candidate_has_open_visit',
          'This candidate is still checked in. Check them out first, then run the erasure again.',
        );
      }
    }

    const allInterviews: InterviewView[] = [];
    for (const id of family) {
      allInterviews.push(...(await interviews.list({ candidateId: id, limit: MAX_INTERVIEWS })));
    }
    const visitIds: string[] = [];
    for (const id of family) visitIds.push(...(await visits.visitIdsForCandidate(db, id)));

    if (dryRun) {
      return {
        dryRun: true,
        alreadyErased: main.anonymised && mergedIds.length === 0,
        candidatesErased: toErase.length,
        photosDeleted: (await photos.existsFor(visitIds)).size,
        interviewsScrubbed: allInterviews.filter((i) => i.notes !== null).length,
        auditRowsScrubbed: 0,
      };
    }

    let photosDeleted = 0;
    let interviewsScrubbed = 0;
    if (toErase.length > 0) {
      const actor = { type: 'operator' as const, id: operator.id, label: operator.label };
      await uow.run(async (ctx) => {
        for (const id of toErase) {
          for (const visitId of await visits.visitIdsForCandidate(ctx.trx, id)) {
            if (await photos.deletePhoto(ctx, actor, visitId, input.reason)) photosDeleted += 1;
          }
          interviewsScrubbed += await interviews.scrubNotes(ctx.trx, id);
          await candidates.anonymise(ctx, id);
        }
        // Counts only: nothing here may name the person (the reason is the operator's own words).
        await record(ctx, {
          action: 'candidate.erased',
          targetType: 'candidate',
          targetId: main.id,
          after: { candidatesErased: toErase.length, photosDeleted, interviewsScrubbed },
          reason: input.reason,
          actor,
        });
      });
    }

    // The audit trail keeps its rows (who did what, when) but loses the personal values. This is
    // idempotent, so running the command again completes a scrub that was interrupted.
    let auditRowsScrubbed = 0;
    const targets: Array<[string, string]> = [
      ...family.map((id): [string, string] => ['candidate', id]),
      ...allInterviews.map((i): [string, string] => ['interview', i.id]),
      ...visitIds.map((id): [string, string] => ['visit', id]),
    ];
    for (const [type, id] of targets) {
      auditRowsScrubbed += await scrubPersonalValues(retentionDb, type, id);
    }

    return {
      dryRun: false,
      alreadyErased: toErase.length === 0,
      candidatesErased: toErase.length,
      photosDeleted,
      interviewsScrubbed,
      auditRowsScrubbed,
    };
  }

  /** Everything held about one candidate, for an access request. Photo bytes are never included. */
  async exportCandidate(candidateId: string): Promise<AccessExport> {
    const { candidates, interviews, visits, extensions, photos } = this.deps;
    const candidate = await candidates.get(candidateId);
    if (!candidate) throw new AppError('not_found', 'There is no such candidate.');
    const list = await interviews.list({ candidateId, limit: MAX_INTERVIEWS });
    const ids = list.map((i) => i.id);
    const [people, visitByInterview, usage] = await Promise.all([
      interviews.listInterviewers(),
      visits.visitsFor(ids),
      extensions.usedFor(ids),
    ]);
    const withPhoto = await photos.existsFor(
      [...visitByInterview.values()].map((v: VisitView) => v.id),
    );
    const interviewerName = new Map(people.map((p) => [p.id, p.name]));
    return {
      candidate,
      interviews: list.map((i) => {
        const visit = visitByInterview.get(i.id) ?? null;
        return {
          id: i.id,
          start: i.start,
          durationMinutes: i.durationMinutes,
          effectiveEnd: i.effectiveEnd,
          status: i.status,
          round: i.round,
          location: i.location,
          notes: i.notes,
          interviewer: interviewerName.get(i.interviewerId) ?? 'Unknown interviewer',
          extensionsUsed: usage.get(i.id)?.used ?? 0,
          visit: visit
            ? {
                checkedInAt: visit.checkedInAt,
                checkedOutAt: visit.checkedOutAt,
                lateMinutes: visit.lateMinutes,
                voided: visit.voidedAt !== null,
                hasPhoto: withPhoto.has(visit.id),
              }
            : null,
        };
      }),
    };
  }
}
