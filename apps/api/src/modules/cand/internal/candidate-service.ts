import { randomUUID } from 'node:crypto';
import { sql, type Selectable, type Transaction } from 'kysely';
import {
  DUPLICATE_CANDIDATE_WARNING,
  type CandidateCreateInput,
  type CandidateListItem,
  type CandidateMergeResult,
  type CandidateSearchResult,
  type CandidateUpdateInput,
  type CandidateView,
  type DuplicateMatch,
  type DuplicateReason,
  type FieldError,
} from '@ta/contracts';
import type { Db } from '../../../platform/db.js';
import { AppError } from '../../../platform/errors.js';
import { definePort, type PortRegistry } from '../../../platform/ports.js';
import type { Actor } from '../../../platform/request-context.js';
import type { Database, CandidateTable } from '../../../platform/schema.js';
import type { TxContext } from '../../../platform/unit-of-work.js';
import { record } from '../../aud/index.js';
import { maskEmail, maskPhone, nameKey, normaliseEmail, normalisePhone } from './normalise.js';

/** A name is "similar" at this trigram similarity (MS-CAND-04). Strict on purpose: it flags near-identical spellings. */
const SIMILAR_NAME = 0.8;
const MAX_DUPLICATE_MATCHES = 5;
const MAX_SEARCH_RESULTS = 20;
const MIN_SEARCH_LENGTH = 2;
const ERASED_NAME = 'Erased candidate';

type Row = Selectable<CandidateTable>;
type Executor = Db | Transaction<Database>;

/**
 * The questions merge needs answered by modules above CAND (docs/modules/CAND/design.md section 6).
 * INT and VIS implement it and register in the composition root; CAND never imports them.
 */
export interface CandidateReferenceHandler {
  hasOpenVisit(trx: Transaction<Database>, candidateId: string): Promise<boolean>;
  repoint(
    trx: Transaction<Database>,
    fromId: string,
    intoId: string,
  ): Promise<{ readonly interviews?: number; readonly visits?: number }>;
}
export const CandidateReferenceHandlerPort = definePort<CandidateReferenceHandler>(
  'CandidateReferenceHandler',
);

export interface CandidateServiceDeps {
  readonly db: Db;
  readonly ports: PortRegistry;
}

const blankToNull = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

