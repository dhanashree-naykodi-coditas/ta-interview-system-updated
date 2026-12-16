import { z } from 'zod';
import { offsetDateTime } from './interview.js';

export const CORRECTION_KINDS = ['check_in_time', 'check_out_time', 'reopen', 'void'] as const;
export type CorrectionKind = (typeof CORRECTION_KINDS)[number];

/** Corrections are the only way to change a visit's times (FR-OUT-02, FR-OUT-04). The reason's length is checked in VIS so the error names the field. */
export const visitCorrectionSchema = z.strictObject({
  kind: z.enum(CORRECTION_KINDS),
  reason: z.string().trim().max(500),
  checkedInAt: offsetDateTime.optional(),
  checkedOutAt: offsetDateTime.optional(),
});
export type VisitCorrectionInput = z.infer<typeof visitCorrectionSchema>;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-21.');
export const visitHistoryQuerySchema = z.strictObject({
  from: day.optional(),
  to: day.optional(),
  candidateId: z.uuid().optional(),
  interviewerId: z.uuid().optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type VisitHistoryQuery = z.infer<typeof visitHistoryQuerySchema>;

export const visitExportQuerySchema = z.strictObject({
  from: day,
  to: day,
  interviewerId: z.uuid().optional(),
});
export type VisitExportQuery = z.infer<typeof visitExportQuerySchema>;

export const MAX_EXPORT_DAYS = 366;

export interface VisitView {
  readonly id: string;
  readonly interviewId: string;
  readonly candidateId: string;
  readonly checkedInAt: string;
  readonly checkedInBy: string;
  readonly checkedOutAt: string | null;
  readonly checkedOutBy: string | null;
  readonly noticeShown: boolean;
  readonly earlyConfirmed: boolean;
  readonly lateMinutes: number;
  readonly voidedAt: string | null;
  readonly voidReason: string | null;
  readonly version: number;
}

export interface VisitCorrectionView {
  readonly id: string;
  readonly visitId: string;
  readonly kind: CorrectionKind;
  readonly reason: string;
  readonly correctedBy: string;
  readonly correctedAt: string;
}

export type VisitState = 'expected' | 'in' | 'out';

export interface VisitHistoryItem {
  readonly visitId: string;
  readonly interviewId: string;
  readonly candidateId: string;
  readonly candidateName: string;
  readonly interviewerName: string;
  readonly scheduledStart: string;
  readonly scheduledMinutes: number;
  readonly effectiveEnd: string;
  readonly checkedInAt: string;
  readonly checkedOutAt: string | null;
  /** Check-out (or now, while IN) minus check-in. */
  readonly actualMinutes: number;
  /** Minutes past the effective end at check-out (or now); 0 when not over. */
  readonly overrunMinutes: number;
  readonly extensionsUsed: number;
  readonly lateMinutes: number;
  readonly status: 'in' | 'out' | 'voided';
  readonly voidReason: string | null;
  readonly corrections: number;
}

export interface VisitHistoryPage {
  readonly items: readonly VisitHistoryItem[];
  readonly nextCursor: string | null;
}
