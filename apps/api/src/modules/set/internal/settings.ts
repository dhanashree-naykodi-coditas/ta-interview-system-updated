import { EXTENSION_MINUTES, MAX_EXTENSIONS, type PublicSettings } from '@ta/contracts';
import { AppError } from '../../../platform/errors.js';
import type { Db } from '../../../platform/db.js';
import type { TxContext } from '../../../platform/unit-of-work.js';
import { record, type AuditActor } from '../../aud/index.js';
import {
  SETTING_DEFINITIONS,
  SETTING_KEYS,
  checkSettingValue,
  isSettingKey,
  type SettingKey,
  type SettingValues,
} from './definitions.js';

const CACHE_MS = 60_000;

/**
 * Reads settings with a 60-second in-memory cache and changes them through one audited operation
 * (docs/modules/SET/design.md section 4). An unset key returns its default.
 */
export class SettingsService {
  private cache: Partial<Record<SettingKey, unknown>> = {};
  private loadedAt: number | null = null;

  constructor(
    private readonly db: Db,
    private readonly nowMs: () => number = Date.now,
  ) {}

  private async load(): Promise<void> {
    if (this.loadedAt !== null && this.nowMs() - this.loadedAt < CACHE_MS) return;
    const rows = await this.db.selectFrom('setting').select(['key', 'value']).execute();
    const fresh: Partial<Record<SettingKey, unknown>> = {};
    for (const row of rows) {
      // A stored value that no longer fits its schema is ignored rather than trusted.
      if (isSettingKey(row.key) && checkSettingValue(row.key, row.value).ok) {
        fresh[row.key] = row.value;
      }
    }
    this.cache = fresh;
    this.loadedAt = this.nowMs();
  }

  async get<K extends SettingKey>(key: K): Promise<SettingValues[K]> {
    await this.load();
    const stored = this.cache[key];
    return (stored === undefined ? SETTING_DEFINITIONS[key].default : stored) as SettingValues[K];
  }

  async getAll(): Promise<SettingValues> {
    await this.load();
    const all: Record<string, unknown> = {};
    for (const key of SETTING_KEYS) {
      all[key] = this.cache[key] === undefined ? SETTING_DEFINITIONS[key].default : this.cache[key];
    }
    return all as SettingValues;
  }

  /** The values the UI needs, plus the two constants from code (FR-SET-02). */
  async publicSettings(): Promise<PublicSettings> {
    const all = await this.getAll();
    return {
      officeTimeZone: all.office_time_zone,
      extensionMinutes: EXTENSION_MINUTES,
      maxExtensions: MAX_EXTENSIONS,
      earlyCheckInMinutes: all.early_check_in_minutes,
      lateFlagMinutes: all.late_flag_minutes,
      dashboardPollSeconds: all.dashboard_poll_seconds,
      sessionIdleMinutes: all.session_idle_minutes,
    };
  }

  /** Validates, stores and audits one change inside the caller's transaction. */
  async set(
    context: TxContext,
    key: string,
    value: unknown,
    actor: AuditActor,
  ): Promise<{ before: unknown; after: unknown }> {
    const checked = checkSettingValue(key, value);
    if (!checked.ok) {
      throw new AppError('validation_failed', checked.message, {
        fieldErrors: [{ field: key, code: 'invalid_setting', message: checked.message }],
      });
    }
    const existing = await context.trx
      .selectFrom('setting')
      .select('value')
      .where('key', '=', key)
      .forUpdate()
      .executeTakeFirst();
    const oldValue = existing ? existing.value : SETTING_DEFINITIONS[key as SettingKey].default;
    const stored = JSON.stringify(checked.value);
    await context.trx
      .insertInto('setting')
      .values({ key, value: stored, updated_by: actor.label, updated_at: context.now })
      .onConflict((conflict) =>
        conflict.column('key').doUpdateSet({
          value: stored,
          updated_by: actor.label,
          updated_at: context.now,
        }),
      )
      .execute();
    await record(context, {
      action: 'setting.changed',
      targetType: 'setting',
      targetId: key,
      before: { value: oldValue },
      after: { value: checked.value },
      actor,
    });
    // Whatever happens to the transaction, the next read goes back to the database.
    this.loadedAt = null;
    return { before: oldValue, after: checked.value };
  }
}
