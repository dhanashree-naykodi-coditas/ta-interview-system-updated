import { z } from 'zod';

/** The one warning a candidate save can raise; the caller acknowledges it by sending it back in `confirm`. */
export const DUPLICATE_CANDIDATE_WARNING = 'possible_duplicate_candidate' as const;

export const DUPLICATE_REASONS = ['same_email', 'same_phone', 'similar_name'] as const;
export type DuplicateReason = (typeof DUPLICATE_REASONS)[number];

const confirmSchema = z.array(z.literal(DUPLICATE_CANDIDATE_WARNING)).max(1).optional();

export const candidateCreateSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(200),
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(40).optional(),
  confirm: confirmSchema,
});
export type CandidateCreateInput = z.infer<typeof candidateCreateSchema>;

/** Every field is optional; `null` clears an email or a phone. `version` is the optimistic lock. */
export const candidateUpdateSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().max(254).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  version: z.number().int().min(1),
  confirm: confirmSchema,
});
export type CandidateUpdateInput = z.infer<typeof candidateUpdateSchema>;

export const candidateMergeSchema = z.strictObject({
  intoId: z.uuid(),
  reason: z.string().trim().min(3).max(500),
});
export type CandidateMergeInput = z.infer<typeof candidateMergeSchema>;

export const candidateSearchQuerySchema = z.strictObject({
  q: z.string().max(100).default(''),
});

export const candidateIdParamsSchema = z.strictObject({ id: z.uuid() });

export interface CandidateView {
  readonly id: string;
  readonly fullName: string;
  readonly email: string | null;
  readonly phone: string | null;
  /** Set on a record that was merged into another; the screens follow it. */
  readonly mergedInto: string | null;
  readonly anonymised: boolean;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A search or duplicate-panel row: contacts are masked, the full record needs `get`. */
export interface CandidateListItem {
  readonly id: string;
  readonly name: string;
  readonly emailMasked: string | null;
  readonly phoneMasked: string | null;
}

export interface DuplicateMatch extends CandidateListItem {
  readonly reason: DuplicateReason;
}

export interface CandidateSearchResult {
  readonly items: readonly CandidateListItem[];
  /** Shown instead of results when the text is too short to search. */
  readonly hint?: string;
}

export interface CandidateMergeResult {
  readonly survivor: CandidateView;
  readonly moved: { readonly interviews: number; readonly visits: number };
}
