# Business Rules

| | |
|---|---|
| Phase | 2 — Requirement Analysis |
| Status | Draft v0.3 (all G1 questions answered) |
| Companions | [requirements.md](requirements.md) · [edge-cases.md](edge-cases.md) · [open-questions.md](open-questions.md) |

**Column "Status":** `Decided (DEC-nn)` = you answered it on 2026-12-15 (see the decision log in open-questions.md). `Confirmed` = stated in the brief. `Proposed` = my suggestion, not yet agreed. `Pending OQ-nn` = the rule changes depending on your answer; the wording shown is the conservative default and is not decided.

## Status model

```mermaid
stateDiagram-v2
    [*] --> Expected : interview created
    Expected --> IN : check-in
    IN --> OUT : check-out
    Expected --> Cancelled : cancel (with reason)
    Expected --> Rescheduled : reschedule (new Expected record created)
    OUT --> [*]
    Cancelled --> [*]
    Rescheduled --> [*]
```

The three statuses the dashboard must show are `Expected`, `IN`, `OUT`. `Cancelled` and `Rescheduled` are additional statuses (DEC-14). A no-show is a flag on an `Expected` interview, not a status (DEC-22).

## Time and clock

| ID | Rule | Status |
|---|---|---|
| BR-T-01 | All timestamps are stored in UTC and displayed in the configured office time zone. | Proposed |
| BR-T-02 | The server clock is the only time source for check-in, check-out, extension and overrun. Client clocks are never trusted. | Proposed |
| BR-T-03 | **Effective end** starts as scheduled start + scheduled duration. Each extension sets a new effective end = max(current effective end, server now) + 15 min. The effective end is stored and updated per extension. | Decided (DEC-08, DEC-09) |
| BR-T-04 | **Overrun** ⇔ status is `IN` and server time > effective end. | Confirmed |
| BR-T-05 | **Actual duration** = check-out time (or now, if still `IN`) − check-in time. **Scheduled duration** is shown beside it, never replaced by it. | Confirmed |
| BR-T-06 | An interview belongs to the calendar day of its start time in the office time zone. | Proposed |

## Check-in

| ID | Rule | Status |
|---|---|---|
| BR-C-01 | Check-in applies to an interview in `Expected`. Cancelled, rescheduled and already-`IN`/`OUT` interviews cannot be checked in. | Proposed |
| BR-C-02 | A candidate can have only one interview `IN` at a time. For the next round the TA checks out the first, then checks in the second. There is no combined shortcut. | Decided (DEC-15, DEC-19) |
| BR-C-03 | If a candidate has several interviews that day, the TA picks which one; the system never guesses silently. | Proposed |
| BR-C-04 | Check-in more than 60 minutes before the scheduled start needs a confirmation (a warning, not a block). Arrival more than 5 minutes late is flagged; the effective end does **not** shift for lateness. Both thresholds are configuration constants. | Decided (DEC-08, DEC-22) |
| BR-C-05 | **A photo is never required** for check-in. No rule, validation or UI state may depend on a photo. | Confirmed |
| BR-C-06 | There is no automatic matching. The photo is a visual aid; the TA selects the candidate explicitly. A photo is not proof of identity. | Decided (DEC-05) |
| BR-C-07 | Check-in is idempotent: a repeat or simultaneous request for the same interview returns the existing check-in, not a second one. | Proposed |
| BR-C-08 | Check-in records the TA user and the server timestamp, and whether a photo was used. | Confirmed |
| BR-C-09 | A candidate with no scheduled interview cannot be checked in. The TA schedules an interview first. | Decided (DEC-02) |

## Extension

