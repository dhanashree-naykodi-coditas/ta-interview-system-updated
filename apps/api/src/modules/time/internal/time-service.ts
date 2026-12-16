import type { InterviewService } from '../../int/index.js';
import type { VisitService } from '../../vis/index.js';
import { isDueForAlert, minutesOver } from './time-rules.js';

export interface OverrunDue {
  readonly interviewId: string;
  readonly visitId: string;
  readonly candidateId: string;
  readonly interviewerId: string;
  readonly assignedTaId: string | null;
  readonly effectiveEnd: string;
  readonly minutesOver: number;
}

export interface TimeServiceDeps {
  readonly interviews: InterviewService;
  readonly visits: VisitService;
}

/** Server-side time tracking: the worker asks which interviews are over their time (FR-TIME-03). */
export class TimeService {
  constructor(private readonly deps: TimeServiceDeps) {}

  /** Open visits whose interview has run past its effective end. `now` is the database clock. */
  async scanOverruns(now: Date): Promise<OverrunDue[]> {
    const open = await this.deps.visits.listOpen();
    if (open.length === 0) return [];
    const interviews = await this.deps.interviews.getMany(open.map((v) => v.interviewId));
    const byId = new Map(interviews.map((i) => [i.id, i]));
    const due: OverrunDue[] = [];
    for (const visit of open) {
      const interview = byId.get(visit.interviewId);
      if (!interview) continue;
      const facts = {
        status: interview.status,
        effectiveEnd: interview.effectiveEnd,
        visit: {
          checkedInAt: visit.checkedInAt,
          checkedOutAt: visit.checkedOutAt,
          voidedAt: visit.voidedAt,
        },
      };
      if (!isDueForAlert(facts, now)) continue;
      due.push({
        interviewId: interview.id,
        visitId: visit.id,
        candidateId: interview.candidateId,
        interviewerId: interview.interviewerId,
        assignedTaId: interview.assignedTaId,
        effectiveEnd: interview.effectiveEnd,
        minutesOver: minutesOver(interview.effectiveEnd, now),
      });
    }
    return due;
  }
}
