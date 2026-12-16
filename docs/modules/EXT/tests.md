# EXT — Time Extension: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-EXT-01 | Constraints at the database | AC-FR-EXT-03-1 | database | Insert seq 3; duplicate seq; `new_end <= old_end` | Each rejected |
| TC-EXT-02 | New end arithmetic | AC-FR-EXT-01-1, EC-EXT-05 | integration (fake clock) | End 11:00; extend at 10:50; then (fresh interview) extend at 11:20 | 11:15; 11:35; one extension row each |
| TC-EXT-03 | State rules | AC-FR-EXT-02-1, EC-EXT-03, EC-EXT-08 | API | Extend Expected, OUT, cancelled, rescheduled | Each rejected `invalid_state`; nothing stored |
| TC-EXT-04 | Third extension rejected on the server | AC-FR-EXT-03-1, EC-EXT-04 | API | Two extensions, then a third by UI call and by direct API | `extension_limit_reached`; count stays 2; end unchanged |
| TC-EXT-05 | Remaining count shown | AC-FR-EXT-03-2 | API + UI | After one extension | Row shows 1 used, 1 remaining; button enabled; after two, disabled with reason |
| TC-EXT-06 | Overlap warning on extension | AC-FR-EXT-06-1, EC-EXT-06 | integration | Interviewer's next interview starts 10 minutes after the new end window begins | 409 `confirmation_required` naming it; nothing counted; with `confirm` it succeeds |
| TC-EXT-07 | Concurrent extend with one left | AC-FR-EXT-04-1, EC-EXT-01 | concurrency | 20 parallel requests (distinct keys) when 1 remains; also 20 when 2 remain | Exactly 1 (then exactly 2) succeed; total never exceeds 2 |
| TC-EXT-08 | Idempotent retry | AC-FR-EXT-04-2, EC-EXT-02 | API | Same key twice; same key with a different body; no key | One extension, same response; second variant 422; missing key 422 `idempotency_key_required` |
| TC-EXT-09 | Audit and rejected attempts | AC-FR-EXT-05-1, EC-EXT-09 | integration | Grant one; make one fail on state; make one fail on the overlap prompt | Audit names actor, time, old and new end; failures leave no row and consume nothing |
| TC-EXT-10 | History count and retention | AC-FR-TIME-04-1 | integration | History with two extensions; purge old interview | Count shown; rows removed with the interview |
| TC-EXT-11 | Extend dialog | AC-FR-EXT-03-2 | UI | Open, confirm, overlap prompt, limit state | New end shown; keyboard operable; success announced; limit text visible |
| TC-EXT-12 | Alert moves with the extension | AC-FR-EXT-06-2, EC-EXT-07 | integration (with NOT) | Candidate overrun with a pending alert, extend before it is sent; and after it was sent | Pending alert suppressed by the pre-send check and a new one keyed to the new end; after a sent alert no repeat, a new alert for the new end only |
| TC-EXT-13 | Race with check-out | EC-CON-02 | concurrency | Extend and check out simultaneously | Serialised; whichever is second sees the new state (extension after OUT is `invalid_state`) |

## Coverage check
All 9 acceptance criteria and EC-EXT-01 to 09 are covered. TC-EXT-12 runs in Phase 9 integration testing once NOT exists.