| ID | Rule | Status |
|---|---|---|
| BR-E-01 | An extension is exactly 15 minutes. | Confirmed |
| BR-E-02 | **Maximum 2 extensions per candidate per interview.** The counter belongs to the interview, not the day or the candidate overall. | Confirmed |
| BR-E-03 | An extension is allowed only while status is `IN`. | Confirmed |
| BR-E-04 | The limit is enforced by the server in a single atomic step (check-and-increment). The client's view of the remaining count is advisory only. | Confirmed (mechanism proposed) |
| BR-E-05 | Each extension request carries an idempotency key; a retried request does not consume another extension. | Proposed |
| BR-E-06 | The app has no way to reverse an extension. Every extension is audited and may carry an optional free-text reason. | Decided (DEC-23) |
| BR-E-07 | Extending after the effective end (candidate still `IN`) is allowed; the new end is then now + 15 min (see BR-T-03). | Decided (DEC-09) |
| BR-E-08 | If an extension would overlap the same interviewer's next interview, the system warns but does not block. | Decided (DEC-16) |
| BR-E-09 | Failed or rejected extension attempts do not count toward the limit. | Proposed |

## Check-out

| ID | Rule | Status |
|---|---|---|
| BR-O-01 | Check-out is a manual TA action; valid only from `IN`. | Confirmed |
| BR-O-02 | Check-out time is the server time of the action, not editable by TA members. | Proposed |
| BR-O-03 | Check-out works during overrun and is idempotent. | Proposed |
| BR-O-04 | `OUT` is final. A mistaken check-in or check-out is corrected by a TA user with a mandatory reason, preserving the original in audit. | Decided (DEC-07, DEC-20) |
| BR-O-05 | Interviews still `IN` from an earlier date are flagged on the dashboard; there is no automatic check-out. | Decided (DEC-24) |

## Scheduling

| ID | Rule | Status |
|---|---|---|
| BR-I-01 | **Cancel**: allowed from `Expected` only, with a reason. Cancelling an `IN` interview is not allowed; check the candidate out first. | Decided (DEC-14) |
| BR-I-02 | **Reschedule**: creates a new `Expected` interview linked to the old one, which becomes `Rescheduled`. Both stay in history. | Decided (DEC-14) |
| BR-I-03 | **Delay while candidate is `IN`** (interviewer is late): a separate audited "delay" action lets a TA user move the scheduled start/end with a reason; the overrun alert is recomputed. | Decided (DEC-14) |
| BR-I-04 | **Overlap**: two non-cancelled interviews overlap if their [start, effective end) ranges intersect and they share an interviewer or a candidate. The response is a warning, never a block. Rooms are not modelled. | Decided (DEC-16) |
| BR-I-05 | Exact duplicates (same candidate, interviewer, start) are rejected. | Proposed |
| BR-I-06 | Duration must be between 5 minutes and 8 hours (bounds proposed). | Proposed |
| BR-I-07 | Creating an interview in the past needs a reason and is audited (there is no admin role, DEC-07). | Proposed |
| BR-I-08 | An interview whose scheduled end passes without check-in is flagged as a potential no-show. This is a flag only; the status is not changed automatically. | Decided (DEC-22) |

## Candidates

| ID | Rule | Status |
|---|---|---|
| BR-D-01 | Email is compared lower-cased and trimmed. Phone is compared after normalising to E.164 (default country: India, +91, from DEC-12). | Proposed |
| BR-D-02 | A candidate is a **likely duplicate** if normalised email *or* normalised phone matches, or if the name is very similar and one contact field matches. A likely duplicate triggers a warning, not a hard block, because two people can legitimately share a phone or recruiter email. | Proposed |
| BR-D-03 | Merging keeps all interviews, visits and audit entries and is blocked while either record has an `IN` visit. | Proposed |
| BR-D-04 | Required candidate fields: name plus at least one of email or phone. | Proposed |

## Notifications

