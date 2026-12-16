# VIS — Check-out & Visit History: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-VIS-01 | Constraints hold at the database | AC-FR-CHK-09-2, EC-CHK-03 | database | Insert two non-voided visits for one interview; two open visits for one candidate; check-out before check-in | Each rejected by its constraint |
| TC-VIS-02 | Voided visits do not block a new check-in | AC-FR-CHK-09-1 | database | Void a visit, insert another for the interview | Allowed |
| TC-VIS-03 | Check-in uses server time and records the TA | AC-FR-CHK-08-1 | integration | Check in with the browser clock set an hour off | `checked_in_at` within 1 s of the database time; `checked_in_by` set |
| TC-VIS-04 | Repeat check-in is idempotent | AC-FR-CHK-09-1 | integration | Check in twice, then as another TA | One visit; response shows who and when, `alreadyCheckedIn: true` |
| TC-VIS-05 | Ten parallel check-ins | AC-FR-CHK-09-2 | concurrency | Fire 10 requests for one interview | Exactly one visit row; all responses show the same visit |
| TC-VIS-06 | Cancelled or rescheduled interview | AC-FR-CHK-09-3 | integration | Check in to each | Rejected `invalid_state`; no visit |
| TC-VIS-07 | Candidate already IN elsewhere | EC-CHK-07 | integration | Check in to a second interview while the first is open | `candidate_has_open_visit` naming the first; none created; after check-out it succeeds |
| TC-VIS-08 | Check-out | AC-FR-OUT-01-1, AC-FR-OUT-02-1 | API | Check out an IN candidate; try to send a time in the body | Visit closed with server time and TA; the field is ignored or rejected; actions disappear on the row |
| TC-VIS-09 | Check-out during overrun | AC-FR-OUT-03-1 | integration | Check out after the effective end | Succeeds; history shows the overrun minutes |
| TC-VIS-10 | Invalid and repeat check-out | AC-FR-OUT-03-2, EC-CON-02 | API | Check out an Expected interview; check out twice; race check-out and extension | `invalid_state`; second returns the same record unchanged; the later of the race sees the new state |
| TC-VIS-11 | Ports are registered and used | AC-FR-TIME-04-1 | integration | History with two extensions; void with CHK and NOT handlers registered | Count shows 2; both handlers ran inside the transaction |
| TC-VIS-12 | Correct a time | AC-FR-OUT-04-1 | integration | Correct check-out time with reason; without reason; to the future; before check-in | Valid saved with before and after in `visit_correction` and audit; others 422 |
| TC-VIS-13 | Reopen a mistaken check-out | AC-FR-OUT-04-1 | integration | Reopen; reopen when the candidate is IN elsewhere | Visit is IN again; second refused `candidate_has_open_visit` |
| TC-VIS-14 | Void a wrong check-in | EC-CHK-08 | integration | Void with reason | Interview is Expected again; photo deleted; alerts suppressed; shown as "Voided" in history; another check-in now possible |
| TC-VIS-15 | Candidate history | AC-FR-HIST-01-1 | integration | Candidate with three visits | All three with interview, interviewer, times, scheduled vs actual, extensions |
| TC-VIS-16 | Filters and paging | AC-FR-HIST-02-1, AC-FR-TIME-04-1 | integration | Date range, interviewer, candidate; page through 120 rows | Only matches; no duplicates across pages; scheduled, actual and extension count shown together |
| TC-VIS-17 | CSV export is safe and audited | AC-FR-HIST-04-1, EC-SEC-06 | integration | Candidate named `=HYPERLINK("x")`, `+1`, `-2`, `@a`; export | Cells prefixed so no formula runs; no email, phone or notes columns; `visit.exported` audited with filters and count; range over 366 days rejected |
| TC-VIS-18 | History is not editable | AC-FR-HIST-03-1 | API + review | Route inventory; try PUT, PATCH and DELETE on visits | None exist (404 or 405); only check-out and corrections change a visit |
| TC-VIS-19 | Merge repoints visits | AC-FR-CAND-04-1 | integration | Merge candidates | Visits reference the survivor |
| TC-VIS-20 | Retention keeps open visits | EC-PRV-02 | integration | Purge with an old closed and an old open visit | Closed removed with its corrections; open kept |
| TC-VIS-21 | Visit screens | AC-FR-OUT-01-1, AC-FR-HIST-02-1 | UI | Check-out confirm, correction dialog, history filters, export | Keyboard operable; reason field required; empty and error states shown |

## Coverage check
All 14 acceptance criteria and the assigned edge cases are covered.
