# VIS — Check-out & Visit History: Specification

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
| FR-CHK-08 | Must | MS-VIS-01: times are taken from the database clock inside the transaction, never from the request. The visit stores the check-in TA. |
| FR-CHK-09 | Must | MS-VIS-02: VIS enforces the invariants: one non-voided visit per interview and one open visit per candidate, by constraint, so ten simultaneous requests produce one row. A repeat returns the existing visit with `alreadyCheckedIn: true` and who and when. The eligibility rule "interview status `scheduled`" is checked by CHK before it calls VIS and re-checked inside VIS under the interview lock. |
| FR-TIME-04 | Must | MS-VIS-03: history shows scheduled duration, actual duration and the number of extensions side by side; extensions are read through the `ExtensionCountProvider` port. |
| FR-OUT-01 | Must | MS-VIS-04: check-out from a dashboard row or interview page; one confirmation. |
| FR-OUT-02 | Must | MS-VIS-05: no field in the API lets the TA supply the check-out time except through a correction. |
| FR-OUT-03 | Must | MS-VIS-06: overrun duration is not stored; it is derived from effective end and check-out time and shown in history. A repeat check-out returns the existing record with 200 and no change; check-out from Expected is `invalid_state`. |
| FR-OUT-04 | Should | MS-VIS-07: a correction can (a) set a corrected check-in time, (b) set a corrected check-out time, (c) **reopen** (clear the check-out; the visit is IN again), or (d) **void** the check-in (wrong person; the interview returns to Expected). Reason 3–500 characters, mandatory. Corrected times must not be in the future, and check-out must be after check-in. Reopen is refused if the candidate has another open visit. Voiding deletes the visit's photo and suppresses its alerts through the lifecycle port. These four options define "correct" in FR-OUT-04; confirm at G3. |
| FR-HIST-01 | Must | MS-VIS-08: per candidate, newest first, including voided visits shown as "Voided" with the reason (so the record of the mistake is not hidden). |
| FR-HIST-02 | Must | MS-VIS-09: filters date range (office-zone days), candidate, interviewer; cursor paging, 50 by default. |
| FR-HIST-03 | Must | MS-VIS-10: there is no update or delete endpoint for visits; the only write paths are check-out and corrections. |
| FR-HIST-04 | Should | MS-VIS-11: the export contains candidate name, interviewer, interview date and times, check-in and check-out, scheduled and actual minutes, extensions used, late minutes, status and a voided flag. It excludes email, phone, notes and photos (data minimisation). Max range 366 days. Confirm column set at G3. |

## 2. Requirements supported
FR-INT-07 (late minutes stored on the visit), FR-DASH-01/03 (IN/OUT state), FR-TIME-02 (actual duration), FR-OUT-05, FR-EXT-02, FR-PRIV-03.

## 3. Business rules applied
BR-C-02, BR-C-07, BR-C-08, BR-O-01 to BR-O-04, BR-T-02, BR-T-05, BR-A-01, BR-P-03.

## 4. Acceptance criteria
AC-FR-CHK-08-1, AC-FR-CHK-09-1, -09-2, -09-3, AC-FR-TIME-04-1, AC-FR-OUT-01-1, -02-1, -03-1, -03-2, -04-1, AC-FR-HIST-01-1, -02-1, -03-1, -04-1.

## 5. Workflows
1. **Record check-in** (called by CHK): lock interview → verify state → insert the visit with `now()` → audit → return.
2. **Check out:** lock interview → find open visit → set `checked_out_at = now()` and `checked_out_by` → audit.
3. **Correct:** lock interview → write a `visit_correction` row with before and after → apply → on void call handlers → audit.
4. **Browse and export:** filters → page of records, or a streamed CSV with an audit record.

## 6. Edge cases covered
EC-CHK-03, EC-CHK-07, EC-CHK-08, EC-CON-02, EC-CON-03, EC-SEC-06, EC-PRV-02 (open visits are never purged), EC-SCH-14.

## 7. Out of scope
Automatic check-out (DEC-24), bulk corrections.

## 8. Open questions
None. Clarifications MS-VIS-07 and MS-VIS-11 are listed for confirmation at G3.
