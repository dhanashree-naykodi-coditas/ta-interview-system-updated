# Edge Cases and Failure Scenarios

| | |
|---|---|
| Phase | 2 — Requirement Analysis |
| Status | Draft v0.3 (all G1 questions answered; withdrawn cases are struck through) |
| Companions | [requirements.md](requirements.md) · [business-rules.md](business-rules.md) · [acceptance-criteria.md](acceptance-criteria.md) |

"Expected behaviour" is the behaviour I propose. Where it depends on an unanswered question the OQ is shown in the Refs column and the behaviour is the conservative default, not a decision. Each case is meant to become at least one test in `tests.md` (Phase 6).

## 1. Check-in and search

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-CHK-01 | Candidate arrives with no interview scheduled today. | Search shows "no interview today" and can show other dates. There is no walk-in check-in (DEC-02): the TA schedules an interview first, then checks in. | FR-CHK-07, BR-C-09 |
| EC-CHK-02 | Candidate has several interviews today. | All are listed; TA selects one. Nearest upcoming is pre-highlighted, never auto-selected. | BR-C-03 |
| EC-CHK-03 | Two TAs check the same candidate in at once, or one double-clicks. | Exactly one check-in is recorded. The other sees "already IN, checked in by X at HH:MM". | FR-CHK-09, BR-C-07 |
| EC-CHK-04 | Interview was cancelled but candidate arrives. | Check-in blocked with a clear reason. A TA user can reinstate it (audited). | BR-C-01 |
| EC-CHK-05 | Candidate arrives more than 60 minutes early. | Warning and TA confirmation; not blocked. The row shows "early by N min". | BR-C-04 |
| EC-CHK-06 | Candidate arrives late. | Allowed and flagged late. Effective end does not move. | BR-C-04, OQ-15 |
| EC-CHK-07 | Candidate is still `IN` for one interview and arrives for the next round. | Second check-in is blocked until the TA checks the first round out, then checks in the next (DEC-19). | BR-C-02 |
| EC-CHK-08 | TA checked in the wrong person. | A TA user corrects it with a reason; both records audited; alert state recomputed. | FR-OUT-04 |
| EC-CHK-09 | Search returns many people with a common name. | Results show email, phone (partly masked), interviewer and time to disambiguate; results are capped with a "refine search" hint. | FR-CHK-02 |
| EC-CHK-10 | Search text has odd formatting: extra spaces, upper-case email, `+91 98765-43210` vs `09876543210`. | Normalised before matching (BR-D-01). | FR-CAND-02 |
| EC-CHK-11 | Search has a typo ("Priyanka"/"Priynka"). | Close matches suggested if fuzzy matching is implemented; otherwise "no results" with a hint. Not a blocker. | FR-CAND-02 |

## 2. Camera and photo

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-CAM-01 | Browser camera permission denied. | Message explaining how to allow it; manual search remains and nothing typed is lost. | FR-CHK-06 |
| EC-CAM-02 | No camera device. | Camera option disabled with a reason; manual flow fully available. | FR-CHK-05 |
| EC-CAM-03 | Camera busy (another app) or hardware error. | Error with retry; manual fallback. | FR-CHK-06 |
| EC-CAM-04 | Page served over plain HTTP (no secure context). | Camera unavailable; message says why; manual flow works. Deployment requirement: HTTPS. | NFR-SEC-01 |
| EC-CAM-05 | Poor image: dark, blurry, no face, several faces. | Prompt to retake or skip. Never blocks check-in. | FR-CHK-04 |
| EC-CAM-06 | Browser does not support camera API. | Camera option hidden; manual flow. | NFR-USE-03 |
| EC-CAM-07 | Photo upload fails (network/server). | Check-in is **not** blocked: it completes without the photo (or retries the photo in the background); TA is told. | FR-CHK-05 |
| EC-CAM-08 | ~~Identification slow or timing out.~~ | **Withdrawn** (no automatic matching, DEC-05). Slow photo upload is covered by EC-CAM-07 and EC-NET-07. | — |
| EC-CAM-09 | Candidate refuses to be photographed. | Proceed without photo; record "no photo"; no penalty or flag. | FR-PRIV-01, BR-P-01 |
| EC-CAM-10 | Someone holds up a photo of another person, or the TA picks the wrong person while looking at the photo. | The photo is a visual aid; the TA selects the candidate (BR-C-06). It is not an authentication control and is documented as such. | BR-C-06 |
| EC-CAM-11 | Other people in the camera frame. | Capture guidance on screen; photo discarded if not stored; if stored, retained under the same rules. | FR-PRIV-02 |

