# Acceptance Criteria

| | |
|---|---|
| Phase | 2 — Requirement Analysis |
| Status | Draft v0.3 (numbers in NFR criteria confirmed at G4, DEC-41) — all G1 questions answered; criteria marked ⚠ depend on G2 questions (OQ-25, OQ-29, OQ-31, OQ-32, OQ-34, OQ-39) |
| Companions | [requirements.md](requirements.md) · [business-rules.md](business-rules.md) · [edge-cases.md](edge-cases.md) |

**Convention.** `AC-<requirement id>-<n>` covers requirement `<requirement id>`. Format: *Given … When … Then …*. Every Must and Should requirement has at least one criterion; this is the first link in the requirement → task → test traceability chain (tasks and tests will reference these IDs in Phase 6).

## AUTH

| ID | Criterion |
|---|---|
| AC-FR-AUTH-01-1 | Given no session, when any page or API except the health endpoint is requested, then access is denied (redirect to sign-in or 401). ⚠ |
| AC-FR-AUTH-02-1 | Given an authenticated TA user, when they perform a sensitive action (merge, correction, photo delete, audit view), then it succeeds and an audit record names them. |
| AC-FR-AUTH-02-2 | Given no session, when the same endpoint is called, then the response is 401 and nothing changes. |
| AC-FR-AUTH-03-1 | Given a session idle beyond the timeout, when the user acts, then they must sign in again and no partial change is applied. |
| AC-FR-AUTH-04-1 | Given the operator deactivates a user with the command-line tool, when that user next calls the API with an existing session, then access is denied and their push subscriptions are removed. |
| AC-FR-AUTH-05-1 | Given 5 consecutive failed sign-ins (threshold proposed), when another is attempted, then it is refused for a lockout period. |
| AC-FR-AUTH-06-1 | Given the user table, when inspected, then no password is stored in plain text and each hash is salted. |
| AC-FR-AUTH-06-2 | Given a reset password, when the user signs in with it, then they must set a new one before doing anything else, and the reset password cannot be used again. ⚠ (OQ-39) |
| AC-FR-AUTH-07-1 | Given the operator tool, when it creates a user, resets a password or erases a candidate, then it works only with server access and each use is audited with the operator's identity. |

## INT

| ID | Criterion |
|---|---|
| AC-FR-INT-01-1 | Given an interview exists, when it is read, then it contains candidate, interviewer, date, start time, duration and status. |
| AC-FR-INT-01-2 | Given a TA user opens the new-interview form, when it loads, then the assigned TA is pre-filled with that user and can be changed or cleared before saving. |
| AC-FR-INT-02-1 | Given the interview form, when the same submission is sent twice (double click or retry), then exactly one interview exists. |
| AC-FR-INT-03-1 | Given an `Expected` interview, when a TA edits its time, then the change is saved and an audit record holds old and new values. |
| AC-FR-INT-03-2 | Given an `IN` interview, when a TA edits the interviewer or duration, then the edit is rejected (or follows BR-I-03). ⚠ |
| AC-FR-INT-04-1 | Given an `Expected` interview, when it is cancelled with a reason, then its status is `Cancelled`, it cannot be checked in, and it remains in history. |
| AC-FR-INT-04-2 | Given an `IN` interview, when cancel is attempted, then it is rejected with a message to check out first. |
| AC-FR-INT-05-1 | Given an `Expected` interview, when rescheduled, then the old record becomes `Rescheduled`, a new `Expected` record exists, and each references the other. |
| AC-FR-INT-06-1 | Given interviewer I already has an interview 10:00–11:00, when another is created for I at 10:30, then a warning names the conflict and the TA can still save after confirming. |
| AC-FR-INT-06-2 | Given the same candidate is booked 10:00–11:00, when a second booking at 10:30 is created, then the same warning applies. |
| AC-FR-INT-07-1 | Given an interview at 10:00, when the candidate checks in at 10:12, then the row is flagged "late 12 min" and the effective end is unchanged; checking in at 10:04 is not flagged. |
| AC-FR-INT-08-1 | Given an `Expected` interview whose end has passed, when the dashboard is viewed, then it is flagged "no check-in" and its status is still `Expected`. |
| AC-FR-INT-09-1 | Given a deactivated interviewer, when a new interview is created, then they are not selectable; past interviews still show their name. |

## CAND

