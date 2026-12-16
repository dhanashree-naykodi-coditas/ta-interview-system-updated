import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import { definePort, type PortRegistry } from '../../../platform/ports.js';
import type { Database } from '../../../platform/schema.js';
import type { TxContext, UnitOfWork } from '../../../platform/unit-of-work.js';
import { record, type AuditActor } from '../../aud/index.js';
import type { SettingsService } from '../../set/index.js';
import {
  PASSWORD_PROBLEM_MESSAGES,
  checkPassword,
  dummyPasswordHash,
  generateOneTimePassword,
  hashPassword,
  verifyPassword,
} from './password.js';

/**
 * Accounts, sessions, sign-in and lockout (docs/modules/AUTH/design.md section 3). One role: every
 * active account is a "TA User". Each operation owns its transaction, so the change, its audit row
 * and any events commit or roll back together.
 */

/** Implemented by a higher-wave module (NOT) and called inside the deactivation transaction. */
export interface UserLifecycleHandler {
  onDeactivated(trx: Transaction<Database>, userId: string): Promise<void>;
}
export const UserLifecycleHandlerPort = definePort<UserLifecycleHandler>('UserLifecycleHandler');

export interface AuthServiceDeps {
  readonly db: Db;
  readonly uow: UnitOfWork;
  readonly settings: SettingsService;
  readonly ports: PortRegistry;
}

export interface SessionUser {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
}

export interface AuthSession {
  readonly sessionId: string;
  readonly user: SessionUser;
  readonly csrfToken: string;
  readonly mustChangePassword: boolean;
  readonly idleExpiresAt: Date;
  readonly absoluteExpiresAt: Date;
}

export interface SignInResult extends Omit<AuthSession, 'sessionId'> {
  /** The cookie value. Shown once; only its hash is stored. */
  readonly token: string;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const USERNAME_PATTERN = /^[a-z0-9._-]{3,64}$/;
const TOUCH_INTERVAL_MS = 60_000;
const SESSION_KEEP_DAYS = 7;
const GENERIC_FAILURE = 'The username or password is not correct.';

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();
const newToken = (): string => randomBytes(32).toString('base64url');

function invalid(field: string, code: string, message: string): AppError {
  return new AppError('validation_failed', message, { fieldErrors: [{ field, code, message }] });
}

export class AuthService {
  constructor(private readonly deps: AuthServiceDeps) {}

  // ---------------------------------------------------------------- sign in and out