## 3. Identification

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-ID-01 | Nobody on the day's list matches the person. | Retake, search manually, or ask the candidate to be scheduled first. | FR-CHK-07 |
| EC-ID-02 | Several candidates look similar or share a name. | TA checks email, phone and interviewer shown beside each result and selects one explicitly. | BR-C-06 |
| EC-ID-03 | ~~Automatic-matching scenario.~~ | **Withdrawn** (no automatic matching, DEC-05). | — |
| EC-ID-04 | ~~Automatic-matching scenario.~~ | **Withdrawn** (no automatic matching, DEC-05). | — |
| EC-ID-05 | ~~Automatic-matching scenario.~~ | **Withdrawn** (no automatic matching, DEC-05). | — |
| EC-ID-06 | ~~Automatic-matching scenario.~~ | **Withdrawn** (no automatic matching, DEC-05). | — |

## 4. Duplicates and data quality

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-DUP-01 | Same email, different capitalisation. | Treated as the same email. | BR-D-01 |
| EC-DUP-02 | Same phone in different formats. | Treated as same after normalisation. | BR-D-01 |
| EC-DUP-03 | One person has two records (new email, new phone). | Similar-name + one-field match shows a warning; a TA user can merge. | FR-CAND-03/04 |
| EC-DUP-04 | Two different people share a phone or a recruiter's email. | Warning only; creation allowed with confirmation. | BR-D-02 |
| EC-DUP-05 | Exact duplicate interview (same candidate, interviewer, start), including a double-submitted form. | Rejected; the second submit returns the existing record. | BR-I-05 |
| EC-DUP-06 | Merge requested while one record is `IN`. | Blocked until checked out. | BR-D-03 |
| EC-DUP-07 | Candidate has neither email nor phone. | Rejected: at least one contact is required. | BR-D-04 |
| EC-DUP-08 | Name with non-Latin characters, hyphens, apostrophes, very long names. | Stored and searched correctly (UTF-8), validated by length not by character set. | FR-CAND-01 |

## 5. Time and extension

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-EXT-01 | Two TAs press Extend at once when one extension remains. | One succeeds; the other gets "limit reached". Total never exceeds 2. | FR-EXT-04 |
| EC-EXT-02 | Network retry or double-click on Extend. | Idempotency key; counted once. | BR-E-05 |
| EC-EXT-03 | Extend after candidate is `OUT`. | Rejected. | BR-E-03 |
| EC-EXT-04 | Third extension attempted. | Rejected on server; button already disabled; message suggests rescheduling or checking out. | FR-EXT-03 |
| EC-EXT-05 | Extend after the effective end while still `IN`. | Allowed. New end = now + 15 min, so it is never already in the past (DEC-09). | BR-E-07, BR-T-03 |
| EC-EXT-06 | Extension runs into the interviewer's next interview. | Warning (or block) naming the conflicting interview. | BR-E-08, OQ-17 |
| EC-EXT-07 | Extension after an alert was already sent. | A new alert is scheduled for the new end; the old alert is not repeated. | BR-N-04 |
| EC-EXT-08 | Extend on a cancelled or rescheduled interview. | Rejected. | BR-E-03 |
| EC-EXT-09 | Extend request rejected for any reason. | Does not consume an extension. | BR-E-09 |
| EC-TIME-01 | Browser clock is wrong by minutes. | No effect on logic; UI countdown is derived from server time offsets. | BR-T-02 |
| EC-TIME-02 | Server restarts or clock jumps. | Times derived from persisted timestamps; NTP maintained; worker catches up (EC-NOT-02). | NFR-TIME-01 |
| EC-TIME-03 | Interview near midnight or crossing midnight. | Belongs to the day of its start. | BR-T-06 |
| EC-TIME-04 | Time zone with daylight saving, or multi-office. | UTC storage makes it correct; multi-office display is a scope question. | OQ-05, OQ-20 |

