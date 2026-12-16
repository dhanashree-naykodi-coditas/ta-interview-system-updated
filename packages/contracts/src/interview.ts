import { z } from 'zod';

/** The warning a booking can raise; acknowledged by sending it back in `confirm`. */
export const INTERVIEW_OVERLAP_WARNING = 'interview_overlap' as const;

export const INTERVIEW_STATUSES = ['scheduled', 'cancelled', 'rescheduled'] as const;
export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

export const MIN_DURATION_MINUTES = 5;
export const MAX_DURATION_MINUTES = 480;
export const MAX_DELAY_MINUTES = 240;

// A time must say its offset (+05:30 or Z): a time without one would be read in some zone by guess.
const WITH_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;
export const offsetDateTime = z
  .string()
  .refine((value) => WITH_OFFSET.test(value) && !Number.isNaN(Date.parse(value)), {
    message: 'Use a date and time with an offset, for example 2026-12-21T10:00:00+05:30.',
  });

const reason = z.string().trim().min(3).max(500);
const confirm = z.array(z.literal(INTERVIEW_OVERLAP_WARNING)).max(1).optional();
const optionalText = (max: number) => z.string().trim().max(max).optional();

const bookingFields = {
  candidateId: z.uuid(),
  interviewerId: z.uuid(),
  /** Omitted: the person making the request. `null`: nobody. */
  assignedTaId: z.uuid().nullable().optional(),
  start: offsetDateTime,
  durationMinutes: z.number().int().min(MIN_DURATION_MINUTES).max(MAX_DURATION_MINUTES),
  round: optionalText(100),
  location: optionalText(100),
  notes: optionalText(1000),
};

export const interviewCreateSchema = z.strictObject({
  ...bookingFields,
  /** Needed only when the start is in the past (BR-I-07). */
  reason: reason.optional(),
  confirm,
});
export type InterviewCreateInput = z.infer<typeof interviewCreateSchema>;

/** The dry-run check takes the same fields and writes nothing. */
export const interviewConflictsSchema = interviewCreateSchema;

export const interviewUpdateSchema = z.strictObject({
  interviewerId: z.uuid().optional(),
  assignedTaId: z.uuid().nullable().optional(),
  start: offsetDateTime.optional(),
  durationMinutes: bookingFields.durationMinutes.optional(),
  round: z.string().trim().max(100).nullable().optional(),
  location: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  reason: reason.optional(),
  version: z.number().int().min(1),
  confirm,
});
export type InterviewUpdateInput = z.infer<typeof interviewUpdateSchema>;

export const interviewCancelSchema = z.strictObject({ reason });
export const interviewRescheduleSchema = z.strictObject({
  start: offsetDateTime,
  durationMinutes: bookingFields.durationMinutes.optional(),
  reason,
  confirm,
});
export type InterviewRescheduleInput = z.infer<typeof interviewRescheduleSchema>;
export const interviewDelaySchema = z.strictObject({
  minutes: z.number().int().min(1).max(MAX_DELAY_MINUTES),
  reason,
  confirm,
});

export const interviewIdParamsSchema = z.strictObject({ id: z.uuid() });
export const interviewListQuerySchema = z.strictObject({
  candidateId: z.uuid().optional(),
  from: offsetDateTime.optional(),
  to: offsetDateTime.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const interviewerCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).optional(),
});
export const interviewerUpdateSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().max(254).nullable().optional(),
  active: z.boolean().optional(),
  version: z.number().int().min(1),
});
export type InterviewerCreateInput = z.infer<typeof interviewerCreateSchema>;
export type InterviewerUpdateInput = z.infer<typeof interviewerUpdateSchema>;
export const interviewerListQuerySchema = z.strictObject({
  active: z.enum(['true', 'false']).optional(),
});

export interface InterviewView {
  readonly id: string;
  readonly candidateId: string;
  readonly interviewerId: string;
  readonly assignedTaId: string | null;
  readonly start: string;
  readonly durationMinutes: number;
  readonly effectiveEnd: string;
  readonly status: InterviewStatus;
  readonly cancelReason: string | null;
  readonly rescheduleReason: string | null;
  readonly rescheduledFromId: string | null;
  readonly rescheduledToId: string | null;
  readonly round: string | null;
  readonly location: string | null;
  readonly notes: string | null;
  readonly pastReason: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface InterviewerView {
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  readonly active: boolean;
  readonly version: number;
}

export interface OverlapMatch {
  readonly interviewId: string;
  /** Who the two interviews share. */
  readonly with: 'interviewer' | 'candidate';
  readonly start: string;
  readonly end: string;
  readonly candidateName: string;
  readonly interviewerName: string;
}

export interface InterviewWarnings {
  readonly warnings: readonly {
    readonly code: typeof INTERVIEW_OVERLAP_WARNING;
    readonly matches: readonly OverlapMatch[];
  }[];
}

export interface RescheduleResult {
  readonly old: InterviewView;
  readonly new: InterviewView;
}

export interface InterviewerDeactivationResult extends InterviewerView {
  /** Future interviews that still name this interviewer, so the TA can reassign them. */
  readonly futureInterviews?: readonly InterviewView[];
}