  async signIn(input: {
    username: string;
    password: string;
    ip: string;
    userAgent: string;
  }): Promise<SignInResult> {
    const { uow, settings } = this.deps;
    const [idleMinutes, absoluteHours, maxFailures, lockMinutes] = await Promise.all([
      settings.get('session_idle_minutes'),
      settings.get('session_absolute_hours'),
      settings.get('lockout_failures'),
      settings.get('lockout_minutes'),
    ]);
    const attempted = input.username.trim().toLowerCase().slice(0, 64);

    const outcome = await uow.run(async (ctx): Promise<SignInResult | null> => {
      const { trx, now } = ctx;
      const user = await trx
        .selectFrom('app_user')
        .selectAll()
        .where(sql<string>`lower(username)`, '=', attempted)
        .forUpdate()
        .executeTakeFirst();
      const asFailed = (id: string | null, reason: string) =>
        record(ctx, {
          action: 'auth.login_failed',
          targetType: 'user',
          targetId: id ?? attempted,
          after: { reason },
          actor: { type: 'user', id, label: attempted },
        });

      if (!user) {
        // Same work as a real check, so an unknown name cannot be told from a wrong password.
        await verifyPassword(input.password, await dummyPasswordHash());
        await asFailed(null, 'unknown_user');
        return null;
      }
      const lockedNow = user.locked_until !== null && user.locked_until > now;
      if (lockedNow || !user.active) {
        await verifyPassword(input.password, await dummyPasswordHash());
        await asFailed(user.id, lockedNow ? 'locked' : 'inactive');
        return null; // a locked account is not touched, so the lock is not extended
      }

      const priorFailures = user.locked_until !== null ? 0 : user.failed_attempts;
      const check = await verifyPassword(input.password, user.password_hash);
      if (!check.valid) {
        const failures = priorFailures + 1;
        const locks = failures >= maxFailures;
        await trx
          .updateTable('app_user')
          .set({
            failed_attempts: failures,
            locked_until: locks ? new Date(now.getTime() + lockMinutes * 60_000) : null,
          })
          .where('id', '=', user.id)
          .execute();
        await asFailed(user.id, 'wrong_password');
        if (locks) {
          await record(ctx, {
            action: 'auth.locked',
            targetType: 'user',
            targetId: user.id,
            after: { failures, minutes: lockMinutes },
            actor: { type: 'user', id: user.id, label: user.username },
          });
        }
        return null;
      }

      const token = newToken();
      const csrfToken = newToken();
      const idleExpiresAt = new Date(now.getTime() + idleMinutes * 60_000);
      const absoluteExpiresAt = new Date(now.getTime() + absoluteHours * 3_600_000);
      await trx
        .updateTable('app_user')
        .set({
          failed_attempts: 0,
          locked_until: null,
          last_login_at: now,
          ...(check.needsRehash ? { password_hash: await hashPassword(input.password) } : {}),
        })
        .where('id', '=', user.id)
        .execute();
      await trx
        .insertInto('session')
        .values({
          id: sha256(token),
          user_id: user.id,
          csrf_token: csrfToken,
          created_at: now,
          last_activity_at: now,
          idle_expires_at: idleExpiresAt,
          absolute_expires_at: absoluteExpiresAt,
          revoked_at: null,
          ip: input.ip,
          user_agent: input.userAgent.slice(0, 200),
        })
        .execute();
      await record(ctx, {
        action: 'auth.login_succeeded',
        targetType: 'user',
        targetId: user.id,
        actor: { type: 'user', id: user.id, label: user.username },
      });
      return {
        token,
        csrfToken,
        user: { id: user.id, username: user.username, displayName: user.display_name },
        mustChangePassword: user.must_change_password,
        idleExpiresAt,
        absoluteExpiresAt,
      };
    });

    if (!outcome) throw new AppError('invalid_credentials', GENERIC_FAILURE);
    return outcome;
  }

  async signOut(token: string): Promise<void> {
    if (!TOKEN_PATTERN.test(token)) return;
    await this.deps.uow.run(async (ctx) => {
      const row = await ctx.trx
        .selectFrom('session')
        .innerJoin('app_user', 'app_user.id', 'session.user_id')
        .select(['session.id as id', 'app_user.id as userId', 'app_user.username as username'])
        .where('session.id', '=', sha256(token))
        .where('session.revoked_at', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!row) return;
      await ctx.trx
        .updateTable('session')
        .set({ revoked_at: ctx.now })
        .where('id', '=', row.id)
        .execute();
      await record(ctx, {
        action: 'auth.logout',
        targetType: 'user',
        targetId: row.userId,
        actor: { type: 'user', id: row.userId, label: row.username },
      });
    });
  }

  // ---------------------------------------------------------------- every request

  /**
   * Resolves the cookie token to a live session, or null. A user request extends the idle expiry
   * (written at most once a minute); background polling, marked by the caller, does not (DEC-34).
   */
  async authenticate(input: {
    token: string;
    backgroundPoll: boolean;
  }): Promise<AuthSession | null> {
    if (!TOKEN_PATTERN.test(input.token)) return null;
    const idleMinutes = await this.deps.settings.get('session_idle_minutes');
    return this.deps.uow.run(async ({ trx, now }) => {
      const row = await trx
        .selectFrom('session')
        .innerJoin('app_user', 'app_user.id', 'session.user_id')
        .select([
          'session.id as sessionId',
          'session.csrf_token as csrfToken',
          'session.last_activity_at as lastActivityAt',
          'session.idle_expires_at as idleExpiresAt',
          'session.absolute_expires_at as absoluteExpiresAt',
          'session.revoked_at as revokedAt',
          'app_user.id as userId',
          'app_user.username as username',
          'app_user.display_name as displayName',
          'app_user.must_change_password as mustChangePassword',
          'app_user.active as active',
        ])
        .where('session.id', '=', sha256(input.token))
        .executeTakeFirst();
      if (
        !row ||
        row.revokedAt !== null ||
        !row.active ||
        now >= row.idleExpiresAt ||
        now >= row.absoluteExpiresAt
      ) {
        return null;
      }
      let idleExpiresAt = row.idleExpiresAt;
      if (
        !input.backgroundPoll &&
        now.getTime() - row.lastActivityAt.getTime() >= TOUCH_INTERVAL_MS
      ) {
        const extended = new Date(now.getTime() + idleMinutes * 60_000);
        idleExpiresAt = extended < row.absoluteExpiresAt ? extended : row.absoluteExpiresAt;
        await trx
          .updateTable('session')
          .set({ last_activity_at: now, idle_expires_at: idleExpiresAt })
          .where('id', '=', row.sessionId)
          .execute();
      }
      return {
        sessionId: row.sessionId.toString('hex'),
        user: { id: row.userId, username: row.username, displayName: row.displayName },
        csrfToken: row.csrfToken,
        mustChangePassword: row.mustChangePassword,
        idleExpiresAt,
        absoluteExpiresAt: row.absoluteExpiresAt,
      };
    });
  }