| ID | Rule | Status |
|---|---|---|
| BR-N-01 | A notification is due when an interview has status `IN`, server time > effective end, the candidate was checked in **before** that effective end, and none was sent for this visit and effective end. A candidate who arrives after the end still shows as overrun on screen (BR-T-04) but triggers no push. | Confirmed; late-arrival exception decided (DEC-33, CR-001) |
| BR-N-02 | Before sending, the worker re-checks status and effective end so a check-out or extension made just before sending suppresses the send. | Proposed |
| BR-N-03 | Recipient: the TA user assigned to the interview. If none is assigned, **or the assigned TA has no active push subscription**, every TA user with an active push subscription. | Decided (DEC-04, DEC-32, CR-001) |
| BR-N-04 | An extension moves the next alert to the new effective end. Previous alerts are not repeated. | Proposed |
| BR-N-05 | Failed sends retry with back-off (proposed: 1, 2, 5, 10 min, then give up and list the alert as "delivery failed" for TA users). | Proposed |
| BR-N-06 | Notification text shows the candidate's first name, the interviewer and minutes over. It never contains phone, email, photo or the full name, because it can appear on a lock screen. | Proposed |
| BR-N-07 | No pre-expiry reminder and no repeat alerts in the first release: one alert per effective end. | Decided (DEC-25) |
| BR-N-08 | **Accepted limit:** Web Push is the only channel. If the recipient has no active subscription, or the browser is not running, the alert may not arrive. The system must (a) list missed alerts when the dashboard is next opened, (b) show each interview's alert state (sent / rejected by push service / no subscribers), and (c) keep the on-screen overrun highlight. | Decided (DEC-04); mitigations proposed |
| BR-N-09 | A new interview's assigned TA defaults to the user who creates it; the TA can change or clear it. | Decided (DEC-31) |

## Audit and logging

| ID | Rule | Status |
|---|---|---|
| BR-A-01 | Every create, update, status change, extension, cancel, reschedule, correction, merge, login/logout, permission change and photo view/delete is audited with actor, time, target, old and new values. | Confirmed (scope proposed) |
| BR-A-02 | Audit entries are append-only and are not deleted before their retention period ends (OQ-26). | Confirmed |
| BR-A-03 | Application logs contain no passwords, tokens, photos, or full contact details; they carry a request/correlation id. | Confirmed |

## Privacy

| ID | Rule | Status |
|---|---|---|
| BR-P-01 | A photo is captured only after the on-screen notice is shown and the TA ticks that it was shown; the tick is stored with the visit. If the candidate declines, check-in continues without a photo. | Decided (DEC-21) |
| BR-P-02 | A photo is stored with the visit and deleted automatically after 7 days. | Decided (DEC-11) |
| BR-P-03 | Retention: photos 7 days; visit history, audit log and notification log 1 year. A candidate record with no interview inside the 1-year window is purged or anonymised. | Decided (DEC-10, DEC-26) |
| BR-P-04 | ~~Face-matching switch~~ withdrawn: no face matching exists (DEC-05). | Withdrawn |

## Roles and permissions

**BR-R-01** — There are two kinds of people: the **TA User** inside the app (one role, DEC-07) and the **Operator** outside it (DEC-20). Every authenticated TA user may do everything in the app except the operator tasks below. Each sensitive action is audited with the actor's identity. **Decided (DEC-07, DEC-20).**

| Action | Allowed to |
|---|---|
| View dashboard, search, view history | TA User |
| Check in, extend, check out | TA User |
| Create/edit candidates, interviewers, interviews; cancel, reschedule, delay | TA User |
| Create an interview in the past | TA User, with a reason (audited) |
| Merge candidates; correct a check-in/out | TA User, with a reason (audited) |
| View photos; discard a photo before confirming check-in | TA User |
| View audit log | TA User |
| Export visit history (CSV) | TA User (audited) |
| Create/deactivate accounts, reset passwords | Operator (command-line tool, audited) |
| Erase candidate data on request; delete a photo before its 7-day expiry | Operator (command-line tool, audited) |

Consequence: with one TA role, every TA user can merge, correct, view photos and read the audit log. The most destructive actions (accounts, erasure) are kept out of the UI and given to the operator. The Phase 7 security review re-examines this.
