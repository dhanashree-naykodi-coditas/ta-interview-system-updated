import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, auditQuerySchema, auditRecordSchema } from './audit.js';

// TC-AUD-01 (catalogue) and TC-AUD-06 (query shape): the audit contract shared by the API and the UI.
describe('audit action catalogue', () => {
  it('lists every action of docs/modules/AUD/design.md section 3, once, as area.verb', () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    for (const action of AUDIT_ACTIONS) expect(action).toMatch(/^[a-z]+\.[a-z_]+$/);
    expect(AUDIT_ACTIONS).toEqual(
      expect.arrayContaining([
        'auth.login_succeeded',
        'auth.login_failed',
        'auth.locked',
        'user.created',
        'setting.changed',
        'extension.granted',
        'visit.checked_in',
        'operator.command',
        'retention.run',
      ]),
    );
    expect(AUDIT_ACTIONS).toHaveLength(38);
  });
});

describe('auditQuerySchema', () => {
  it('accepts no filters and applies the default page size of 50', () => {
    expect(auditQuerySchema.parse({})).toMatchObject({ limit: 50 });
  });

  it('turns the limit from text into a number and caps it at 200', () => {
    expect(auditQuerySchema.parse({ limit: '25' }).limit).toBe(25);
    expect(auditQuerySchema.safeParse({ limit: '201' }).success).toBe(false);
    expect(auditQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });

  it('rejects an action outside the catalogue and unknown parameters', () => {
    expect(auditQuerySchema.safeParse({ action: 'made.up' }).success).toBe(false);
    expect(auditQuerySchema.safeParse({ nope: '1' }).success).toBe(false);
  });

  it('parses dates as instants and rejects from after to', () => {
    const ok = auditQuerySchema.parse({ from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' });
    expect(ok.from).toBeInstanceOf(Date);
    expect(
      auditQuerySchema.safeParse({ from: '2026-12-03T00:00:00Z', to: '2026-12-02T00:00:00Z' })
        .success,
    ).toBe(false);
  });
});

describe('auditRecordSchema', () => {
  it('has no field for the client address (it is not shown in the UI)', () => {
    expect(Object.keys(auditRecordSchema.shape)).not.toContain('ip');
  });
});
