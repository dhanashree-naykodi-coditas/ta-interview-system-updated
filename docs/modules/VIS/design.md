# VIS — Check-out & Visit History: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../database-design.md](../../database-design.md) · [../../architecture.md](../../architecture.md) §7 · ADR-0003 · ADR-0005 |

> Single home for VIS's tables, operations and endpoints.

## 1. Overview and boundaries
VIS owns `visit` and `visit_correction`. It never calls CHK, EXT, NOT or TIME; where it must trigger something in them it uses a port (§5).

## 2. Data
**`visit`**: `id uuid`, `interview_id`, `candidate_id`, `checked_in_at timestamptz` (default `now()`), `checked_in_by`, `checked_out_at null`, `checked_out_by null`, `notice_shown bool`, `early_confirmed bool`, `late_minutes int default 0`, `voided_at null`, `voided_by null`, `void_reason null`, `created_at`, `version int`.

Constraints (baseline §4, plus the deferrable composite foreign key `(interview_id, candidate_id)` → `interview (id, candidate_id)` that keeps the denormalised `candidate_id` equal to the interview's, RV-G4-10): `UNIQUE (interview_id) WHERE voided_at IS NULL`; `UNIQUE (candidate_id) WHERE checked_out_at IS NULL AND voided_at IS NULL`; `CHECK (checked_out_at IS NULL OR checked_out_at >= checked_in_at)`; `CHECK ((voided_at IS NULL) = (voided_by IS NULL) AND (voided_at IS NULL) = (void_reason IS NULL))`.

**`visit_correction`**: `id`, `visit_id`, `corrected_by`, `corrected_at default now()`, `kind` (`check_in_time`, `check_out_time`, `reopen`, `void`; added), `reason not null`, `before jsonb`, `after jsonb`.

**Derived state** (ADR-0005): no non-voided visit → Expected (if interview `scheduled`); open visit → IN; closed visit → OUT.

## 3. Operations
| Operation | Behaviour |
|---|---|
| `recordCheckIn(tx, interview, ctx)` | `interview` was locked by the caller through `INT.getForUpdate`. Verifies status `scheduled`. If a non-voided visit exists → returns it with `alreadyCheckedIn`. Computes `late_minutes = max(0, floor((now − scheduled_start)/60s))`. Inserts. A unique violation on the candidate index is translated to `candidate_has_open_visit` (with the interview they are IN for). Audits `visit.checked_in` (photo or not is recorded by CHK's own audit). |
| `checkOut(tx, interviewId, actor)` | Locks the interview. Open visit → sets check-out; already closed → returns it unchanged (idempotent); no visit → `invalid_state`. Audits `visit.checked_out`. |
| `correct(tx, visitId, input, actor)` | Locks the interview. Applies one correction kind with reason; validates times (not future, order); writes `visit_correction`; audits `visit.corrected` or `visit.voided`; for void calls every registered `VisitLifecycleHandler.onVoided(tx, visit)`. |
| `getOpenVisit(interviewId)`, `getVisitForInterview(interviewId)`, `statesFor(interviewIds)`, `hasOpenVisit(candidateId)`, `listOpen(asOfBefore?)`, `visitsFor(interviewIds)`, `closedAmong(visitIds)` | Reads for CHK, EXT, CAND, TIME, NOT, DASH. `visitsFor` returns the non-voided visit of each interview (check-in and check-out times, late minutes); `closedAmong` returns which of the given visit ids are closed or voided. `getVisitForInterview` returns the non-voided visit or null; `statesFor` returns `expected`, `in` or `out` per interview (voided visits count as none). |
| `history(filters, cursor)` | Joined read: visit, interview, interviewer name, candidate name, scheduled minutes, actual minutes, extensions (from the port), late minutes, corrections count. |
| `exportCsv(filters, actor)` | Streams rows; writes `visit.exported` with the filters and the row count when the stream finishes. |
| `repoint(tx, fromCandidateId, intoCandidateId)` | The VIS half of the CAND port (`visit.candidate_id`). |
| `purge(tx, interviewIds)` | Retention (PRIV, after EXT and NOT): deletes the corrections and visits of those interviews; never an open visit (EC-PRV-02). The `photo` foreign key is `ON DELETE CASCADE` as a safety net (photos are normally long gone after 7 days). |

**Actual duration** = (`checked_out_at` or `now`) − `checked_in_at`. **Overrun minutes** (history) = max(0, check-out − effective end at check-out); the effective end shown is the current stored value.

## 4. API
| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `POST /interviews/{id}/check-out` | none (idempotency header optional; a repeat is naturally idempotent) | visit | 409 `invalid_state` |
| `POST /visits/{id}/corrections` | `kind`, `reason`, `checkedInAt?` / `checkedOutAt?` | visit, correction | 422 `validation_failed`, 409 `candidate_has_open_visit` (reopen), `invalid_state` |
| `GET /visits?from&to&candidateId&interviewerId&cursor&limit` | | `items[]`, `nextCursor` | 422 |
| `GET /candidates/{id}/visits` | | the same items for one candidate | 404 |
| `GET /visits/export.csv?from&to&interviewerId` | | `text/csv; charset=utf-8`, `Content-Disposition: attachment` | 422 (range over 366 days) |

(The two check-in-side visit endpoints, photo upload and view, are in CHK.)

**CSV rules:** UTF-8 with BOM for spreadsheet compatibility; header row; RFC 4180 quoting; any cell whose first character is `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'` (EC-SEC-06); times in the office zone as ISO 8601 with offset; no personal fields beyond name.

## 5. Ports (SC-7 pattern)
- `ExtensionCountProvider.countFor(interviewIds): Map<id, number>`, defined in VIS, implemented by EXT; read-only; lets history show extensions without VIS depending on EXT.
- `VisitLifecycleHandler.onVoided(tx, visit)`, defined in VIS; CHK deletes the photo, NOT marks pending alerts `suppressed`. Both happen in the voiding transaction.
- `CandidateReferenceHandler` (from CAND): VIS implements `hasOpenVisit` and `repoint`.
- `VisitStateReader` (from INT): VIS implements `hasVisit(interviewId)` returning `none`, `open` or `closed` (voided visits count as `none`); INT uses it for edit, cancel, reschedule, delay and retention rules.

All handlers are registered at start-up in the composition root; the dependency checker allows VIS to import only the port types it defines.

## 6. Events
`visit.checked_in`, `visit.checked_out`, `visit.voided`, `visit.corrected` (wake-ups for DASH and TIME only).

## 7. Concurrency
Every write locks the interview row first (`INT.getForUpdate`). The constraints are the last line of defence if a code path forgets. Ten parallel check-ins: one inserts, the rest see the existing visit and return it. Parallel check-out and extension: serialised by the lock; the later one sees the new state (EC-CON-02).

## 8. Errors
`invalid_state` (409) with a plain message ("This candidate is not checked in."); `candidate_has_open_visit` names the other interview; validation errors name the field.

## 9. Security and privacy
Names only in history and export (data minimisation, NFR-PRIV-01). Export is audited with filters and row count. History is visible to every TA user (one role). Corrections keep before and after in the database and audit, and personal values are scrubbed on erasure like any other audit data.

## 10. Performance
History uses `visit (checked_in_at)` and `(candidate_id, checked_in_at)`; a 366-day export is at most about 75 000 rows streamed in constant memory (target: first byte < 2 s).

## 11. Alternatives considered
Updating the visit in place without a correction table (loses the reason trail in the UI); VIS importing EXT for counts (cycle); soft-deleting wrong check-ins instead of void (void is the same idea but explicit, with a reason and handlers).
