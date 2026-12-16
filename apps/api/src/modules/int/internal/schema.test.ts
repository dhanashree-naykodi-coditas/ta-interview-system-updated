import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../../../test/support/db.js';

// TC-CAND-01 (database part), TC-INT-02 (T-CAND-02, T-INT-01; NFR-DATA-01): the rules that must hold
// even if application code is wrong are constraints in the database.

let testDb: TestDb;
let client: pg.Client;
let userId: string;

const T0 = '2026-12-20T10:00:00Z';
const T1 = '2026-12-20T10:45:00Z';

beforeAll(async () => {
  testDb = await createTestDb();
  client = new pg.Client({ connectionString: testDb.adminUrl });
  await client.connect();
  userId = randomUUID();
  await client.query(
    `insert into app_user (id, username, display_name, password_hash, password_changed_at, created_at)
     values ($1, 'ta.one', 'TA One', 'x', now(), now())`,
    [userId],
  );
});
afterAll(async () => {
  await client.end();
  await testDb.destroy();
});

const fails = async (sql: string, params: unknown[], pattern: RegExp) => {
  await expect(client.query(sql, params)).rejects.toThrow(pattern);
};

async function candidate(
  fields: Partial<{ name: string; email: string | null; phone: string | null }> = {},
) {
  const id = randomUUID();
  const email = fields.email === undefined ? 'a@example.test' : fields.email;
  const phone = fields.phone === undefined ? null : fields.phone;
  await client.query(
    `insert into candidate (id, full_name, email, email_norm, phone, phone_e164, created_by, created_at, updated_at)
     values ($1, $2, $3, $3, $4, $4, $5, now(), now())`,
    [id, fields.name ?? 'Asha Rao', email, phone, userId],
  );
  return id;
}

async function interviewer(name = `Dev ${randomUUID().slice(0, 8)}`) {
  const id = randomUUID();
  await client.query(
    `insert into interviewer (id, name, created_at, updated_at) values ($1, $2, now(), now())`,
    [id, name],
  );
  return id;
}

async function interview(
  candidateId: string,
  interviewerId: string,
  overrides: Record<string, unknown> = {},
) {
  const row = {
    id: randomUUID(),
    start: T0,
    minutes: 45,
    end: T1,
    status: 'scheduled',
    cancel_reason: null,
    ...overrides,
  };
  await client.query(
    `insert into interview (id, candidate_id, interviewer_id, scheduled_start, scheduled_duration_min,
        effective_end, status, cancel_reason, created_by, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), now())`,
    [
      row.id,
      candidateId,
      interviewerId,
      row.start,
      row.minutes,
      row.end,
      row.status,
      row.cancel_reason,
      userId,
    ],
  );
  return row.id;
}

describe('candidate', () => {
  it('needs a name of 1 to 200 characters', async () => {
    await candidate({ name: 'A' });
    await candidate({ name: 'x'.repeat(200) });
    await fails(
      `insert into candidate (id, full_name, email_norm, created_by, created_at, updated_at) values ($1,'', 'z@example.test', $2, now(), now())`,
      [randomUUID(), userId],
      /candidate_name_length/,
    );
    await fails(
      `insert into candidate (id, full_name, email_norm, created_by, created_at, updated_at) values ($1,$3, 'z@example.test', $2, now(), now())`,
      [randomUUID(), userId, 'x'.repeat(201)],
      /candidate_name_length/,
    );
  });

  it('needs an email or a phone unless it is anonymised (BR-D-04)', async () => {
    await candidate({ email: null, phone: '+919876543210' });
    await fails(
      `insert into candidate (id, full_name, created_by, created_at, updated_at) values ($1,'No Contact',$2, now(), now())`,
      [randomUUID(), userId],
      /candidate_has_contact/,
    );
    await client.query(
      `insert into candidate (id, full_name, anonymised_at, created_by, created_at, updated_at) values ($1,'Erased candidate', now(), $2, now(), now())`,
      [randomUUID(), userId],
    );
  });

  it('cannot be merged into itself', async () => {
    const id = await candidate();
    await fails(
      `update candidate set merged_into_id = id where id = $1`,
      [id],
      /candidate_not_merged_into_self/,
    );
  });

  it('has the indexes search and the duplicate check rely on', async () => {
    const { rows } = await client.query(
      `select indexname from pg_indexes where tablename = 'candidate'`,
    );
    const names = rows.map((r: { indexname: string }) => r.indexname);
    expect(names).toEqual(
      expect.arrayContaining([
        'candidate_email_norm_idx',
        'candidate_phone_e164_idx',
        'candidate_name_trgm_idx',
      ]),
    );
  });
});