## 6. Notifications

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-NOT-01 | Dashboard tab closed but the browser is running. | Web Push still arrives through the service worker. | FR-NOT-02, FR-NOT-04 |
| EC-NOT-02 | Worker down or restarting when an interview expires. | On recovery, due notifications are sent once; downtime itself raises an alert. | NFR-REL-01/02 |
| EC-NOT-03 | Two worker instances running. | One notification (lock or unique constraint). | FR-NOT-03 |
| EC-NOT-04 | Push service (browser vendor) outage or rejection. | Retries with back-off, then marks the alert "delivery failed"; visible on the row and in the missed-alert list. | FR-NOT-06, FR-NOT-12 |
| EC-NOT-05 | Candidate checked out just before the send. | Re-check at send time suppresses it. | BR-N-02 |
| EC-NOT-06 | Extension granted just before the send. | Suppressed and rescheduled. | BR-N-02 |
| EC-NOT-07 | No TA user is assigned to the interview. | Alert goes to every TA user with an active push subscription. | BR-N-03 |
| EC-NOT-08 | Many interviews overrun at the same moment. | One notification per interview, rate-limited per channel but never merged so that an interview is lost; a digest option is a later question. | FR-NOT-03 |
| EC-NOT-09 | Push permission denied or revoked, or no subscription exists. | No external alert is possible for that user (accepted limit, DEC-04). Their subscription status is shown; the interview is flagged "no subscribers" if nobody can be reached; the on-screen highlight remains. | FR-NOT-11, FR-NOT-12 |
| EC-NOT-10 | Push subscription expired (push service answers 404/410). | Subscription removed; the user is asked to re-subscribe at next sign-in; failure logged. | FR-NOT-06, FR-NOT-11 |
| EC-NOT-11 | Interview cancelled/rescheduled with an alert pending. | Pending alert cancelled/recomputed. | FR-NOT-08 |
| EC-NOT-12 | Notification text contains candidate details. | Contains minimal data per BR-N-06; no contact details. | BR-N-06 |
| EC-NOT-13 | Browser fully closed (background mode off) or device off/asleep when the interview expires. | The alert may be missed (accepted, DEC-04). Mitigation: on next dashboard open, a banner lists unacknowledged overruns. | FR-NOT-12, BR-N-08 |
| EC-NOT-14 | A user is signed in on several browsers/devices. | Each subscribed browser receives the alert; a per-interview tag stops one device showing duplicates. | FR-NOT-11 |
| EC-NOT-15 | TA uses an iPhone/iPad. | Web Push works there only if the web app is added to the Home Screen; this is documented in the setup guide. | NFR-USE-03 |
| EC-NOT-16 | Application served over plain HTTP. | Service workers and push are unavailable; deployment requires HTTPS everywhere except localhost. | NFR-SEC-01, OQ-30 |
| EC-NOT-17 | User clicks the notification. | Opens the dashboard on that interview and marks the alert acknowledged. | FR-NOT-12 |
| EC-NOT-18 | Notification appears on a lock screen or a shared reception screen. | Text shows first name, interviewer and minutes over only (BR-N-06). | BR-N-06 |
| EC-NOT-19 | Candidate checks in after the scheduled end (late arrival). | No push alert is sent (BR-N-01); the late flag and on-screen overrun highlight remain. | BR-N-01, FR-INT-07 |
| EC-NOT-20 | The assigned TA has no active push subscription (never enabled, expired, signed out). | The alert goes to every subscribed TA user and is shown as sent to all because the assigned TA was unreachable. | BR-N-03 |

## 7. Scheduling: delayed, cancelled, rescheduled, overlapping

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-SCH-01 | Interviewer runs late; candidate is waiting `IN`. | TA can shift the scheduled slot with a reason (audited); overrun alert recomputed. Mechanism open. | BR-I-03, OQ-18 |
| EC-SCH-02 | Interview cancelled before arrival. | Status `Cancelled` with reason; hidden from default `Expected` view, reachable via filter. | FR-INT-04 |
| EC-SCH-03 | Cancel requested while candidate is `IN`. | Rejected: check out first. | BR-I-01 |
| EC-SCH-04 | Rescheduled to a later day. | Old slot `Rescheduled`; new `Expected` slot linked; both keep history. | BR-I-02 |
| EC-SCH-05 | Rescheduled while an alert is pending. | Pending alert removed or recomputed. | FR-NOT-08 |
| EC-SCH-06 | Same interviewer has overlapping interviews. | Warn or block per OQ-17 (panel or parallel interviews may be legitimate). | BR-I-04 |
| EC-SCH-07 | Same candidate booked in overlapping slots. | Warn or block per OQ-17. | BR-I-04 |
| EC-SCH-08 | Candidate no-show. | Flagged "no check-in" after the scheduled end; the status is not changed automatically (DEC-22). | FR-INT-08 |
| EC-SCH-09 | Duration is zero, negative, or very large. | Rejected by validation. | BR-I-06 |
| EC-SCH-10 | Interviewer deactivated with future interviews. | TA is prompted to reassign; interviews are not silently orphaned. | FR-INT-09 |
| EC-SCH-11 | Creating an interview in the past. | Needs a reason and is audited. | BR-I-07 |
| EC-SCH-12 | ~~Import scenario.~~ | **Withdrawn** (no import, DEC-01). | — |
| EC-SCH-13 | ~~Import scenario.~~ | **Withdrawn** (no import, DEC-01). | — |
| EC-SCH-14 | Candidate has visited the office before. | Earlier visits appear in the candidate's history and the candidate is shown as returning. | FR-HIST-01 |

