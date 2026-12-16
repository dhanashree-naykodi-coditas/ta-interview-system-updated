# PRIV — Privacy & Retention: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design and security review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../database-design.md](../../database-design.md) §7 · [../../security-design.md](../../security-design.md) · ADR-0013 |

> Single home for the retention job, `retention_run` and the erasure and export commands.

## 1. Overview and boundaries
PRIV owns `retention_run` and nothing else. It never deletes rows itself: it calls the owning module's retention operation, using the `ta_retention` database role for the connection (`DATABASE_URL_RETENTION`). All other modules use `ta_app`.

## 2. Data
**`retention_run`**: `id`, `started_at`, `finished_at null`, `outcome` (`running`, `ok`, `partial`, `failed`), `counts jsonb`, `error text null` (short code, no personal data).

## 3. The daily run
Triggered by the worker tick: if the office-zone clock has passed `retention_run_hour` and no `retention_run` with `outcome in ('ok','partial')` started today, try `pg_try_advisory_lock(<constant>)`; if not acquired, skip.

Steps, each in batches of at most 1 000 ids per transaction, so the run is resumable and holds no long locks:

| # | Step | Owner call | Rule |
|---|---|---|---|
| 1 | Expired photos | `CHK.purgeExpiredPhotos(now)` | `expires_at` passed and visit closed (AC-FR-PRIV-03-1) |
| 2 | Interview batches | `ids = INT.listPurgeable(cutoffHistory, 1000)`, then `EXT.purge(ids)`, `NOT.purge(ids)`, `VIS.purge(ids)`, `INT.purge(ids)` in that order | start older than the history window; no open visit |
| 3 | Unreferenced candidates | `CAND.purgeUnreferenced(cutoffHistory)` | no interview left and created before the cutoff |
| 4 | Audit rows | `AUD.purgeOlderThan(cutoffAudit)` | older than the audit window |
| 5 | Sessions and idempotency records | `AUTH.purgeExpiredSessions(now)`, platform idempotency purge | expired sessions (kept 7 days after end), keys older than 24 h |
| 6 | Record | update `retention_run` with counts; `AUD.record(retention.run)` | |

Steps 2 repeats until `listPurgeable` returns nothing or the run's time budget (30 minutes) ends (then `partial`; the next day continues). Cutoffs are `now − retention_*_days` from SET (365, 365, 365, photos 7).

**Order matters:** extensions, alerts and visits reference interviews, so they go first; candidates last. The order is covered by a test on a fully populated database (TC-PRIV-03).

Failure in one step marks the run `partial` or `failed`, logs an `error`, and continues with later independent steps (a failed photo purge must not stop the audit purge). Monitoring (Phase 10) alerts when no `ok` run exists in the last 36 hours.

## 4. Erasure `candidate erase --id ID --reason TEXT`
**AUD's `scrubPersonalValues` writes no audit row of its own (RV-M1-05), so the erasure command must record `candidate.erased` itself, in the same unit of work.** One transaction on the application connection plus the retention connection for the audit scrub:

1. `CAND.get(id)`; refuse if the candidate has an open visit (`candidate_has_open_visit`) or is already anonymised.
2. `CHK.deletePhotosForCandidate(tx, id)`.
3. `INT.scrubNotes(tx, id)`.
4. `AUD.scrubPersonalValues('candidate', id)` and for the candidate's interviews and visits (replaces personal values in `before` and `after` with a marker, sets `scrubbed_at`).
5. `CAND.anonymise(tx, id)`.
6. `AUD.record(candidate.erased, reason)` (target id only, no personal values).
7. Print a summary (counts) to the terminal.

Merged duplicates of the candidate (records whose `merged_into_id` is this id) are anonymised in the same command.

## 5. Access export `candidate export --id ID`
Prints JSON: candidate fields; interviews (times, interviewer name, status, round, location, notes); visits (check-in and check-out, late minutes, corrections with reasons); extension counts; whether a photo exists. It does not print photo bytes. Records `operator.command`.

## 6. Failure and safety
`--dry-run` for the retention job and for erasure prints what would be removed without changing anything. Every command asks for the operator name (AUTH harness). The retention role cannot read candidate contact details except through the operations above (it has only the grants in database-design §7).

## 7. Security and privacy
This is the module that makes the data-minimisation promises true: its tests are part of the G4 privacy review. Run output and logs contain counts and ids only. The runbook (written with Phase 10) states who may request, how identity is checked, how long the operator has to act (to be set by the organisation, OQ-27), and that backups age out under the backup policy (EC-PRV-03).

## 8. Performance
At about 75 000 interviews a year the daily purge handles roughly 200 interviews a day in one or two batches; the first run after go-live has nothing to delete. A catch-up run of a year's data is bounded by the batch size and time budget.

## 9. Alternatives considered
Database-level `ON DELETE CASCADE` for everything (hides ordering, makes accidental mass deletion easier, bypasses module ownership); a cron job outside the application (a second scheduler to run and monitor, ADR-0007 already provides the worker); partitioned tables dropped by date (over-engineering at this size).
