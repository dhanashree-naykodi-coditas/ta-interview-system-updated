# INT — Interview Management: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../database-design.md](../../database-design.md) · [../../architecture.md](../../architecture.md) §7 · ADR-0003 · ADR-0005 |

> Single home for INT's tables, operations and endpoints.

## 1. Overview and boundaries
INT owns `interviewer` and `interview`. VIS depends on INT (wave 2 after wave 1), so INT cannot import VIS. Where INT must know whether a visit exists (edit, cancel, reschedule, delay, retention) it uses a port, `VisitStateReader { hasVisit(interviewId): 'none' | 'open' | 'closed' }`, defined in INT and implemented by VIS, registered in the composition root (same pattern as the CAND port). INT never calls CHK, EXT or NOT.

## 2. Data
**`interviewer`**: `id uuid`, `name text` (1–100), `email text null` (display only), `active bool default true`, `created_at`, `updated_at`, `version`. `UNIQUE (lower(name)) WHERE active`.

**`interview`**: `id`, `candidate_id`, `interviewer_id`, `assigned_ta_id null`, `scheduled_start timestamptz`, `scheduled_duration_min int`, `effective_end timestamptz`, `status text`, `cancel_reason text null`, `reschedule_reason text null` (added), `rescheduled_from_id null`, `rescheduled_to_id null`, `round text null`, `location text null`, `notes text null`, `past_reason text null` (added: reason for creating in the past, BR-I-07), `created_by`, `created_at`, `updated_at`, `version`.

Constraints and indexes as database-design §3 and §4. Added: `CHECK (rescheduled_to_id IS NULL OR status = 'rescheduled')`, and a foreign key from `assigned_ta_id` to `app_user` with `ON DELETE SET NULL` (users are deactivated, not deleted).

## 3. Operations
| Operation | Behaviour |
|---|---|
| `createInterview(tx, input, confirm, idempotency)` | Candidate must exist, not merged, not anonymised; interviewer active; duration 5–480; start in the past needs `reason` (BR-I-07). Sets `effective_end`, `assigned_ta_id` defaults to the actor (DEC-31; explicit null allowed). Checks overlap → warnings need `confirm`. Insert; a unique violation on the duplicate index returns the existing record (EC-DUP-05). Audit `interview.created`. |
| `updateInterview(tx, id, patch, version, confirm)` | Locks the row. If a non-voided visit exists only notes, location, round and assigned TA can change; otherwise any field. Recomputes `effective_end` when start or duration changes. Overlap warnings as in create. Audit with changed fields. |
| `cancelInterview(tx, id, reason)` | Locks row; fails with `invalid_state` if any non-voided visit exists. Sets `cancelled`. Calls the NOT port to remove pending alerts (a no-op at this point since no visit exists, kept for safety). Audit. |
| `rescheduleInterview(tx, id, input, confirm)` | Locks row; fails if a non-voided visit exists. Creates the new interview (same checks as create, except "in the past" needs a reason too), sets old `rescheduled` with `rescheduled_to_id`, new with `rescheduled_from_id`; audit both. |
| `delayInterview(tx, id, minutes, reason)` | Locks row; requires an open visit (`VisitStateReader`); moves `scheduled_start` and `effective_end` forward by `minutes` (1–240), `version` bump; overlap warning for the new range; audit `interview.delayed` with old and new values. |
| `getMany(ids)` | Read operation for TIME, NOT, DASH and VIS (id, candidate, interviewer, assigned TA, start, duration, effective end, status, linked ids). |
| `getForUpdate(tx, id)` | `SELECT … FOR UPDATE` on the interview. The only way other modules lock an interview, keeping the lock order (architecture §7). |
| `setEffectiveEnd(tx, id, newEnd, actor)` | Called by EXT only. Updates `effective_end` and `version`. Does not audit (EXT audits `extension.granted`). |
| `findOverlaps(tx, {candidateId, interviewerId, from, to, excludeId})` | Non-cancelled, non-rescheduled interviews whose [start, effective end) intersects [from, to) and share the interviewer or the candidate. Returns `{ interviewId, with: 'interviewer' \| 'candidate', start, end, candidateName?, interviewerName? }`. |
| `listForDay(dayRange, filters)` / `getWithVisit(id)` | `filters` are interviewer, candidate ids and stored status. Interview-only reads for DASH and detail screens. The combined interview-plus-visit view is built by DASH's read model (DASH is above both), and `GET /interviews/{id}` composes the visit summary in the route layer through VIS, which is allowed because routes sit above modules. |
| `repoint(tx, fromCandidateId, intoCandidateId)` | The INT half of the `CandidateReferenceHandler` port (CAND). |
| `listPurgeable(cutoff, limit)` and `purge(tx, interviewIds)` | Retention (PRIV): `listPurgeable` returns ids of interviews whose scheduled start is before the cutoff and that have no open visit (`VisitStateReader`); PRIV passes the ids to EXT, NOT and VIS first and to `purge` last, because those tables reference the interview. |
| `scrubNotes(tx, candidateId)` | Erasure (PRIV): clears `notes` (free text that may hold personal data) on the candidate's interviews. |
| Interviewer operations | `createInterviewer`, `updateInterviewer`, `listInterviewers(activeOnly)`, `deactivateInterviewer` (returns future interviews list). |

