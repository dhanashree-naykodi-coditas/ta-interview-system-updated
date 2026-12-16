# Change Control

| | |
|---|---|
| Status | Draft v0.1 (Phase 4, in review) |
| Applies | From G1 approval (2026-12-15) onward |

A requirement, rule, design or decision that was approved is changed only through this process, **before** any code changes.

## 1. Classes of change

| Class | Examples | What is needed |
|---|---|---|
| **Minor** | Typo; clearer wording; fixing a broken link; no change to behaviour or scope | Edit the document and raise its version. No change request. |
| **Standard** | A rule changes inside the approved scope; a new edge case with a defined behaviour; a new acceptance criterion; a module-level design change | A change request (CR) and your approval. |
| **Major** | New or removed feature; change to the architecture, technology, security or privacy approach; any deviation from the original brief; anything that reopens a closed gate | A CR, an ADR where a technical decision is involved, a re-run of the affected reviews, and your explicit approval. |

## 2. Steps

1. **Raise** a CR using the template below. Add it to the log.
2. **Assess impact** across: requirement, rule, edge-case and criterion IDs; owning and dependent modules; shared contracts; database and API; tests; security and privacy; schedule.
3. **Update the documents** as drafts, mark them with the CR ID, and re-run `python tools/check_docs.py`.
4. **Approve**: you decide. Record the decision in the log. For Major changes, record the ADR and the re-review result.
5. **Implement** only after approval. The code change cites the CR ID.
6. **Close** the CR when documents, code and tests agree.

## 3. Change request template

```
CR-nnn: <title>
Raised: <date> by <who>       Class: Minor | Standard | Major
Reason: <why the change is needed>
Change: <what exactly changes, old -> new>
Affects: <requirement / rule / criterion / edge-case IDs>
Modules: <codes>              Contracts, DB, API: <yes/no, which>
Tests: <new or changed>       Security/privacy: <impact>
Alternatives: <considered>    Effort/schedule: <estimate>
Decision: <approved / rejected / deferred> by <who> on <date>
```

## 4. Change log