| ID | Criterion |
|---|---|
| AC-FR-CAND-01-1 | Given a candidate with name and one of email/phone, when saved, then it is stored; with neither contact it is rejected. |
| AC-FR-CAND-02-1 | Given a candidate "Asha Rao, ASHA@x.com, +91 98765 43210", when searching "asha", "asha@x.com" or "9876543210", then the candidate is returned each time. |
| AC-FR-CAND-03-1 | Given an existing email, when a new candidate with the same email in other case is created, then a duplicate warning shows the existing record. |
| AC-FR-CAND-04-1 | Given two duplicate candidates, when a TA user merges them, then all interviews, visits and audit entries point to the survivor and the merge is audited. |
| AC-FR-CAND-04-2 | Given one of them is `IN`, when merge is attempted, then it is refused. |
| AC-FR-CAND-05-1 | ~~Walk-in creation~~ withdrawn with FR-CAND-05 (DEC-02). See AC-FR-CHK-07-1. |

## DASH

| ID | Criterion |
|---|---|
| AC-FR-DASH-01-1 | Given today's date in the office time zone, when the dashboard opens, then only today's interviews are listed. |
| AC-FR-DASH-02-1 | Given an interview, when listed, then name, email, phone, interviewer, date, start–end, duration and status are all visible. |
| AC-FR-DASH-03-1 | Given interviews in each state, when listed, then statuses read exactly `Expected`, `IN` or `OUT`; cancelled/rescheduled are visually distinct and not counted as `Expected`. ⚠ |
| AC-FR-DASH-04-1 | Given interviewer X and status `IN` are selected, when applied, then only rows matching both are shown; reloading the page keeps the filters. |
| AC-FR-DASH-05-1 | Given an `IN` interview whose effective end has passed, when viewed, then the row is highlighted and carries a text or icon indicator, not just colour. |
| AC-FR-DASH-05-2 | Given the same interview is extended and the new end is in the future, when viewed, then the highlight disappears. |
| AC-FR-DASH-06-1 | Given an `IN` interview, when viewed, then remaining or overrun time is shown and updates without reload. |
| AC-FR-DASH-07-1 | Given a day with mixed statuses, when viewed, then the counts equal the number of matching rows. |
| AC-FR-DASH-08-1 | Given another user checks a candidate in, when the dashboard is open elsewhere, then the row updates within the refresh interval (proposed ≤ 15 s) with no manual reload. |
| AC-FR-DASH-08-2 | Given the connection fails, when the interval passes, then a "not updating — last updated HH:MM" banner appears. |
| AC-FR-DASH-09-1 | Given a row, when its status is `Expected`, then only Check in is offered; `IN`: Extend (if remaining) and Check out; `OUT`: none. |
| AC-FR-DASH-10-1 | Given viewport widths 360, 768 and 1280 px, when the dashboard is used, then no horizontal page scroll is needed and all actions are reachable. |
| AC-FR-DASH-11-1 | Given loading, empty and failed data states, when each occurs, then a clear message appears and no stale data is shown as current. |

## CHK

| ID | Criterion |
|---|---|
| AC-FR-CHK-01-1 | Given the dashboard and the search box, when either is used, then the same check-in confirmation flow starts. |
| AC-FR-CHK-02-1 | Given a search result with two interviews today, when a TA selects one and confirms, then only that interview becomes `IN`. |
| AC-FR-CHK-03-1 | Given the check-in screen, when it loads, then the camera is not active until the TA chooses "Use camera". |
| AC-FR-CHK-04-1 | Given a captured photo shown next to the candidate list, when the TA selects one candidate and confirms, then that candidate is checked in and the photo is attached to the visit. |
| AC-FR-CHK-04-2 | Given a photo is captured but no candidate is selected, when the TA leaves the screen, then no status changes and the photo is discarded. |
| AC-FR-CHK-04-3 | Given any check-in with a photo, when outbound calls and code paths are inspected, then no face-matching or other biometric processing occurs. |
| AC-FR-CHK-05-1 | Given a device without a camera (or camera permission denied), when a TA checks in a candidate by search, then check-in succeeds with no photo. |
| AC-FR-CHK-06-1 | Given permission denied, when the TA tries the camera, then a message appears, typed search text is kept, and manual search is usable. |
| AC-FR-CHK-07-1 | Given nobody matches, when the TA continues, then they can retake, search manually, or see "schedule an interview first"; no check-in record is created. |
| AC-FR-CHK-08-1 | Given a check-in, when saved, then check-in time equals the server time within 1 s and the TA's identity is recorded, regardless of browser clock. |
| AC-FR-CHK-09-1 | Given an interview already `IN`, when a second check-in request arrives (same or another TA), then no second check-in is stored and the response shows the existing one. |
| AC-FR-CHK-09-2 | Given 10 simultaneous check-in requests for one interview, when processed, then exactly one check-in record exists. |
| AC-FR-CHK-09-3 | Given a cancelled interview, when check-in is attempted, then it is rejected. |
| AC-FR-CHK-10-1 | Given a photo stored with a visit, when 7 days pass, then it is deleted automatically and the deletion is audited; and the TA can discard it before confirming. |
| AC-FR-CHK-11-1 | Given a check-in attempted 90 minutes before the start, when the TA continues, then a confirmation is required and, once given, the check-in succeeds; at 30 minutes before, no confirmation is asked. |