  // ---------------------------------------------------------------- own password

  async changePassword(input: {
    userId: string;
    keepSessionToken: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    await this.deps.uow.run(async (ctx) => {
      const { trx, now } = ctx;
      const user = await trx
        .selectFrom('app_user')
        .selectAll()
        .where('id', '=', input.userId)
        .where('active', '=', true)
        .forUpdate()
        .executeTakeFirst();
      if (!user) throw new AppError('unauthenticated', 'Sign in to continue.');

      const current = await verifyPassword(input.currentPassword, user.password_hash);
      if (!current.valid) {
        throw invalid('currentPassword', 'incorrect', 'The current password is not correct.');
      }
      const problems = checkPassword(input.newPassword, {
        username: user.username,
        currentPassword: input.currentPassword,
      });
      if (problems.length > 0) {
        throw new AppError('validation_failed', 'The new password is not acceptable.', {
          fieldErrors: problems.map((code) => ({
            field: 'newPassword',
            code,
            message: PASSWORD_PROBLEM_MESSAGES[code],
          })),
        });
      }
      await trx
        .updateTable('app_user')
        .set({
          password_hash: await hashPassword(input.newPassword),
          must_change_password: false,
          password_changed_at: now,
          version: sql<number>`version + 1`,
        })
        .where('id', '=', user.id)
        .execute();
      await trx
        .updateTable('session')
        .set({ revoked_at: now })
        .where('user_id', '=', user.id)
        .where('id', '!=', sha256(input.keepSessionToken))
        .where('revoked_at', 'is', null)
        .execute();
      await record(ctx, {
        action: 'auth.password_changed',
        targetType: 'user',
        targetId: user.id,
        actor: { type: 'user', id: user.id, label: user.username },
      });
    });
  }

  // ---------------------------------------------------------------- directory

  async listActiveUsers(): Promise<{ id: string; displayName: string }[]> {
    const rows = await this.deps.db
      .selectFrom('app_user')
      .select(['id', 'display_name'])
      .where('active', '=', true)
      .orderBy('display_name')
      .orderBy('username')
      .execute();
    return rows.map((row) => ({ id: row.id, displayName: row.display_name }));
  }

  // ---------------------------------------------------------------- operator commands

  async createUser(
    input: { username: string; displayName: string },
    actor: AuditActor,
  ): Promise<{ id: string; username: string; oneTimePassword: string }> {
    const username = input.username.trim().toLowerCase();
    const displayName = input.displayName.trim();
    if (!USERNAME_PATTERN.test(username)) {
      throw invalid(
        'username',
        'invalid_format',
        'Use 3 to 64 characters: a-z, 0-9, dot, underscore or hyphen.',
      );
    }
    if (displayName.length < 1 || displayName.length > 100) {
      throw invalid('displayName', 'out_of_range', 'The display name must be 1 to 100 characters.');
    }
    const oneTimePassword = generateOneTimePassword();
    const passwordHash = await hashPassword(oneTimePassword);
    const id = randomUUID();
    try {
      await this.deps.uow.run(async (ctx) => {
        const taken = await ctx.trx
          .selectFrom('app_user')
          .select('id')
          .where(sql<string>`lower(username)`, '=', username)
          .executeTakeFirst();
        if (taken) throw invalid('username', 'taken', 'That username is already in use.');
        await ctx.trx
          .insertInto('app_user')
          .values({
            id,
            username,
            display_name: displayName,
            password_hash: passwordHash,
            must_change_password: true,
            active: true,
            failed_attempts: 0,
            locked_until: null,
            last_login_at: null,
            password_changed_at: ctx.now,
            created_at: ctx.now,
            deactivated_at: null,
            version: 1,
          })
          .execute();
        await record(ctx, {
          action: 'user.created',
          targetType: 'user',
          targetId: id,
          after: { username, displayName },
          actor,
        });
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw invalid('username', 'taken', 'That username is already in use.');
      }
      throw error;
    }
    return { id, username, oneTimePassword };
  }

  async deactivateUser(username: string, actor: AuditActor): Promise<void> {
    await this.deps.uow.run(async (ctx) => {
      const user = await this.findForUpdate(ctx, username);
      if (!user.active) return;
      await ctx.trx
        .updateTable('app_user')
        .set({ active: false, deactivated_at: ctx.now, version: sql<number>`version + 1` })
        .where('id', '=', user.id)
        .execute();
      await this.revokeAllSessions(ctx, user.id);
      // Inside the transaction: if a handler fails, the user stays active and signed in.
      for (const handler of this.deps.ports.all(UserLifecycleHandlerPort)) {
        await handler.onDeactivated(ctx.trx, user.id);
      }
      ctx.events.add({ type: 'user.deactivated', ids: { userId: user.id } });
      await record(ctx, {
        action: 'user.deactivated',
        targetType: 'user',
        targetId: user.id,
        after: { username: user.username },
        actor,
      });
    });
  }

  /** The way to unblock a locked account early, too: it clears the lock and ends every session. */
  async resetPassword(username: string, actor: AuditActor): Promise<{ oneTimePassword: string }> {
    const oneTimePassword = generateOneTimePassword();
    const passwordHash = await hashPassword(oneTimePassword);
    await this.deps.uow.run(async (ctx) => {
      const user = await this.findForUpdate(ctx, username);
      await ctx.trx
        .updateTable('app_user')
        .set({
          password_hash: passwordHash,
          must_change_password: true,
          failed_attempts: 0,
          locked_until: null,
          password_changed_at: ctx.now,
          version: sql<number>`version + 1`,
        })
        .where('id', '=', user.id)
        .execute();
      await this.revokeAllSessions(ctx, user.id);
      await record(ctx, {
        action: 'user.password_reset',
        targetType: 'user',
        targetId: user.id,
        after: { username: user.username },
        actor,
      });
    });
    return { oneTimePassword };
  }

  async listUsersForOperator(): Promise<
    {
      username: string;
      displayName: string;
      active: boolean;
      locked: boolean;
      mustChange: boolean;
    }[]
  > {
    const rows = await this.deps.db
      .selectFrom('app_user')
      .selectAll()
      .orderBy('username')
      .execute();
    const now = Date.now();
    return rows.map((row) => ({
      username: row.username,
      displayName: row.display_name,
      active: row.active,
      locked: row.locked_until !== null && row.locked_until.getTime() > now,
      mustChange: row.must_change_password,
    }));
  }

  // ---------------------------------------------------------------- cleanup

  /** Removes sessions that ended or expired more than seven days before `now`. Retention role only. */
  async purgeExpiredSessions(retentionDb: Db, now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - SESSION_KEEP_DAYS * 86_400_000);
    const result = await retentionDb
      .deleteFrom('session')
      .where((eb) => eb.or([eb('revoked_at', '<', cutoff), eb('idle_expires_at', '<', cutoff)]))
      .executeTakeFirst();
    return Number(result.numDeletedRows);
  }

  // ---------------------------------------------------------------- helpers

  private async findForUpdate(ctx: TxContext, username: string) {
    const user = await ctx.trx
      .selectFrom('app_user')
      .selectAll()
      .where(sql<string>`lower(username)`, '=', username.trim().toLowerCase())
      .forUpdate()
      .executeTakeFirst();
    if (!user) throw new AppError('not_found', `There is no user "${username}".`);
    return user;
  }

  private async revokeAllSessions(ctx: TxContext, userId: string): Promise<void> {
    await ctx.trx
      .updateTable('session')
      .set({ revoked_at: ctx.now })
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .execute();
  }
}
