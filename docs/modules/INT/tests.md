# INT — Interview Management: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-INT-01 | Interview holds all fields | AC-FR-INT-01-1, AC-FR-TIME-01-1 | integration | Create, then read | Candidate, interviewer, date, start, duration, status; effective end = start + duration (10:00 + 45 min = 10:45) |
| TC-INT-02 | Database constraints | AC-FR-INT-01-1, EC-SCH-09 | database | Insert duration 0, 4, 481; status outside the list; cancelled without reason | All rejected by CHECK |
| TC-INT-03 | Default assigned TA | AC-FR-INT-01-2 | API + UI | Open form as user U; save unchanged; save with the field cleared | Assigned TA = U; null when cleared; changeable to another user |
| TC-INT-04 | Double submit | AC-FR-INT-02-1, EC-DUP-05 | API | Send the same create twice (same key; then different keys with identical data) | One interview each time; second response returns the existing record |
| TC-INT-05 | Past start needs a reason | EC-SCH-11, BR-I-07 | API | Create 2 hours ago without and with a reason | 422 `past_reason_required`; then saved and audited with the reason |
| TC-INT-06 | Interviewer overlap warns, does not block | AC-FR-INT-06-1, EC-SCH-06 | API | Existing 10:00–11:00 for interviewer I; create 10:30 for I | 409 `confirmation_required` naming the conflict; resend with `confirm` saves |
| TC-INT-07 | Candidate overlap warns | AC-FR-INT-06-2, EC-SCH-07 | API | Same candidate booked 10:00–11:00; second at 10:30 | Same warning with `with: candidate`; boundaries (11:00 start) do not conflict |
| TC-INT-08 | Edit before check-in | AC-FR-INT-03-1 | API | Change time of an Expected interview | Saved; audit has old and new values; effective end recomputed |
| TC-INT-09 | Edit after check-in | AC-FR-INT-03-2 | API | Change interviewer or duration while IN | 409 `invalid_state` with a hint to use delay; notes and location still editable |
| TC-INT-10 | Cancel rules | AC-FR-INT-04-1, AC-FR-INT-04-2, EC-SCH-02, EC-SCH-03 | API | Cancel Expected with reason; cancel IN; cancel with voided check-in | First: `cancelled`, hidden from default view, check-in refused; second: rejected "check out first"; third allowed |
| TC-INT-11 | Reschedule links records | AC-FR-INT-05-1, EC-SCH-04, EC-SCH-05 | API | Reschedule an Expected interview to the next day | Old `rescheduled`, new `scheduled`, each references the other, one transaction, both audited; pending alerts for old removed |
| TC-INT-12 | Delay while IN | EC-SCH-01, BR-I-03 | integration | Check in, delay by 20 minutes with reason | Start and effective end move +20; audited; a new alert key applies to the new end; delay on an Expected or OUT interview is rejected |
| TC-INT-13 | Effective end follows edits | AC-FR-TIME-01-1 | integration | Interview 10:00 for 45 min; edit duration to 60; edit start to 10:30; reschedule to the next day | 10:45, then 11:00, then 11:30, then new interview end = new start + 60; extensions are not affected by edits |
| TC-INT-14 | Inactive interviewer | AC-FR-INT-09-1 | API | Deactivate; create new interview with them; read old interviews | Not selectable (422); old interviews keep the name |
| TC-INT-15 | Deactivate with future interviews | EC-SCH-10 | API | Deactivate an interviewer with two future interviews | Succeeds and returns the list so TA can reassign; nothing silently changed |
| TC-INT-16 | Day-range query respects office zone | BR-T-06 | integration | Interview at 23:30 IST and 00:30 IST; query each day | Each appears on its own office-zone day |
| TC-INT-17 | Candidate merge re-points interviews | AC-FR-CAND-04-1 | integration | Merge candidates (see CAND) | Interviews reference the survivor |
| TC-INT-18 | Retention purge | FR-PRIV-03, EC-PRV-02 | integration | Purge with an old interview, and an old interview whose visit is still open | Old removed; open one kept |
| TC-INT-19 | Concurrent edit and check-in | EC-CON-01, EC-CON-03 | integration | Reschedule and check-in at the same time | One wins; the other gets a clear conflict or `invalid_state`; no half state |
| TC-INT-20 | Interview screens | AC-FR-INT-06-1 | UI | Form with conflict; cancel, reschedule, delay dialogs; interviewer list | Warning step names conflicts; reasons required; keyboard operable |

## Coverage check
All 12 acceptance criteria and every INT-assigned edge case have a test; the late and no-check-in flags (EC-SCH-08) are tested in TIME. Extension-time overlap is tested in EXT (TC-EXT).
