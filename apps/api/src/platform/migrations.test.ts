import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { migrations } from './migrations/index.js';

// TC-PLAT-07 (T-PLAT-06): the database enforces the platform invariants and the three roles have
// exactly the rights in docs/database-design.md section 7.

let testDb: TestDb;
beforeAll(async () => {
  testDb = await createTestDb();
});
afterAll(async () => {
  await testDb.destroy();
});

async function as(url: string, sql: string, params: unknown[] = []) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(sql, params);
  } finally {
    await client.end();
  }
}

describe('platform migration 0001', () => {
  it('creates the platform tables', async () => {
    const { rows } = await as(
      testDb.adminUrl,
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    const names = rows.map((r) => r.table_name);
    expect(names).toEqual(
      expect.arrayContaining(['idempotency_record', 'worker_heartbeat', 'kysely_migration']),
    );
  });

  it('records the migration so a second run changes nothing', async () => {
    const { rows } = await as(testDb.adminUrl, `select name from kysely_migration order by name`);
    // Every registered migration is recorded once, in order: nothing is missing or applied twice.
    expect(rows.map((r) => r.name)).toEqual(Object.keys(migrations).sort());
  });

  it('keys idempotency records by user and key', async () => {
    const insert = `insert into idempotency_record (user_id, key, endpoint, request_hash, created_at)
                    values ($1, $2, 'POST /x', 'h', now())`;
    const user = '00000000-0000-4000-8000-000000000001';
    const key = '00000000-0000-4000-8000-0000000000aa';
    await as(testDb.appUrl, insert, [user, key]);
    await expect(as(testDb.appUrl, insert, [user, key])).rejects.toMatchObject({ code: '23505' });
    await as(testDb.appUrl, insert, ['00000000-0000-4000-8000-000000000002', key]);
  });

  it('lets the application write but not delete idempotency records', async () => {
    await expect(as(testDb.appUrl, `delete from idempotency_record`)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('lets only the retention role delete idempotency records', async () => {
    const result = await as(testDb.retentionUrl, `delete from idempotency_record`);
    expect(result.rowCount).toBeGreaterThan(0);
  });

  it('lets the application write the worker heartbeat but not delete it', async () => {
    await as(
      testDb.appUrl,
      `insert into worker_heartbeat (name, last_seen_at) values ('worker', now())
       on conflict (name) do update set last_seen_at = excluded.last_seen_at`,
    );
    await expect(as(testDb.appUrl, `delete from worker_heartbeat`)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('refuses schema changes from the application and retention roles', async () => {
    await expect(as(testDb.appUrl, `create table sneaky (id int)`)).rejects.toMatchObject({
      code: '42501',
    });
    await expect(as(testDb.retentionUrl, `create table sneaky (id int)`)).rejects.toMatchObject({
      code: '42501',
    });
  });
});

describe('migration policy (expand, then contract; docs/architecture.md section 14)', () => {
  const dir = fileURLToPath(new URL('./migrations/', import.meta.url));
  const files = readdirSync(dir).filter((f) => /^\d{4}_.+\.ts$/.test(f));

  it('has at least the platform migration', () => {
    expect(files).toContain('0001_platform.ts');
  });

  it.each(files)(
    '%s adds only: no drop, rename or type change unless marked as a contract step',
    (file) => {
      const source = readFileSync(`${dir}${file}`, 'utf8');
      const up = source.split(/export async function down/)[0] ?? source;
      if (/^\/\/ contract-step:/m.test(source)) return;
      expect(up).not.toMatch(/\bdrop\s+(table|column|index|constraint)\b/i);
      expect(up).not.toMatch(
        /\.dropTable\(|\.dropColumn\(|\.dropIndex\(|\.renameTo\(|\.renameColumn\(/,
      );
      expect(up).not.toMatch(/\brename\s+(to|column)\b/i);
      expect(up).not.toMatch(/\balter\s+column\b[^;]*\btype\b/i);
    },
  );
});
