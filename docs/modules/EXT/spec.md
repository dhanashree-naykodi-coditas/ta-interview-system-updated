# EXT — Time Extension: Specification

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [plan.md](plan.md) · [design.md](design.md) · [tests.md](tests.md) |

## 1. Requirements owned
| ID | Priority | Module-specific clarification |
|---|---|---|
| FR-EXT-01 | Must | MS-EXT-01: one action grants exactly 15 minutes (constant); the new end is `max(current end, server now) + 15 min` (BR-T-03). |
| FR-EXT-02 | Must | MS-EXT-02: allowed only when the interview is `scheduled` and has an open, non-voided visit; rejected with `invalid_state` for Expected, OUT, cancelled and rescheduled interviews. |
| FR-EXT-03 | Must | MS-EXT-03: the count of extensions per interview is the number of `extension` rows; the third attempt fails with `extension_limit_reached`. The UI shows "1 of 2 used / 1 remaining" and disables the action at the limit with the reason shown. A rescheduled interview is a new interview with its own count of zero. |
| FR-EXT-04 | Must | MS-EXT-04: atomic by lock-then-count-then-insert in one transaction; `Idempotency-Key` header is required (missing → 422 `idempotency_key_required`); a replay returns the first response. |
| FR-EXT-05 | Must | MS-EXT-05: each extension stores who, when, old end, new end and an optional reason (up to 200 characters), and is audited as `extension.granted`. |
| FR-EXT-06 | Must | MS-EXT-06: overlap is checked for the newly occupied time only, `[max(old end, now), new end)`, against the same interviewer and the same candidate; it is a warning needing `confirm: ["interview_overlap"]`. MS-EXT-07: the pending alert for the old end is not cancelled by EXT; it is suppressed by NOT's pre-send check because the stored effective end changed, and the alert key (visit, effective end) lets a new alert be created for the new end. |

## 2. Requirements supported
FR-NOT-01 to 08 (effective end drives alerts), FR-DASH-05/06 (counts and overrun display), FR-TIME-04 (count in history).

## 3. Business rules applied
BR-E-01 to BR-E-09, BR-T-03, BR-N-02, BR-N-04, BR-I-04, BR-A-01.

## 4. Acceptance criteria
AC-FR-EXT-01-1, -02-1, -03-1, -03-2, -04-1, -04-2, -05-1, -06-1, -06-2.

## 5. Workflows
1. TA presses **Extend** → dialog shows the new end and "extension n of 2" → optional reason → confirm (with the overlap confirmation if the server asks) → row updates.
2. Retry after a network failure → same key → same result, no second extension.
3. Two TAs at once → the second waits on the lock, then sees the new count and either succeeds as extension 2 or gets the limit error.

## 6. Edge cases covered
EC-EXT-01 to EC-EXT-09, EC-CON-02.

## 7. Out of scope
Undo, longer extensions, extension before the interview starts, extension on behalf of an Expected interview.

## 8. Open questions
None.