**Overlap warnings** use the warning code `interview_overlap` with `matches[]`. On extension EXT passes `from = old effective end`, `to = new effective end`, so only the newly occupied time is checked.

**Derived flags** (late, no check-in, overrun) are computed by TIME from INT and VIS data and are never stored.

## 4. API
| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `GET /interviewers?active=` | | list | |
| `POST /interviewers` | `name`, `email?` | 201 interviewer | 422, 409 `name_in_use` |
| `PATCH /interviewers/{id}` | `name?`, `email?`, `active?`, `version` | interviewer; when deactivating also `futureInterviews[]` | 409 `version_conflict`, 422 |
| `POST /interviews` | `candidateId`, `interviewerId`, `assignedTaId?` (null allowed), `start`, `durationMinutes`, `round?`, `location?`, `notes?`, `reason?`, `confirm?[]`; header `Idempotency-Key` | 201 interview (+ acknowledged warnings) | 409 `confirmation_required` (codes `interview_overlap`, `possible_duplicate_interview` not used: exact duplicates return the existing record), 422 (`past_reason_required`, `duration_out_of_range`, `candidate_unavailable`, `interviewer_inactive`) |
| `POST /interviews/conflicts` | same fields as create | `{ warnings[] }`, read-only | 422 |
| `GET /interviews/{id}` | | interview, derived status, extensions, visit summary, linked records | 404 |
| `PATCH /interviews/{id}` | fields + `version`, `confirm?` | interview | 409 `version_conflict`, `confirmation_required`; 422 `invalid_state` |
| `POST /interviews/{id}/cancel` | `reason` | interview | 409 `invalid_state` (has a visit) |
| `POST /interviews/{id}/reschedule` | `start`, `durationMinutes?`, `reason`, `confirm?` | `{ old, new }` | 409 `invalid_state`, `confirmation_required` |
| `POST /interviews/{id}/delay` | `minutes`, `reason`, `confirm?` | interview | 409 `invalid_state` (not IN) |
| `GET /interviews?candidateId=&from=&to=` | | list (for candidate detail and history links) | |

All times are ISO 8601 with offset; the server converts to UTC. Request validation by zod in `packages/contracts`.

## 5. Events
`interview.cancelled`, `interview.rescheduled`, `interview.delayed`, `interview.updated` (wake-ups for DASH; NOT re-evaluates alerts from database state, not from the event).

## 6. Errors and edge handling
- Stale edit → `version_conflict` with the current record.
- Candidate merged between form load and save → `candidate_unavailable`, with the surviving candidate offered.
- Interviewer deactivated between load and save → `interviewer_inactive`.
- Past start with no reason → 422 `past_reason_required`.
- Time zone: inputs are interpreted in the office zone when sent without offset is **not accepted**; offset required (prevents silent shifts).

## 7. Security and privacy
Notes are free text that may hold personal information; they are not logged, not in audit `before/after` beyond a "notes changed" marker, not in notifications, and are returned only to signed-in users. Output is encoded by React; the CSV export of history excludes notes.

## 8. Performance
Day view and overlap queries are index range scans. Create and edit each take one transaction with two or three small queries (target p95 ≤ 300 ms).

## 9. Alternatives considered
Storing Expected/IN/OUT on the interview (ADR-0005 rejects it: two sources of truth); moving the effective end into EXT (it would make INT's overlap check depend on EXT, a cycle); making delay a new record (adds linked records for an in-place correction).
