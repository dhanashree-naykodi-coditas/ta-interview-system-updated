import { z } from 'zod';
import { PUSH_PLACEHOLDERS } from '@ta/contracts';

/**
 * One schema and one default per setting (docs/modules/SET/design.md section 3). A key that is not
 * here cannot be stored, which is also what keeps the constants (15 minutes, maximum 2) out of reach.
 */

const bounded = (min: number, max: number) => z.number().int().min(min).max(max);

const timeZone = z
  .string()
  .min(1)
  .refine(
    (name) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: name });
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Not a valid IANA time zone name.' },
  );

/** Only the whitelisted placeholders may appear in braces, so contact details cannot be added (BR-N-06). */
const template = z
  .string()
  .min(1)
  .max(120)
  .refine(
    (text) => {
      const names = PUSH_PLACEHOLDERS.join('|');
      const rest = text.replace(new RegExp(`\\{(?:${names})\\}`, 'g'), '');
      return !rest.includes('{') && !rest.includes('}');
    },
    { message: `Only these placeholders are allowed: ${PUSH_PLACEHOLDERS.join(', ')}.` },
  );

export const SETTING_DEFINITIONS = {
  office_time_zone: { schema: timeZone, default: 'Asia/Kolkata' },
  early_check_in_minutes: { schema: bounded(15, 240), default: 60 },
  late_flag_minutes: { schema: bounded(1, 60), default: 5 },
  session_idle_minutes: { schema: bounded(15, 480), default: 60 },
  session_absolute_hours: { schema: bounded(1, 24), default: 12 },
  lockout_failures: { schema: bounded(3, 10), default: 5 },
  lockout_minutes: { schema: bounded(5, 120), default: 15 },
  retention_photo_days: { schema: bounded(1, 30), default: 7 },
  retention_history_days: { schema: bounded(30, 1825), default: 365 },
  retention_audit_days: { schema: bounded(30, 1825), default: 365 },
  retention_notification_days: { schema: bounded(30, 1825), default: 365 },
  push_title_template: { schema: template, default: 'Interview overrun' },
  push_body_template: {
    schema: template,
    default: '{firstName} with {interviewer} is {minutesOver} min over',
  },
  dashboard_poll_seconds: { schema: bounded(5, 60), default: 10 },
  retention_run_hour: { schema: bounded(0, 23), default: 2 },
} as const;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;

export const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS) as SettingKey[];

export type SettingValues = {
  [K in SettingKey]: z.infer<(typeof SETTING_DEFINITIONS)[K]['schema']>;
};

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTING_DEFINITIONS, key);
}

export type SettingCheck =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

/** Validates a value for a key without storing anything. Used by the service and by the operator tool. */
export function checkSettingValue(key: string, value: unknown): SettingCheck {
  if (!isSettingKey(key)) return { ok: false, message: `"${key}" is not a setting.` };
  const parsed = SETTING_DEFINITIONS[key].schema.safeParse(value);
  if (parsed.success) return { ok: true, value: parsed.data };
  return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid value.' };
}