## TIME

| ID | Criterion |
|---|---|
| AC-FR-TIME-01-1 | Given start 10:00 and duration 45 min, then the effective end is 10:45. When extended at 10:40, then it is 11:00 (max(10:45, 10:40) + 15). When extended again at 10:55, then it is 11:15. |
| AC-FR-TIME-02-1 | Given check-in at 10:05 and check-out at 10:50, when viewed in history, then actual duration is 45 min. |
| AC-FR-TIME-03-1 | Given the browser tab is closed, when the effective end passes, then the server still flags the interview as overrun (observable via API and notification log). |
| AC-FR-TIME-04-1 | Given a completed visit, when history is viewed, then scheduled duration, actual duration and extension count are displayed together. |

## EXT

| ID | Criterion |
|---|---|
| AC-FR-EXT-01-1 | Given an `IN` interview ending at 11:00: extended at 10:50, the end becomes 11:15; extended at 11:20 (already overrun), the end becomes 11:35. One extension is recorded each time. |
| AC-FR-EXT-02-1 | Given an `Expected` or `OUT` interview, when Extend is attempted, then it is rejected. |
| AC-FR-EXT-03-1 | Given an interview with 2 extensions, when a third is attempted via UI or direct API call, then the server rejects it and the count stays 2. |
| AC-FR-EXT-03-2 | Given 1 extension used, when the UI is shown, then it reads "1 remaining" (or equivalent). |
| AC-FR-EXT-04-1 | Given 1 extension used, when 2 users send Extend at the same moment, then exactly one succeeds and the total is 2. |
| AC-FR-EXT-04-2 | Given the same extension request with the same idempotency key is sent twice, when processed, then only one extension is recorded. |
| AC-FR-EXT-05-1 | Given an extension, when audited, then the record names the actor, time, old end and new end. |
| AC-FR-EXT-06-1 | Given an extension would overlap the interviewer's next interview, when requested, then a warning names the conflicting interview and the TA can proceed. |
| AC-FR-EXT-06-2 | Given an extension, when granted, then the pending overrun notification for the old end is cancelled and one is scheduled for the new end. |

## NOT