describe('interviewer', () => {
  it('has unique names among active interviewers, ignoring case, but a name can be reused after deactivation', async () => {
    const name = `Dev ${randomUUID().slice(0, 6)}`;
    const first = await interviewer(name);
    await fails(
      `insert into interviewer (id, name, created_at, updated_at) values ($1, $2, now(), now())`,
      [randomUUID(), name.toUpperCase()],
      /interviewer_active_name_uq/,
    );
    await client.query(`update interviewer set active = false where id = $1`, [first]);
    await interviewer(name);
  });
});

describe('interview (TC-INT-02)', () => {
  it('accepts a duration from 5 to 480 minutes and nothing else (BR-I-06)', async () => {
    const c = await candidate();
    const i = await interviewer();
    await interview(c, i, {
      minutes: 5,
      start: '2026-12-21T10:00:00Z',
      end: '2026-12-21T10:05:00Z',
    });
    await interview(c, i, {
      minutes: 480,
      start: '2026-12-22T10:00:00Z',
      end: '2026-12-22T18:00:00Z',
    });
    for (const minutes of [0, 4, 481]) {
      await expect(
        interview(c, i, { minutes, start: `2026-12-2${3 + (minutes % 3)}T10:00:00Z` }),
      ).rejects.toThrow(/interview_duration_range/);
    }
  });

  it('needs an effective end after the start', async () => {
    const c = await candidate();
    const i = await interviewer();
    await expect(interview(c, i, { end: T0 })).rejects.toThrow(/interview_end_after_start/);
  });

  it('only allows the three stored statuses', async () => {
    const c = await candidate();
    const i = await interviewer();
    await expect(interview(c, i, { status: 'in' })).rejects.toThrow(/interview_status_values/);
    await expect(interview(c, i, { status: 'expected' })).rejects.toThrow(
      /interview_status_values/,
    );
  });

  it('has a cancel reason exactly when it is cancelled', async () => {
    const c = await candidate();
    const i = await interviewer();
    await expect(interview(c, i, { status: 'cancelled' })).rejects.toThrow(
      /interview_cancel_reason/,
    );
    await expect(interview(c, i, { cancel_reason: 'because' })).rejects.toThrow(
      /interview_cancel_reason/,
    );
    await interview(c, i, { status: 'cancelled', cancel_reason: 'Candidate withdrew' });
  });

  it('refuses an exact duplicate of a scheduled interview, but not of a cancelled one (BR-I-05)', async () => {
    const c = await candidate();
    const i = await interviewer();
    await interview(c, i);
    await expect(interview(c, i)).rejects.toThrow(/interview_exact_duplicate_uq/);
    await interview(c, i, { status: 'cancelled', cancel_reason: 'Cancelled by TA' });
  });

  it('cannot point to a rescheduled interview unless it is itself rescheduled', async () => {
    const c = await candidate();
    const i = await interviewer();
    const a = await interview(c, i, { start: '2026-12-24T10:00:00Z', end: '2026-12-24T10:45:00Z' });
    const b = await interview(c, i, { start: '2026-12-25T10:00:00Z', end: '2026-12-25T10:45:00Z' });
    await fails(
      `update interview set rescheduled_to_id = $2 where id = $1`,
      [a, b],
      /interview_rescheduled_to_status/,
    );
    await client.query(
      `update interview set status='rescheduled', rescheduled_to_id = $2 where id = $1`,
      [a, b],
    );
  });

  it('refuses a candidate or interviewer that does not exist', async () => {
    await expect(interview(randomUUID(), randomUUID())).rejects.toThrow(/foreign key/);
  });

  it('is readable and writable by the application role, deletable only by the retention role', async () => {
    const app = new pg.Client({ connectionString: testDb.appUrl });
    const retention = new pg.Client({ connectionString: testDb.retentionUrl });
    await app.connect();
    await retention.connect();
    try {
      await app.query('select count(*) from interview');
      await expect(app.query('delete from interview')).rejects.toThrow(/permission denied/);
      await expect(app.query('delete from candidate')).rejects.toThrow(/permission denied/);
      await retention.query('delete from interview where false');
      await retention.query('delete from candidate where false');
    } finally {
      await app.end();
      await retention.end();
    }
  });
});
