# AUD — Audit & Activity Logs: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../architecture.md](../../architecture.md) §13 · [../../database-design.md](../../database-design.md) §5 · ADR-0006 · ADR-0013 |

> Single home for this module's operations and event catalogue. The baseline table definition is in database-design §5; this file adds what is specific to the module.

## 1. Overview and boundaries
AUD owns the `audit_record` table and the application logger. It calls no other module. Every module calls `record`. It never decides whether something should be audited; callers do, from the catalogue.

## 2. Operations
| Operation | Parameters | Result | Notes |
|---|---|---|---|
| `record(tx, event)` | `event = { action, targetType, targetId, before?, after?, reason? }`; actor and request id come from the request context (SC-3) | void | Inserts in the caller's transaction. Rejects an `action` not in the catalogue (compile-time and runtime). |
| `search(filters, cursor, limit)` | actor, action, target type, target id, from, to | page of records + `nextCursor` | Read-only, ordered by `id` descending (`id` gives total order) |
| `purgeOlderThan(cutoff)` | cutoff instant | row count | Used only by PRIV through the `ta_retention` role |
| `scrubPersonalValues(targetType, targetId)` | target | row count | Used only by PRIV and the operator erasure through `ta_retention`; replaces personal fields in `before`/`after` with a marker and sets `scrubbed_at` |

`audit_record` gains a nullable `scrubbed_at` column (baseline §5 updated accordingly) and a `reason` column for the free-text reason given with corrections, cancellations and merges.

## 3. Action catalogue
`<area>.<verb>` in the past tense. Owner = module that records it.

| Owner | Actions |
|---|---|
| AUTH | `auth.login_succeeded`, `auth.login_failed`, `auth.locked`, `auth.logout`, `auth.password_changed`, `user.created`, `user.deactivated`, `user.password_reset` |
| SET | `setting.changed` |
| CAND | `candidate.created`, `candidate.updated`, `candidate.merged`, `candidate.erased` |
| INT | `interviewer.created`, `interviewer.updated`, `interviewer.deactivated`, `interview.created`, `interview.updated`, `interview.cancelled`, `interview.rescheduled`, `interview.delayed` |
| CHK | `photo.uploaded`, `photo.viewed`, `photo.deleted`, `photo.expired` |
| VIS | `visit.checked_in`, `visit.checked_out`, `visit.corrected`, `visit.voided`, `visit.exported` |
| EXT | `extension.granted` |
| NOT | `push.subscribed`, `push.unsubscribed`, `push.test_sent`, `alert.created`, `alert.acknowledged` |
| PRIV | `retention.run` |
| operator | `operator.command` (recorded with the command name and arguments without secrets) |

Adding an action means adding it here and in the `AuditAction` type in the same change.

## 4. Event shape (SC-4)
As in database-design §5. `before` and `after` hold only changed fields. Values are JSON; text longer than 500 characters is truncated with a marker. Contact fields (email, phone) are included only when they are what changed.

## 5. Application logging
- Library: pino through Fastify. One JSON object per line on stdout.
- Always present: `time`, `level`, `msg`, `requestId`, `module`, `userId` (when known), `route`, `status`, `durationMs`.
- **Redaction list** (replaced by `[redacted]`): request and response bodies, `authorization`, `cookie`, `set-cookie`, `x-csrf-token`, any field named `password`, `passwordHash`, `token`, `p256dh`, `auth`, `endpoint`, `ciphertext`, `email`, `phone`, `fullName`, `notes`. Query strings are not logged (only the route pattern).
- Levels: `error` = a person must look; `warn` = unusual but handled; `info` = lifecycle and request line; `debug` off in production.
- A test feeds objects containing each forbidden field through the logger and asserts none appears in the output (EC-PRV-04).

## 6. API
| Method and path | Purpose | Notes |
|---|---|---|
| `GET /audit?actorId=&action=&targetType=&targetId=&from=&to=&cursor=&limit=` | Browse the audit log | Cursor paging, default 50, maximum 200. No write endpoint exists. |

Response item: `{ id, occurredAt, actorType, actorLabel, action, targetType, targetId, before, after, reason, requestId }`. The IP address is not returned to the UI.

## 7. Database
Baseline in database-design §5. Grants: `ta_app` has `INSERT` and `SELECT` on `audit_record` and `USAGE` on its sequence, nothing else; `ta_retention` has `SELECT`, `INSERT` (the daily job audits `photo.expired` and `retention.run`), `DELETE` and `UPDATE (before, after, scrubbed_at)`. A migration test asserts that an `UPDATE` or `DELETE` as `ta_app` fails.

## 8. Errors
Audit insert failure → transaction rolled back → 500 `internal_error` with the request id; the cause goes to the log at `error` level. Unknown action name → programming error caught by the type system and by a runtime check in tests.

## 9. Security and privacy
Audit is personal data; it follows the one-year retention and the erasure scrub. The audit screen is available to any signed-in TA user (BR-R-01).

## 10. Performance
Single-row insert in the caller's transaction (negligible). Search uses the indexes in database-design §5; with about 75 000 interviews a year and a handful of rows per interview, the table stays in the low millions.

## 11. Alternatives considered
Audit as log lines only (rejected: can be lost or altered); hash chaining (deferred to OQ-34); a separate audit database (rejected: breaks atomicity). See ADR-0013.

## Implementation notes (M1, 2026-12-16)

- `GET /audit` is registered in `apps/api/src/http/routes/audit.ts`. It logs the names of the filters used and never their values, and writes no audit row of its own.
- `scrubPersonalValues` does not audit itself; the caller records `candidate.erased` (see [../PRIV/design.md](../PRIV/design.md)).