## 8. Network, server and concurrency

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-NET-01 | TA's browser is offline when clicking an action. | Visible error; the action is **not** queued silently (a queued check-out could be applied hours later). Retry is explicit. | NFR-DATA-01 |
| EC-NET-02 | Request succeeds on the server but the response is lost. | Retry is safe (idempotent); UI re-fetches actual state. | BR-C-07, BR-E-05 |
| EC-NET-03 | Dashboard loses its update connection. | "Last updated at HH:MM" banner; automatic recovery attempts. | FR-DASH-08 |
| EC-NET-04 | Server error in the middle of check-in (photo saved, check-in not). | Check-in and photo reference are in one transaction; orphan files are cleaned by a periodic job. | NFR-DATA-01 |
| EC-NET-05 | Database unavailable. | Clear "service unavailable" message, health check fails, alert raised; no partial writes. | NFR-OBS-01 |
| EC-NET-06 | Tab left open overnight. | Date rolls over on refresh; session expiry handled; stale data never silently acted upon (server validates every action). | FR-AUTH-03 |
| EC-NET-07 | Slow upload of a large photo. | Client-side downscaling; timeout; skip-photo option. | NFR-PERF-02 |
| EC-CON-01 | Two TAs edit one interview (reschedule vs check-in). | Optimistic concurrency version; second writer gets a conflict message with the latest state. | NFR-DATA-01 |
| EC-CON-02 | Check-out and extension at the same moment. | Serialised; whichever is second is validated against the new state (extension fails after `OUT`). | BR-E-03 |
| EC-CON-03 | Dashboard shows `Expected`, but candidate was checked in elsewhere seconds ago. | Action fails with a "state changed" message and the row refreshes. | FR-CHK-09 |
| EC-OUT-01 | Candidate left yesterday but is still `IN`. | Listed in the "still IN from an earlier day" banner until checked out; no automatic check-out (DEC-24). | FR-OUT-05, BR-O-05 |

## 9. Security and privacy

| ID | Scenario | Expected behaviour | Refs |
|---|---|---|---|
| EC-SEC-01 | Session expires mid-check-in. | Action not applied; user re-authenticates and returns to the same screen; no half-state. | FR-AUTH-03 |
| EC-SEC-02 | Unauthenticated request to any API. | 401, audited; no data revealed. | FR-AUTH-01 |
| EC-SEC-03 | Repeated login failures. | Rate-limited and temporarily locked out; lockout events logged. | FR-AUTH-05 |
| EC-SEC-04 | Photo URL guessed or shared. | Not guessable and not accessible without authentication and role. | FR-PRIV-02 |
| EC-SEC-05 | Script in candidate name or notes. | Output-encoded; stored safely. | NFR-SEC-02 |
| EC-SEC-06 | CSV export contains cells starting with `=`, `+`, `-`, `@`. | Neutralised to prevent formula injection. | FR-HIST-04 |
| EC-SEC-07 | Oversized or non-image upload as "photo". | Rejected by type, size and content checks. | NFR-SEC-02 |
| EC-SEC-08 | A user forgets their password. | No email reset exists. The operator resets it with the command-line tool, producing a single-use password (DEC-20; password rules OQ-39). | FR-AUTH-06, FR-AUTH-07 |
| EC-SEC-09 | A TA user leaves the team while signed in. | Deactivation ends their sessions immediately and revokes their push subscriptions. | FR-AUTH-04 |
| EC-PRV-01 | Candidate asks for deletion; history references them. | Personal data erased/anonymised, visit statistics retained. | FR-PRIV-04 |
| EC-PRV-02 | Retention job reaches a photo of a visit still `IN`. | Only closed visits are purged. | FR-PRIV-03 |
| EC-PRV-03 | Deleted data still exists in backups. | Backup retention is bounded and documented. | OQ-26, OQ-34 |
| EC-PRV-04 | Personal data appears in logs or error reports. | Logging policy and automated checks keep it out. | FR-AUD-03 |
| EC-PRV-05 | Photo shown on a shared reception screen. | Photos are shown only inside the check-in step, not on the day dashboard. | FR-PRIV-02 |
