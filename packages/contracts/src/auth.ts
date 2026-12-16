import { z } from 'zod';

/** Request and response shapes of the AUTH endpoints (docs/api-specification.md section 6). */

export const SESSION_COOKIE_NAME = '__Host-session';

// Bounds are generous but finite, so a huge body cannot be pushed through the hashing code.
export const loginBodySchema = z.strictObject({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(128),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const changePasswordBodySchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(512),
});
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;

export const logoutBodySchema = z.strictObject({ pushEndpoint: z.url().max(2048).optional() });

export const sessionViewSchema = z.object({
  user: z.object({ id: z.string(), username: z.string(), displayName: z.string() }),
  csrfToken: z.string(),
  /** The server's clock when it answered, so the browser can count down without trusting its own. */
  serverTime: z.string(),
  idleExpiresAt: z.string(),
  absoluteExpiresAt: z.string(),
  mustChangePassword: z.boolean(),
});
export type SessionView = z.infer<typeof sessionViewSchema>;

export const userSummarySchema = z.object({ id: z.string(), displayName: z.string() });
export type UserSummary = z.infer<typeof userSummarySchema>;
