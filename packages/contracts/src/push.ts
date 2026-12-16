import { z } from 'zod';

/** What the browser gives after `pushManager.subscribe` (docs/modules/NOT/design.md section 7). */
export const pushSubscriptionBodySchema = z.strictObject({
  endpoint: z.url().max(2048),
  keys: z.strictObject({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});
export type PushSubscriptionBody = z.infer<typeof pushSubscriptionBodySchema>;

export const pushIdParamsSchema = z.strictObject({ id: z.uuid() });
export const alertListQuerySchema = z.strictObject({ open: z.enum(['true']).optional() });
