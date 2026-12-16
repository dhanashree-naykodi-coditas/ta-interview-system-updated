import { z } from 'zod';

/**
 * The audit action catalogue (docs/modules/AUD/design.md section 3): `<area>.<verb>` in the past
 * tense. Adding an action means adding it here, in the same change that records it.
 */
export const AUDIT_ACTIONS = [
  // AUTH
  'auth.login_succeeded',
  'auth.login_failed',
  'auth.locked',
  'auth.logout',
  'auth.password_changed',
  'user.created',
  'user.deactivated',
  'user.password_reset',
  // SET
  'setting.changed',
  // CAND
  'candidate.created',
  'candidate.updated',
  'candidate.merged',
  'candidate.erased',
  // INT
  'interviewer.created',
  'interviewer.updated',
  'interviewer.deactivated',
  'interview.created',
  'interview.updated',
  'interview.cancelled',
  'interview.rescheduled',
  'interview.delayed',
  // CHK
  'photo.uploaded',
  'photo.viewed',
  'photo.deleted',
  'photo.expired',
  // VIS
  'visit.checked_in',
  'visit.checked_out',
  'visit.corrected',
  'visit.voided',
  'visit.exported',
  // EXT
  'extension.granted',
  // NOT
  'push.subscribed',
  'push.unsubscribed',
  'push.test_sent',
  'alert.created',
  'alert.acknowledged',
  // PRIV
  'retention.run',
  // operator
  'operator.command',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const auditActionSchema = z.enum(AUDIT_ACTIONS);

export const AUDIT_DEFAULT_LIMIT = 50;
export const AUDIT_MAX_LIMIT = 200;

const optionalText = z.string().min(1).max(200).optional();
const instant = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .optional();

/** `GET /audit` query: filters are all optional; the order is always newest first. */
export const auditQuerySchema = z
  .strictObject({
    actorId: optionalText,
    action: auditActionSchema.optional(),
    targetType: optionalText,
    targetId: optionalText,
    from: instant,
    to: instant,
    cursor: z
      .string()
      .regex(/^\d{1,18}$/)
      .optional(),
    limit: z.coerce.number().int().min(1).max(AUDIT_MAX_LIMIT).default(AUDIT_DEFAULT_LIMIT),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ['from'],
    message: 'from must not be after to',
  });

export type AuditQuery = z.infer<typeof auditQuerySchema>;

/** One audit row as the UI sees it. The client address is kept in the database but never returned. */
export const auditRecordSchema = z.object({
  id: z.string(),
  occurredAt: z.string(),
  actorType: z.enum(['user', 'operator', 'system']),
  actorLabel: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  reason: z.string().nullable(),
  requestId: z.string().nullable(),
});

export type AuditRecordView = z.infer<typeof auditRecordSchema>;

export const auditPageSchema = z.object({
  items: z.array(auditRecordSchema),
  nextCursor: z.string().nullable(),
});

export type AuditPage = z.infer<typeof auditPageSchema>;
