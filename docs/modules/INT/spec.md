# INT — Interview Management: Specification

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
| FR-INT-01 | Must | MS-INT-01: the stored status is only `scheduled`, `cancelled` or `rescheduled`; Expected, IN and OUT are derived from the visit (ADR-0005). MS-INT-02: notes up to 1 000 characters, location and round up to 100; notes are not shown in notifications or logs. |
| FR-INT-02 | Must | MS-INT-03: the form calls the dry-run conflict check first, then saves; the double-submit guarantee is the idempotency key plus the exact-duplicate constraint (BR-I-05, EC-DUP-05). |
| FR-INT-03 | Must | MS-INT-04: edits are allowed while the interview has no visit; once a visit exists (IN or OUT) only notes, location and round can change; time and interviewer changes use delay or reschedule. This resolves AC-FR-INT-03-2 ("rejected, or follows BR-I-03") as "rejected". Confirm at G3. |
| FR-INT-04 | Must | MS-INT-05: cancel needs a reason of 3–500 characters; blocked once any non-voided visit exists. A cancelled interview whose check-in was voided may be cancelled. |
| FR-INT-05 | Must | MS-INT-06: reschedule is allowed only while there is no visit; the new interview copies candidate, interviewer, assigned TA, duration, round, location and notes unless overridden; both records reference each other; a reason is required. |
| FR-INT-06 | Must | MS-INT-07: overlap is detected on create, edit, reschedule and (called by EXT) extension, as a warning only. Two non-cancelled interviews overlap when [start, effective end) ranges intersect and they share an interviewer or a candidate (BR-I-04). |
| FR-INT-09 | Must | MS-INT-10: names are unique among active interviewers (case-insensitive); an optional email is for display only (interviewers do not sign in and are not notified in release 1); deactivating one with future interviews is allowed and the response lists those interviews so TA can reassign (EC-SCH-10). |
| FR-TIME-01 | Must | MS-INT-11: INT computes and stores `effective_end = start + duration` on create, edit and reschedule; EXT changes it only through `setEffectiveEnd`. **Delay (clarification, BR-I-03):** a delay of N minutes (1–240) moves both `scheduled_start` and `effective_end` forward by N minutes while duration and extensions stay as they are; allowed only while the candidate is IN; each delay is audited with the reason. Confirm at G3. |

## 2. Requirements supported
FR-INT-07 and FR-INT-08 (TIME computes the late and no-check-in flags from INT data), FR-CHK-01 to 03 (what can be checked in), FR-DASH-01 (data), FR-EXT-03/05 (overlap on extension), FR-NOT-08 (cancel or reschedule removes pending alerts), FR-CAND-04 (merge), FR-PRIV-03 (retention).

## 3. Business rules applied
BR-I-01 to BR-I-08, BR-T-01 to BR-T-03, BR-T-06, BR-A-01, BR-D-03.

## 4. Acceptance criteria
AC-FR-INT-01-1, -01-2, -02-1, -03-1, -03-2, -04-1, -04-2, -05-1, -06-1, -06-2, -09-1, AC-FR-TIME-01-1.

## 5. Workflows
1. **Create:** form → conflict dry run → save with confirmations → one interview (idempotent) → audited.
2. **Reschedule:** old interview with no visit → new linked `scheduled` interview, old becomes `rescheduled`, pending alerts for the old one removed, both audited, one transaction.
3. **Cancel:** reason → status `cancelled`.
4. **Delay:** candidate IN → TA enters minutes and reason → start and effective end move → the pending alert for the old end is superseded by the new end (the alert key includes the effective end).
5. **Interviewer lifecycle:** create, rename, deactivate, reactivate.

## 6. Edge cases covered
EC-DUP-05, EC-SCH-01, EC-SCH-02 to EC-SCH-07, EC-SCH-09 to EC-SCH-11, EC-SCH-14, EC-CON-01, EC-CON-03 (stale row refresh).

## 7. Out of scope
Panels (one interviewer per interview), rooms, recurring interviews, import.

## 8. Open questions
None. Two clarifications (MS-INT-04, MS-INT-11) are listed for confirmation at G3.