| ID | Criterion |
|---|---|
| AC-FR-NOT-01-1 | Given an `IN` interview whose effective end passes, when the worker runs, then one push is sent to the assigned TA user (or every subscribed TA user if none is assigned) within the target latency. |
| AC-FR-NOT-01-2 | Given a candidate who is checked in after the interview's effective end, when the worker runs, then no push is sent, and the dashboard still shows the overrun highlight and the late flag. |
| AC-FR-NOT-02-1 | Given the dashboard tab is closed but the browser is running, when an interview overruns, then the push notification still arrives. |
| AC-FR-NOT-03-1 | Given the worker runs twice, or two workers run, when one interview overruns, then exactly one notification exists for that effective end. |
| AC-FR-NOT-03-2 | Given an extension that also expires, when it does, then a second notification is sent for the new end. |
| AC-FR-NOT-04-1 | Given staging with real browsers (Chrome, Edge, Firefox; Safari where supported), when an interview overruns, then the push arrives on each subscribed browser with the tab closed, verified independently of application logs. |
| AC-FR-NOT-04-2 | Given the browser is fully closed, when an interview overruns, then the alert state shows it was not confirmed delivered, and the missed-alert list appears on the next dashboard open (accepted limit, DEC-04). |
| AC-FR-NOT-05-1 | Given an interview with an assigned TA user, when it overruns, then only that user is notified; given none assigned, then every subscribed TA user is. |
| AC-FR-NOT-05-2 | Given an interview whose assigned TA has no active push subscription, when it overruns, then every subscribed TA user is notified and the alert state shows it was sent to all because the assigned TA was unreachable. |
| AC-FR-NOT-06-1 | Given the push service rejects or fails, when sending, then retries follow the back-off schedule and the final failure is shown to TA users as "delivery failed". |
| AC-FR-NOT-06-2 | Given the worker was stopped across an expiry, when it restarts, then the missed notification is sent once. |
| AC-FR-NOT-07-1 | Given any notification attempt, when completed, then the log shows channel, recipient, time and outcome. |
| AC-FR-NOT-08-1 | Given a pending notification, when the candidate is checked out or the interview extended/cancelled/rescheduled before it is sent, then it is not sent for the old end. |
| AC-FR-NOT-09-1 | Given the dashboard is open, when an interview overruns, then an in-app indicator appears in addition to the external notification. |
| AC-FR-NOT-11-1 | Given a user opts in on a browser, when the subscription is created, then their status shows "subscribed"; when the push service reports it expired, then it shows "needs re-subscribe". |
| AC-FR-NOT-12-1 | Given an unacknowledged overrun alert, when a TA user opens the dashboard, then it is listed in a banner until acknowledged; each interview row shows its alert state. |
| AC-FR-NOT-13-1 | Given a subscribed browser, when the user presses "Send test", then a test notification arrives within 10 s. |

## OUT

| ID | Criterion |
|---|---|
| AC-FR-OUT-01-1 | Given an `IN` candidate, when a TA checks them out, then status is `OUT` and the row's actions disappear. |
| AC-FR-OUT-02-1 | Given a check-out, when saved, then time equals server time and the TA is recorded; the TA cannot edit it. |
| AC-FR-OUT-03-1 | Given an overrun `IN` candidate, when checked out, then it succeeds and the overrun duration is kept in history. |
| AC-FR-OUT-03-2 | Given an `OUT` or `Expected` interview, when check-out is attempted, then it is rejected; repeat check-out of `OUT` returns the existing record without error or change. |
| AC-FR-OUT-04-1 | Given a mistaken check-out, when a TA user corrects it with a reason, then the new values are saved and the original values remain in the audit trail. |
| AC-FR-OUT-05-1 | Given a candidate still `IN` from yesterday, when the dashboard is opened today, then the banner lists them and no automatic check-out has happened. |

## HIST

| ID | Criterion |
|---|---|
| AC-FR-HIST-01-1 | Given a candidate with three past visits, when their history is opened, then all three appear with interview, interviewer, check-in, check-out, scheduled/actual duration and extensions. |
| AC-FR-HIST-02-1 | Given filters for date range and interviewer, when applied, then only matching visits appear. |
| AC-FR-HIST-03-1 | Given a history record, when a TA looks for edit controls or calls an update API, then none succeeds. |
| AC-FR-HIST-04-1 | Given an export, when opened in a spreadsheet, then no cell is evaluated as a formula, and an audit record names the user and the filters used. |

## AUD

| ID | Criterion |
|---|---|
| AC-FR-AUD-01-1 | Given each action type in BR-A-01, when performed, then exactly one audit record exists with actor, target, old and new values, time and request id. |
| AC-FR-AUD-02-1 | Given the application database role, when an audit row update or delete is attempted, then it fails. |
| AC-FR-AUD-03-1 | Given a test run that submits passwords, tokens and a photo, when logs are inspected, then none of them appear. |
| AC-FR-AUD-04-1 | Given a TA user, when filtering audit by actor/date/action, then results match. |

## SET

| ID | Criterion |
|---|---|
| AC-FR-SET-01-1 | Given the time zone is set to the office zone, when a 10:00 interview is stored, then it displays 10:00 in that zone and is stored in UTC. |
| AC-FR-SET-02-1 | Given the configuration surface, when inspected, then the 15-minute step and max-2 are not editable through the UI or API. |
| AC-FR-SET-03-1 | Given the notification message text is changed, when the next alert is sent, then the new text is used and the change is audited. |
| AC-FR-SET-04-1 | ~~Face-identification switch~~ withdrawn with FR-SET-04 (DEC-05). |

