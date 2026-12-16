import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../../test/support/db.js';
import { AuthService, registerAuthCommands } from '../modules/auth/index.js';
import { SettingsService, registerSettingsCommands } from '../modules/set/index.js';
import { CommandRegistry } from '../platform/commands.js';
import { DbClock } from '../platform/clock.js';
import { createDb, type Db } from '../platform/db.js';
import { EventBus } from '../platform/events.js';
import { PortRegistry } from '../platform/ports.js';
import { UnitOfWork } from '../platform/unit-of-work.js';
import { runOperatorCli } from './operator.js';

// TC-AUTH-16, TC-AUTH-17, TC-SET-05 (T-AUTH-09, T-AUTH-10, T-SET-06): the operator command tool.

let testDb: TestDb;
let db: Db;
let registry: CommandRegistry;
let auth: AuthService;
const output: string[] = [];
const errors: string[] = [];
let answers: string[] = [];

async function admin(text: string, params: unknown[] = []) {
  const client = new pg.Client({ connectionString: testDb.adminUrl });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  testDb = await createTestDb();
  db = createDb(testDb.appUrl, 4);
  const uow = new UnitOfWork(db, new DbClock(), new EventBus(() => undefined));
  const settings = new SettingsService(db);
  auth = new AuthService({ db, uow, settings, ports: new PortRegistry() });
  registry = new CommandRegistry();
  registerAuthCommands(registry, { auth });
  registerSettingsCommands(registry, { settings, uow });
  registry.register({
    group: 'demo',
    name: 'secret-echo',
    description: 'Test command with a secret option',
    options: { token: { description: 'A secret', required: true, secret: true } },
    run: async ({ args, out }) => out(`got ${args.token?.length ?? 0} chars`),
  });
  registry.register({
    group: 'demo',
    name: 'fail',
    description: 'Always fails',
    options: {},
    run: async () => {
      throw new Error('connection to 10.0.0.5 with password=hunter2 refused');
    },
  });
  cli = (argv) =>
    runOperatorCli(argv, {
      registry,
      uow,
      prompt: async () => answers.shift() ?? '',
      osUser: 'svc-ops',
      out: (line) => void output.push(line),
      err: (line) => void errors.push(line),
    });
});
let cli: (argv: string[]) => Promise<number>;
afterAll(async () => {
  await db.destroy();
  await testDb.destroy();
});
beforeEach(() => {
  output.length = 0;
  errors.length = 0;
  answers = ['Asha Rao'];
});

const operatorRows = async () =>
  (await admin(`select * from audit_record where action = 'operator.command' order by id`)).rows;

describe('the harness (TC-AUTH-16)', () => {
  it('asks for the operator name, runs the command and audits who ran it, with the secret left out', async () => {
    const before = (await operatorRows()).length;
    const code = await cli(['demo', 'secret-echo', '--token', 'sup3r-s3cret-value']);
    expect(code).toBe(0);
    expect(output).toEqual(['got 18 chars']);
    const rows = await operatorRows();
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      actor_type: 'operator',
      actor_id: 'svc-ops',
      actor_label: 'svc-ops / Asha Rao',
      target_type: 'command',
      target_id: 'demo secret-echo',
    });
    expect(rows.at(-1)?.after).toEqual({ args: { token: '[omitted]' } });
    expect(JSON.stringify(rows)).not.toContain('sup3r-s3cret-value');
  });

  it.each([[''], ['A'], ['x'.repeat(101)], ['   ']])(
    'refuses the operator name %j and runs nothing',
    async (name) => {
      answers = [name];
      const before = (await operatorRows()).length;
      const code = await cli(['user', 'list']);
      expect(code).toBe(2);
      expect(errors.join('\n')).toMatch(/operator name/i);
      expect(output).toEqual([]);
      expect(await operatorRows()).toHaveLength(before);
    },
  );

  it('rejects an unknown command, an unknown option and a missing required option with usage, before asking anything', async () => {
    answers = ['Asha Rao'];
    expect(await cli(['nope', 'nothing'])).toBe(2);
    expect(await cli(['demo', 'secret-echo', '--wrong', 'x'])).toBe(2);
    expect(await cli(['demo', 'secret-echo'])).toBe(2);
    expect(await cli([])).toBe(2);
    expect(answers).toEqual(['Asha Rao']); // never prompted
    expect(errors.join('\n')).toContain('demo secret-echo');
  });

  it('accepts --option=value as well as --option value', async () => {
    expect(await cli(['demo', 'secret-echo', '--token=abc'])).toBe(0);
    expect(output).toEqual(['got 3 chars']);
  });

  it('reports a failing command without leaking the cause, and exits 1', async () => {
    const code = await cli(['demo', 'fail']);
    expect(code).toBe(1);
    expect(errors.join('\n')).toContain('The command failed');
    expect(errors.join('\n')).not.toContain('hunter2');
    expect(errors.join('\n')).not.toContain('10.0.0.5');
  });
});

