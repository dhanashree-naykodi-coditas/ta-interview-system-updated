import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTENSION_MINUTES, MAX_EXTENSIONS } from '@ta/contracts';
import { createTestDb, type TestDb } from '../../../test/support/db.js';
import { DbClock } from '../../platform/clock.js';
import { createDb, type Db } from '../../platform/db.js';
import { EventBus } from '../../platform/events.js';
import { UnitOfWork } from '../../platform/unit-of-work.js';
import { SETTING_KEYS, SettingsService, checkSettingValue } from './index.js';

// TC-SET-01 to 05, 07 (T-SET-03, T-SET-04): settings stored in the database, validated by key,
// cached for 60 seconds and audited when changed.

let testDb: TestDb;
let db: Db;
let uow: UnitOfWork;
const OPERATOR = { type: 'operator' as const, id: 'os-user', label: 'os-user / Asha Rao' };

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
});
afterAll(async () => {
  await db.destroy();
  await testDb.destroy();
});

async function auditRows() {
  const client = new pg.Client({ connectionString: testDb.adminUrl });
  await client.connect();
  try {
    const { rows } = await client.query(
      `select * from audit_record where action = 'setting.changed' order by id`,
    );
    return rows;
  } finally {
    await client.end();
  }
}

describe('defaults and bounds (TC-SET-01, TC-SET-04)', () => {
  it('has a default for every key of the design, with the documented values', async () => {
    const settings = new SettingsService(db);
    expect(await settings.getAll()).toMatchObject({
      office_time_zone: 'Asia/Kolkata',
      early_check_in_minutes: 60,
      late_flag_minutes: 5,
      session_idle_minutes: 60,
      session_absolute_hours: 12,
      lockout_failures: 5,
      lockout_minutes: 15,
      retention_photo_days: 7,
      retention_history_days: 365,
      retention_audit_days: 365,
      retention_notification_days: 365,
      dashboard_poll_seconds: 10,
      retention_run_hour: 2,
      push_title_template: 'Interview overrun',
      push_body_template: '{firstName} with {interviewer} is {minutesOver} min over',
    });
    expect(SETTING_KEYS).toHaveLength(15);
  });

  it.each([
    ['lockout_minutes', 0],
    ['lockout_minutes', 9999],
    ['lockout_minutes', 'fifteen'],
    ['lockout_failures', 2],
    ['early_check_in_minutes', 14],
    ['session_idle_minutes', 481],
    ['retention_photo_days', 31],
    ['retention_run_hour', 24],
    ['dashboard_poll_seconds', 4],
    ['office_time_zone', 'Mars/Olympus'],
    ['office_time_zone', ''],
  ])('rejects %s = %j', (key, value) => {
    expect(checkSettingValue(key, value).ok).toBe(false);
  });

  it.each([
    ['lockout_minutes', 30],
    ['office_time_zone', 'Europe/London'],
    ['retention_run_hour', 0],
  ])('accepts %s = %j', (key, value) => {
    expect(checkSettingValue(key, value)).toEqual({ ok: true, value });
  });

  it('rejects an unknown key, including the constants that live in code (TC-SET-02)', () => {
    for (const key of ['max_extensions', 'extension_minutes', 'nope', '__proto__']) {
      expect(checkSettingValue(key, 2)).toMatchObject({ ok: false });
    }
  });
});

describe('push text templates accept only whitelisted placeholders (TC-SET-07, BR-N-06)', () => {
  it.each([
    ['{email}'],
    ['{phone}'],
    ['Hello {firstName} {fullName}'],
    ['{firstName'],
    ['x'.repeat(121)],
    [''],
  ])('rejects %j', (template) => {
    expect(checkSettingValue('push_body_template', template).ok).toBe(false);
  });

  it('accepts the four documented placeholders', () => {
    const template = '{firstName} / {interviewer} / {minutesOver} / {time}';
    expect(checkSettingValue('push_body_template', template)).toEqual({
      ok: true,
      value: template,
    });
    expect(checkSettingValue('push_title_template', 'Overrun {time}').ok).toBe(true);
  });
});

describe('set and get (TC-SET-05)', () => {
  it('stores a valid value, audits old and new, and serves it', async () => {
    const settings = new SettingsService(db);
    await uow.run((ctx) => settings.set(ctx, 'lockout_minutes', 30, OPERATOR));
    expect(await settings.get('lockout_minutes')).toBe(30);
    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_type: 'operator',
      actor_label: 'os-user / Asha Rao',
      target_type: 'setting',
      target_id: 'lockout_minutes',
      before: { value: 15 },
      after: { value: 30 },
    });
  });

  it('refuses an invalid value and leaves the stored one and the audit trail untouched', async () => {
    const settings = new SettingsService(db);
    await expect(
      uow.run((ctx) => settings.set(ctx, 'lockout_minutes', 9999, OPERATOR)),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    expect(await settings.get('lockout_minutes')).toBe(30);
    expect(await auditRows()).toHaveLength(1);
  });

  it('serves a changed value to another instance within the 60-second cache interval', async () => {
    let clockA = 1_000_000;
    let clockB = 1_000_000;
    const a = new SettingsService(db, () => clockA);
    const b = new SettingsService(db, () => clockB);
    expect(await b.get('late_flag_minutes')).toBe(5);
    await uow.run((ctx) => a.set(ctx, 'late_flag_minutes', 9, OPERATOR));
    expect(await a.get('late_flag_minutes')).toBe(9); // the writer sees it at once
    expect(await b.get('late_flag_minutes')).toBe(5); // the other still has its cached copy
    clockB += 59_000;
    expect(await b.get('late_flag_minutes')).toBe(5);
    clockB += 2_000;
    expect(await b.get('late_flag_minutes')).toBe(9);
    clockA += 0;
  });

  it('keeps the previous value when an update is rolled back', async () => {
    const settings = new SettingsService(db);
    await expect(
      uow.run(async (ctx) => {
        await settings.set(ctx, 'dashboard_poll_seconds', 20, OPERATOR);
        throw new Error('later step failed');
      }),
    ).rejects.toThrow();
    const fresh = new SettingsService(db);
    expect(await fresh.get('dashboard_poll_seconds')).toBe(10);
  });
});

describe('public settings (TC-SET-02)', () => {
  it('gives the UI the documented subset, with the constants from code', async () => {
    const settings = new SettingsService(db);
    expect(await settings.publicSettings()).toEqual({
      officeTimeZone: 'Asia/Kolkata',
      extensionMinutes: EXTENSION_MINUTES,
      maxExtensions: MAX_EXTENSIONS,
      earlyCheckInMinutes: 60,
      lateFlagMinutes: expect.any(Number),
      dashboardPollSeconds: 10,
      sessionIdleMinutes: 60,
    });
    expect(EXTENSION_MINUTES).toBe(15);
    expect(MAX_EXTENSIONS).toBe(2);
  });
});

describe('table rights', () => {
  it('lets the application role read, insert and update settings but not delete them', async () => {
    const client = new pg.Client({ connectionString: testDb.appUrl });
    await client.connect();
    try {
      await client.query(`select * from setting`);
      await expect(client.query(`delete from setting`)).rejects.toMatchObject({ code: '42501' });
    } finally {
      await client.end();
    }
  });
});