| ID | Date | Class | Title | Decision | Status |
|---|---|---|---|---|---|
| CR-001 | 2026-12-15 | Minor | Alert rules from the G2 design decisions: no push for a candidate who arrives after the effective end (BR-N-01); fall back to all subscribers when the assigned TA is unreachable (BR-N-03); default assigned TA is the creator (BR-N-09). Affects FR-NOT-01, FR-NOT-05, FR-INT-01; AC-FR-NOT-01-2, AC-FR-NOT-05-2, AC-FR-INT-01-2; EC-NOT-19, EC-NOT-20. Modules NOT, INT, TIME. No API change; alert recipient mode gains `fallback`. | Approved by you (DEC-31, DEC-32, DEC-33) | Documents updated; implementation pending |
| CR-002 | 2026-12-16 | Minor | Phase 6 refinements to the G2 baseline, found while writing the module designs. (1) Five ports instead of upward calls: `CandidateReferenceHandler`, `VisitStateReader`, `ExtensionCountProvider`, `VisitLifecycleHandler`, `UserLifecycleHandler`. (2) Overrun scan runs through TIME and NOT using INT and VIS reads instead of one cross-table SQL statement (architecture §9 step 1). (3) Retention is id-based, driven by `INT.listPurgeable`, in a fixed order; setting `retention_run_hour` added. (4) Columns: `session.csrf_token`, `interview.reschedule_reason`, `interview.past_reason`, `visit_correction.kind`, `audit_record.scrubbed_at` and `reason`. (5) Endpoints: `GET /users`, `GET /candidates/{id}/visits`, `GET /interviews`, `GET /check-in/expected`; `GET /settings/public` requires a session; `POST /interviews/{id}/delay` semantics (MS-INT-11). (6) `ta_retention` role also has INSERT on `audit_record`. (7) Photo upload is allowed only while the visit is open. Behaviour seen by users is unchanged except the clarifications C-01 to C-08 in `spec-review.md`. Modules affected: all. | Approved with G3 on 2026-12-16 (DEC-39) | Approved |
| CR-003 | 2026-12-16 | Minor | Found while building the M1 screens (approved scope). (1) `GET /auth/session` also returns `serverTime`, an additive field, so the idle countdown and the warning at two minutes use the server's clock, not the browser's. (2) New optional setting `WEB_ROOT`: the directory of the built web app, served from the API's origin (T-PLAT-16); the image sets it, development leaves it unset. Modules: AUTH, PLAT, SET. Approval: with the M1 review (G5) |
| CR-004 | 2026-12-16 | Minor | Refinements found while building M2 (candidates and interviews), inside approved scope. (1) `name_in_use` (409) added to the error codes for a duplicate active interviewer name. (2) Candidate search with fewer than 2 characters returns 200 with `{items: [], hint}` and not 422, so the screen can show a hint without an error. (3) `POST /interviews` returns 200 with the existing record when the same candidate, interviewer and start already exist, and 201 for a new one. (4) A shared `idempotently` helper wraps every write route. (5) The delay dialog (F6) is deferred to M3, because it needs the visit state from the VIS module built there. (6) `libphonenumber-js` is added, which `docs/technology-stack.md` already lists. | CAND, INT, API | Approved with M2 at G5, 2026-12-16 |
| CR-005 | 2026-12-16 | Minor | Refinements found while building M3 (visits, check-in, extensions), inside approved scope. (1) Corrections are sent as `kind` (`check_in_time`, `check_out_time`, `reopen`, `void`) with `reason` and the new time, not `void: true`. (2) `POST /interviews/{id}/check-in` returns 201 for a new visit and 200 with `alreadyCheckedIn: true` for a repeat; the body is `noticeShown?` and `confirm?: ["early_check_in"]`. (3) New `GET /check-in/expected`: today's Expected interviews with masked contact details, for the check-in screen. (4) `PHOTO_KEYS` is optional: unset means photos are off and `PUT /visits/{id}/photo` returns `not_ready` (503); the first key is the active one, so `PHOTO_ACTIVE_KEY_ID` is not needed. (5) `VisitLifecycleHandler.onVoided` receives the transaction context `(ctx, visit)` so the photo is deleted in the same transaction. (6) The EXT integration test lives in `apps/api/test/integration/` because EXT may not import CAND. (7) The web client gains `putBytes` for the photo upload; the history table cells carry `data-label` for small screens (also applied to the audit table). (8) VIS gains internal `getVisitForUpdate` and `visitIdsForCandidate`, and `assertExportRange` is shared by the export and its route. | VIS, CHK, EXT, SET, API, web | Approved with M3 at G5, 2026-12-16 |
| CR-006 | 2026-12-16 | Minor | Refinements found while building M4 (time tracking and notifications), inside approved scope and trimmed to the essentials at your request. (1) `invalid_subscription` (422) added to the error codes. (2) Delivery makes its own HTTPS call after `web-push` has encrypted and signed it, so redirects are refused and a 10 s timeout applies. (3) New environment variables `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_HOST_ALLOWLIST`, `PUSH_ALLOW_LOOPBACK` (tests only). (4) The notification opens `/interviews/<id>?ack=<alertId>`, and the page acknowledges the alert. (5) `TIME` is a service with one function, `scanOverruns`; `timeFacts`, `staleOpenVisits` and the client countdown helper move to M5 with the dashboard. (6) `POST /auth/logout` now removes the pushing browser's subscription when `pushEndpoint` is sent. (7) The test-notification limit is counted in memory. Contracts: error table, `push.ts`. DB: migration 0010. | Approved with M4 at G5 | Approved |
| CR-007 | 2026-12-16 | Minor | Refinements found while building M5 (dashboard and retention), trimmed to the essentials at your request. (1) The dashboard response has no `ETag` or `304` and no `stillInEarlierDay` banner yet; rows carry `alert` and `actions` as designed. (2) `DASH` reads the database clock for "now" and takes the office zone and late threshold from SET. (3) New optional setting `DATABASE_URL_RETENTION`: unset, the worker logs a warning and the retention run is off. (4) `PRIV` calls INT's existing `listPurgeable` (reschedule chains, open visits) and a new `NOT.purge`; alerts older than `retention_history_days` go with their interviews, so `retention_notification_days` is not applied separately. (5) A dry run counts interviews only. (6) Erasure, access export and the operator runbook (T-PRIV-04, 05, 07) are not built. Contracts: `dashboard.ts`. DB: migration 0011. | Approved with M5 at G5 | Approved |
| CR-008 | 2026-12-16 | Minor | Finishing PRIV after M5. (1) `candidate erase` also covers records merged into the candidate, refuses while anyone in that family is IN, supports `--dry-run yes`, and can be re-run to finish an interrupted audit scrub. (2) `candidate export` omits visit corrections (reasons) and prints a correction-free visit summary; photo existence only. (3) New command `retention run [--dry-run yes]`. (4) Migration 0012 narrows the retention role's read on `candidate` to `id, created_at, merged_into_id, anonymised_at`, making PRIV design section 6 true. (5) The erasure and export commands are registered only when `DATABASE_URL_RETENTION` is set. | Approved with this work at G5 | Approved |

Decisions made during the Phase 2 question rounds are in the decision log (`DEC-01` to `DEC-27`), not here; they were part of reaching G1.
