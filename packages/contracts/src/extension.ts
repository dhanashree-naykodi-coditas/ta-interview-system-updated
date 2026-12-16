import { z } from 'zod';
import { INTERVIEW_OVERLAP_WARNING } from './interview.js';

/** One action grants one 15-minute extension; there is no length to choose (BR-E-01). */
export const extensionGrantSchema = z.strictObject({
  reason: z.string().trim().max(200).optional(),
  confirm: z.array(z.literal(INTERVIEW_OVERLAP_WARNING)).max(1).optional(),
});
export type ExtensionGrantInput = z.infer<typeof extensionGrantSchema>;

export interface ExtensionResult {
  readonly interviewId: string;
  readonly effectiveEnd: string;
  readonly extensionsUsed: number;
  readonly extensionsRemaining: number;
}