## PRIV

| ID | Criterion |
|---|---|
| AC-FR-PRIV-01-1 | Given the camera step, when opened, then the notice is shown first, the camera can start only after the TA ticks "notice shown", and the tick is stored with the visit. |
| AC-FR-PRIV-02-1 | Given a stored photo, when its URL is requested without a valid session, or by a role without permission, then it is denied; the URL cannot be guessed. |
| AC-FR-PRIV-02-2 | Given storage inspection, when photos are examined, then they are encrypted at rest. |
| AC-FR-PRIV-03-1 | Given a photo older than 7 days on a closed visit, when the purge job runs, then it is deleted and audited; photos on `IN` visits are untouched. |
| AC-FR-PRIV-03-2 | Given visit history, audit entries, notification logs and candidate records past the 1-year window, when the purge job runs, then they are deleted or anonymised as the policy says. |
| AC-FR-PRIV-04-1 | Given an erasure request, when the operator runs the erasure, then the candidate's personal data is erased or anonymised, aggregate visit data remains, and the action is audited. |

## Non-functional

| ID | Criterion |
|---|---|
| AC-NFR-PERF-01-1 | Given 200 interviews for a day, when 20 users load the dashboard, then p95 load ≤ 2 s. ⚠ |
| AC-NFR-PERF-02-1 | Given load of 20 concurrent users, when check-in, extend and check-out are called, then p95 ≤ 1 s. ⚠ |
| AC-NFR-REL-01-1 | Given a staging test, when 50 interviews expire in the same minute, then all notifications are sent within 60 s, none duplicated. ⚠ |
| AC-NFR-SEC-01-1 | Given release candidate, when security scan and manual review run, then no critical or high findings remain open; all traffic uses HTTPS. |
| AC-NFR-SEC-02-1 | Given malformed and malicious inputs (script tags, oversized bodies, wrong types), when submitted, then validation rejects them with 4xx and no data is stored. |
| AC-NFR-USE-02-1 | Given an accessibility audit (automated + keyboard + screen reader), when the key flows are tested, then no WCAG 2.1 AA failures remain. ⚠ |
| AC-NFR-DATA-01-1 | Given the database directly, when a second `IN` visit for one candidate, a third extension, or an `OUT`→`IN` transition is inserted, then a constraint or transaction rule rejects it. |
| AC-NFR-TIME-01-1 | Given browser clock set one hour off, when any action is performed, then all stored times and overrun decisions match server time. |
| AC-NFR-PERF-03-1 | Given a slow photo upload, when it has not finished within 10 s, then the TA can skip it and check-in is never blocked. |
| AC-NFR-REL-02-1 | Given a worker restart during a notification run, when it resumes, then each due notification is sent exactly once. |
| AC-NFR-AVAIL-01-1 | Given a measured month of office hours, when uptime is calculated from health checks, then it is ≥ 99.5 %. ⚠ |
| AC-NFR-REC-01-1 | Given a backup, when restored into a clean environment in a drill, then it succeeds within the target RTO and data loss is within the RPO. ⚠ |
| AC-NFR-SCAL-01-1 | Given two application instances behind one database, when load is applied, then behaviour is correct (no duplicate notifications or extensions). |
| AC-NFR-SEC-03-1 | Given a secret scan of the repository history and build artefacts, when run, then no secrets are found. |
| AC-NFR-PRIV-01-1 | Given the data model, when reviewed, then it holds no personal fields beyond those in FR-CAND-01 and retention is configured for every personal-data table. |
| AC-NFR-USE-01-1 | Given a usability test with TA staff, when checking in a known candidate from a visible row, then it needs ≤ 3 interactions. ⚠ |
| AC-NFR-USE-03-1 | Given the supported browsers, when the key flows run in each, then they pass. ⚠ |
| AC-NFR-OBS-01-1 | Given a stopped worker or failing database, when monitored, then the health endpoint reports it and an alert is raised. |
| AC-NFR-MNT-01-1 | Given the repository, when built from scratch by CI, then one application, one worker and one database run and the automated tests pass. |
| AC-NFR-MNT-02-1 | Given the traceability report, when generated, then every Must requirement links to at least one task and one test. |

*FR-NOT-10 (Could) has no criteria yet; they will be written if it is scheduled.*