export function toView(row: Row): CandidateView {
  const anonymised = row.anonymised_at !== null;
  return {
    id: row.id,
    fullName: anonymised ? ERASED_NAME : row.full_name,
    email: anonymised ? null : row.email,
    phone: anonymised ? null : row.phone,
    mergedInto: row.merged_into_id,
    anonymised,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const toListItem = (row: Pick<Row, 'id' | 'full_name' | 'email' | 'phone'>): CandidateListItem => ({
  id: row.id,
  name: row.full_name,
  emailMasked: maskEmail(row.email?.toLowerCase() ?? null),
  phoneMasked: maskPhone(row.phone),
});

/** `%`, `_` and `\` typed by a user must match themselves in LIKE, not act as wildcards. */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Candidates (docs/modules/CAND/design.md): create, edit, read, search and the duplicate check. Every
 * write takes the caller's transaction, so the change and its audit row commit together.
 */
export class CandidateService {
  constructor(private readonly deps: CandidateServiceDeps) {}

  /** Validates and normalises the name and contacts of a create or an edit. */
  private checkFields(fullName: string, contacts: { email: string | null; phone: string | null }) {
    const errors: FieldError[] = [];
    const name = fullName.trim();
    if (name.length < 1 || name.length > 200) {
      errors.push({
        field: 'fullName',
        code: 'out_of_range',
        message: 'Enter a name of 1 to 200 characters.',
      });
    }
    let emailNorm: string | null = null;
    let phoneE164: string | null = null;
    if (contacts.email !== null) {
      emailNorm = normaliseEmail(contacts.email);
      if (emailNorm === null) {
        errors.push({
          field: 'email',
          code: 'email_invalid',
          message: 'Enter a valid email address.',
        });
      }
    }
    if (contacts.phone !== null) {
      phoneE164 = normalisePhone(contacts.phone);
      if (phoneE164 === null) {
        errors.push({
          field: 'phone',
          code: 'phone_invalid',
          message: 'Enter a valid phone number.',
        });
      }
    }
    if (contacts.email === null && contacts.phone === null) {
      errors.push({
        field: 'email',
        code: 'contact_required',
        message: 'Enter an email address or a phone number.',
      });
    }
    if (errors.length > 0) {
      throw new AppError('validation_failed', 'One or more fields are invalid.', {
        fieldErrors: errors,
      });
    }
    return { name, email: contacts.email, emailNorm, phone: contacts.phone, phoneE164 } as const;
  }

  /** Active candidates that look like this one, strongest reason first (design section 4). */
  async findDuplicates(
    executor: Executor,
    input: { fullName: string; emailNorm: string | null; phoneE164: string | null },
    excludeId?: string,
  ): Promise<DuplicateMatch[]> {
    const key = nameKey(input.fullName);
    const result = await sql<{
      id: string;
      full_name: string;
      email: string | null;
      phone: string | null;
      same_email: boolean;
      same_phone: boolean;
    }>`
      SELECT id, full_name, email, phone,
             (${input.emailNorm}::text IS NOT NULL AND email_norm = ${input.emailNorm}) AS same_email,
             (${input.phoneE164}::text IS NOT NULL AND phone_e164 = ${input.phoneE164}) AS same_phone
      FROM candidate
      WHERE merged_into_id IS NULL AND anonymised_at IS NULL
        AND (${excludeId ?? null}::uuid IS NULL OR id <> ${excludeId ?? null}::uuid)
        AND (
          (${input.emailNorm}::text IS NOT NULL AND email_norm = ${input.emailNorm})
          OR (${input.phoneE164}::text IS NOT NULL AND phone_e164 = ${input.phoneE164})
          OR (lower(full_name) % ${key} AND similarity(lower(full_name), ${key}) >= ${SIMILAR_NAME})
        )
      ORDER BY same_email DESC, same_phone DESC, full_name
      LIMIT ${MAX_DUPLICATE_MATCHES}
    `.execute(executor);
    return result.rows.map((row) => {
      const reason: DuplicateReason = row.same_email
        ? 'same_email'
        : row.same_phone
          ? 'same_phone'
          : 'similar_name';
      return { ...toListItem(row), reason };
    });
  }

  private requireAcknowledged(matches: DuplicateMatch[], confirm: readonly string[] | undefined) {
    if (matches.length === 0 || confirm?.includes(DUPLICATE_CANDIDATE_WARNING)) return;
    throw new AppError(
      'confirmation_required',
      'This may be a candidate who is already recorded. Check the matches, or confirm to save anyway.',
      { warnings: [{ code: DUPLICATE_CANDIDATE_WARNING, matches }] },
    );
  }

  async create(ctx: TxContext, actor: Actor, input: CandidateCreateInput): Promise<CandidateView> {
    const fields = this.checkFields(input.fullName, {
      email: blankToNull(input.email),
      phone: blankToNull(input.phone),
    });
    const matches = await this.findDuplicates(ctx.trx, {
      fullName: fields.name,
      emailNorm: fields.emailNorm,
      phoneE164: fields.phoneE164,
    });
    this.requireAcknowledged(matches, input.confirm);

    const row = await ctx.trx
      .insertInto('candidate')
      .values({
        id: randomUUID(),
        full_name: fields.name,
        email: fields.email,
        email_norm: fields.emailNorm,
        phone: fields.phone,
        phone_e164: fields.phoneE164,
        created_by: actor.userId,
        created_at: ctx.now,
        updated_at: ctx.now,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    await record(ctx, {
      action: 'candidate.created',
      targetType: 'candidate',
      targetId: row.id,
      after: { fullName: row.full_name, email: row.email, phone: row.phone },
      actor: { type: 'user', id: actor.userId, label: actor.username },
    });
    return toView(row);
  }

  async update(
    ctx: TxContext,
    actor: Actor,
    id: string,
    patch: CandidateUpdateInput,
  ): Promise<CandidateView> {
    const current = await ctx.trx
      .selectFrom('candidate')
      .selectAll()
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new AppError('not_found', 'There is no such candidate.');
    if (current.merged_into_id !== null || current.anonymised_at !== null) {
      throw new AppError(
        'invalid_state',
        current.merged_into_id !== null
          ? 'This candidate was merged into another record and can no longer be edited.'
          : 'This candidate record was erased and can no longer be edited.',
      );
    }
    if (current.version !== patch.version) {
      throw new AppError(
        'version_conflict',
        'Someone else changed this candidate. Reload it and try again.',
      );
    }

    const nextName = patch.fullName ?? current.full_name;
    const nextEmail = patch.email === undefined ? current.email : blankToNull(patch.email);
    const nextPhone = patch.phone === undefined ? current.phone : blankToNull(patch.phone);
    const fields = this.checkFields(nextName, { email: nextEmail, phone: nextPhone });

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const note = (key: string, was: unknown, now: unknown) => {
      if (was !== now) {
        before[key] = was;
        after[key] = now;
      }
    };
    note('fullName', current.full_name, fields.name);
    note('email', current.email, fields.email);
    note('phone', current.phone, fields.phone);
    if (Object.keys(after).length === 0) return toView(current);

    if (current.email_norm !== fields.emailNorm || current.phone_e164 !== fields.phoneE164) {
      const matches = await this.findDuplicates(
        ctx.trx,
        { fullName: fields.name, emailNorm: fields.emailNorm, phoneE164: fields.phoneE164 },
        id,
      );
      this.requireAcknowledged(matches, patch.confirm);
    }

    const row = await ctx.trx
      .updateTable('candidate')
      .set({
        full_name: fields.name,
        email: fields.email,
        email_norm: fields.emailNorm,
        phone: fields.phone,
        phone_e164: fields.phoneE164,
        updated_at: ctx.now,
        version: current.version + 1,
      })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await record(ctx, {
      action: 'candidate.updated',
      targetType: 'candidate',
      targetId: id,
      before,
      after,
      actor: { type: 'user', id: actor.userId, label: actor.username },
    });
    return toView(row);
  }

  /** One candidate by id, merged and erased ones included so old references still resolve. */
  async get(id: string): Promise<CandidateView | null> {
    const row = await this.deps.db
      .selectFrom('candidate')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    return row ? toView(row) : null;
  }

  async getMany(ids: readonly string[]): Promise<CandidateView[]> {
    if (ids.length === 0) return [];
    const rows = await this.deps.db
      .selectFrom('candidate')
      .selectAll()
      .where('id', 'in', [...ids])
      .execute();
    return rows.map(toView);
  }

  /**
   * One search box: the kind of text decides what is searched (design section 5). Results are masked
   * list rows, at most 20, best match first; merged and erased candidates never appear.
   */
  async search(text: string, limit = MAX_SEARCH_RESULTS): Promise<CandidateSearchResult> {
    const query = text.trim();
    if (query.length < MIN_SEARCH_LENGTH) {
      return { items: [], hint: 'Type at least 2 characters to search.' };
    }
    const cap = Math.min(Math.max(limit, 1), MAX_SEARCH_RESULTS);
    const active = sql<boolean>`merged_into_id IS NULL AND anonymised_at IS NULL`;
    const lower = query.toLowerCase();
    const digits = query.replace(/\D/g, '');
    const compact = query.replace(/\s/g, '');
    const mostlyDigits = digits.length >= 4 && digits.length / compact.length >= 0.6;

    let match;
    if (query.includes('@')) {
      const pattern = query.length >= 4 ? `%${likeEscape(lower)}%` : `${likeEscape(lower)}%`;
      match = sql<boolean>`email_norm LIKE ${pattern}`;
    } else if (mostlyDigits) {
      // A leading 0 is the trunk prefix ("098765 43210"); stored numbers are +91 98765 43210.
      const national = digits.replace(/^0+/, '');
      const pattern = `%${likeEscape(national || digits)}%`;
      match = sql<boolean>`replace(phone_e164, '+', '') LIKE ${pattern}`;
    } else {
      match = sql<boolean>`lower(full_name) LIKE ${`%${likeEscape(lower)}%`}`;
    }

    const startsWith = `${likeEscape(lower)}%`;
    const result = await sql<Pick<Row, 'id' | 'full_name' | 'email' | 'phone'>>`
      SELECT id, full_name, email, phone
      FROM candidate
      WHERE ${active} AND ${match}
      ORDER BY (lower(full_name) LIKE ${startsWith}) DESC,
               similarity(lower(full_name), ${nameKey(query)}) DESC,
               full_name
      LIMIT ${cap}
    `.execute(this.deps.db);
    return { items: result.rows.map(toListItem) };
  }

  /**
   * Merges `fromId` (the duplicate) into `intoId` (the survivor): references move, the duplicate stays
   * as a marked record so old links resolve (design section 6). Refused while either has an open
   * visit. Everything is one transaction: a failing handler undoes it all.
   */
  async merge(
    ctx: TxContext,
    actor: Actor,
    fromId: string,
    intoId: string,
    reason: string,
  ): Promise<CandidateMergeResult> {
    if (fromId === intoId) {
      throw new AppError('validation_failed', 'A candidate cannot be merged into itself.', {
        fieldErrors: [
          { field: 'intoId', code: 'same_candidate', message: 'Choose a different candidate.' },
        ],
      });
    }
    // Lock both rows in id order, so two merges in opposite directions cannot deadlock.
    const rows = await ctx.trx
      .selectFrom('candidate')
      .selectAll()
      .where('id', 'in', [fromId, intoId])
      .orderBy('id')
      .forUpdate()
      .execute();
    const from = rows.find((row) => row.id === fromId);
    const into = rows.find((row) => row.id === intoId);
    if (!from || !into) throw new AppError('not_found', 'There is no such candidate.');
    for (const row of [from, into]) {
      if (row.merged_into_id !== null || row.anonymised_at !== null) {
        throw new AppError(
          'invalid_state',
          'A record that was already merged or erased cannot be merged.',
        );
      }
    }

    const handlers = this.deps.ports.all(CandidateReferenceHandlerPort);
    for (const handler of handlers) {
      if (
        (await handler.hasOpenVisit(ctx.trx, fromId)) ||
        (await handler.hasOpenVisit(ctx.trx, intoId))
      ) {
        throw new AppError(
          'candidate_has_open_visit',
          'One of these candidates is checked in. Check them out before merging.',
        );
      }
    }
    let interviews = 0;
    let visits = 0;
    for (const handler of handlers) {
      const moved = await handler.repoint(ctx.trx, fromId, intoId);
      interviews += moved.interviews ?? 0;
      visits += moved.visits ?? 0;
    }

    await ctx.trx
      .updateTable('candidate')
      .set({ merged_into_id: intoId, updated_at: ctx.now, version: from.version + 1 })
      .where('id', '=', fromId)
      .execute();
    await record(ctx, {
      action: 'candidate.merged',
      targetType: 'candidate',
      targetId: fromId,
      after: { mergedInto: intoId, interviews, visits },
      reason,
      actor: { type: 'user', id: actor.userId, label: actor.username },
    });
    ctx.events.add({ type: 'candidate.merged', ids: { fromId, intoId } });
    return { survivor: toView(into), moved: { interviews, visits } };
  }

  /**
   * Erasure (PRIV): the name becomes a placeholder and the contacts are cleared; the row stays so
   * history keeps its shape. The caller (the operator command) records `candidate.erased`, with the
   * operator as the actor; it is not written here, so it is never recorded twice.
   */
  async anonymise(ctx: TxContext, id: string): Promise<void> {
    const result = await ctx.trx
      .updateTable('candidate')
      .set({
        full_name: ERASED_NAME,
        email: null,
        email_norm: null,
        phone: null,
        phone_e164: null,
        anonymised_at: ctx.now,
        updated_at: ctx.now,
      })
      .where('id', '=', id)
      .where('anonymised_at', 'is', null)
      .executeTakeFirst();
    if (Number(result.numUpdatedRows) === 0) {
      throw new AppError('not_found', 'There is no such candidate, or it was already erased.');
    }
  }

  /** Records that were merged into this one and not yet erased: erasure covers them too. */
  async listMergedInto(id: string): Promise<string[]> {
    const rows = await this.deps.db
      .selectFrom('candidate')
      .select('id')
      .where('merged_into_id', '=', id)
      .where('anonymised_at', 'is', null)
      .execute();
    return rows.map((r) => r.id);
  }

  /** Ids of candidates created before `cutoff`, oldest first: the retention job's starting list. */
  async listCreatedBefore(cutoff: Date, limit: number): Promise<string[]> {
    const rows = await this.deps.db
      .selectFrom('candidate')
      .select('id')
      .where('created_at', '<', cutoff)
      .orderBy('created_at')
      .limit(limit)
      .execute();
    return rows.map((row) => row.id);
  }

  /**
   * Deletes candidates that nothing refers to (BR-P-03). The job passes the ids it found without a
   * recent interview; one that an interview, a visit or a merged record still points at is kept (the
   * database refuses the delete), and it is counted, not an error. Runs as the retention role.
   */
  async purgeUnreferenced(
    retentionDb: Db,
    ids: readonly string[],
  ): Promise<{ deleted: number; kept: number }> {
    let deleted = 0;
    let kept = 0;
    for (const id of ids) {
      try {
        const result = await retentionDb
          .deleteFrom('candidate')
          .where('id', '=', id)
          .executeTakeFirst();
        deleted += Number(result.numDeletedRows);
      } catch (error) {
        if ((error as { code?: string }).code !== '23503') throw error; // foreign_key_violation
        kept += 1;
      }
    }
    return { deleted, kept };
  }
}