describe('user commands (TC-AUTH-17, EC-SEC-08)', () => {
  it('create prints a one-time password once, stores only its hash, and the account must change it', async () => {
    const code = await cli(['user', 'create', '--username', 'Priya.Nair', '--name', 'Priya Nair']);
    expect(code).toBe(0);
    const printed = output.join('\n');
    const password = /Password: (\S{20})\b/.exec(printed)?.[1];
    expect(password).toBeDefined();
    expect(printed).toMatch(/must change it at first sign-in/i);
    const { rows } = await admin(
      `select username, must_change_password, password_hash from app_user where username = 'priya.nair'`,
    );
    expect(rows[0]).toMatchObject({ must_change_password: true });
    expect(rows[0].password_hash).not.toContain(password ?? 'x');
    const everything = JSON.stringify((await admin(`select * from audit_record`)).rows);
    expect(everything).not.toContain(password ?? 'x');
    const signed = await auth.signIn({
      username: 'priya.nair',
      password: password ?? '',
      ip: '127.0.0.1',
      userAgent: 'cli-test',
    });
    expect(signed.mustChangePassword).toBe(true);
  });

  it('create refuses a duplicate name and says why', async () => {
    await cli(['user', 'create', '--username', 'dup.user', '--name', 'Dup']);
    output.length = 0;
    answers = ['Asha Rao'];
    expect(await cli(['user', 'create', '--username', 'DUP.USER', '--name', 'Dup Two'])).toBe(1);
    expect(errors.join('\n')).toMatch(/already in use/i);
  });

  it('reset-password prints a new one-time password and clears a lock', async () => {
    await cli(['user', 'create', '--username', 'locked.out', '--name', 'Locked']);
    for (let i = 0; i < 5; i++) {
      await auth
        .signIn({
          username: 'locked.out',
          password: `wrong password ${i}!!`,
          ip: '1.1.1.1',
          userAgent: 'x',
        })
        .catch(() => undefined);
    }
    output.length = 0;
    answers = ['Asha Rao'];
    expect(await cli(['user', 'reset-password', '--username', 'locked.out'])).toBe(0);
    expect(output.join('\n')).toMatch(/Password: \S{20}/);
    const { rows } = await admin(
      `select failed_attempts, locked_until from app_user where username = 'locked.out'`,
    );
    expect(rows[0]).toEqual({ failed_attempts: 0, locked_until: null });
  });

  it('deactivate and list work, and an unknown user is reported', async () => {
    await cli(['user', 'create', '--username', 'leaver', '--name', 'Leaver']);
    answers = ['Asha Rao'];
    expect(await cli(['user', 'deactivate', '--username', 'leaver'])).toBe(0);
    output.length = 0;
    answers = ['Asha Rao'];
    expect(await cli(['user', 'list'])).toBe(0);
    const listing = output.join('\n');
    expect(listing).toMatch(/leaver\s.*inactive/i);
    expect(listing).not.toMatch(/\$argon2/);
    answers = ['Asha Rao'];
    expect(await cli(['user', 'deactivate', '--username', 'ghost'])).toBe(1);
    expect(errors.join('\n')).toMatch(/no user "ghost"/i);
  });
});

describe('setting commands (TC-SET-05)', () => {
  it('set changes a value, shows old and new, and audits it as the operator', async () => {
    expect(await cli(['setting', 'set', '--key', 'lockout_minutes', '--value', '45'])).toBe(0);
    expect(output.join('\n')).toContain('lockout_minutes: 15 -> 45');
    const { rows } = await admin(
      `select * from audit_record where action = 'setting.changed' and target_id = 'lockout_minutes'`,
    );
    expect(rows.at(-1)).toMatchObject({
      actor_type: 'operator',
      actor_label: 'svc-ops / Asha Rao',
    });
  });

  it('takes a plain word as text when it is not JSON', async () => {
    expect(
      await cli(['setting', 'set', '--key', 'office_time_zone', '--value', 'Europe/London']),
    ).toBe(0);
    expect(output.join('\n')).toContain('Asia/Kolkata -> Europe/London');
  });

  it('refuses an invalid value or key, changing nothing', async () => {
    answers = ['Asha Rao'];
    expect(await cli(['setting', 'set', '--key', 'lockout_minutes', '--value', '9999'])).toBe(1);
    answers = ['Asha Rao'];
    expect(await cli(['setting', 'set', '--key', 'max_extensions', '--value', '3'])).toBe(1);
    const { rows } = await admin(`select value from setting where key = 'lockout_minutes'`);
    expect(rows[0]?.value).toBe(45);
  });

  it('list shows every setting with its value', async () => {
    answers = ['Asha Rao'];
    expect(await cli(['setting', 'list'])).toBe(0);
    const listing = output.join('\n');
    expect(listing).toContain('office_time_zone');
    expect(listing).toContain('retention_run_hour');
    expect(listing.split('\n').filter((l) => /^\S+\s+\S/.test(l)).length).toBeGreaterThanOrEqual(
      15,
    );
  });
});
