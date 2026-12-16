import { z } from 'zod';

/** What `GET /settings/public` returns: values the UI needs, never anything secret. */
export const publicSettingsSchema = z.object({
  officeTimeZone: z.string(),
  extensionMinutes: z.number().int(),
  maxExtensions: z.number().int(),
  earlyCheckInMinutes: z.number().int(),
  lateFlagMinutes: z.number().int(),
  dashboardPollSeconds: z.number().int(),
  sessionIdleMinutes: z.number().int(),
});

export type PublicSettings = z.infer<typeof publicSettingsSchema>;

/** The words a push notification template may contain in braces (BR-N-06). */
export const PUSH_PLACEHOLDERS = ['firstName', 'interviewer', 'minutesOver', 'time'] as const;
