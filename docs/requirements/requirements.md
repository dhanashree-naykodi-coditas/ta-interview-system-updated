# Requirements Specification

| | |
|---|---|
| Phase | 2 — Requirement Analysis |
| Status | **v0.3 — approved at gate G1 on 2026-12-15.** All G1 questions answered (decision log DEC-01 to DEC-27 in [open-questions.md](open-questions.md)); review in [review.md](review.md). Changes from here follow the change-control rule: document the requirement change and its impact before implementing it. |
| Companions | [business-rules.md](business-rules.md) · [edge-cases.md](edge-cases.md) · [acceptance-criteria.md](acceptance-criteria.md) · [open-questions.md](open-questions.md) |
| Inputs | The project brief and the Phase 1 documents in `docs/discovery/` |

## 1. How to read this document

- **Priority** uses MoSCoW: Must / Should / Could. "Must" means the brief demands it or the system cannot work safely without it.
- **Source**: **B** = stated in the brief. **D** = derived by me from the problem; it is a proposal and needs your confirmation. **U** = decided by you in the question round of 2026-12-15 (DEC-nn in the decision log).
- **OQ-nn** = the requirement's exact shape depends on that open question. I have written the most conservative wording and have not decided the answer. References to questions that were since answered are kept for traceability.
- IDs are stable. Acceptance criteria (`AC-<FR id>-n`), edge cases (`EC-…`) and business rules (`BR-…`) reference them, which is the basis for requirement-to-test traceability.

## 2. Actors and roles

The brief names only "TA members". Decisions DEC-07 and DEC-03: one role for all TA users; interviewers do not log in.

| Actor | Description | Uses the system? |
|---|---|---|
| TA User (single role) | Runs the day: views dashboard, checks candidates in/out, extends interviews, receives alerts, creates and edits interviews, candidates and interviewers, merges duplicates, corrects records, views the audit log. Account management and privacy erasure are done by the operator, not in the app (DEC-20). | Yes |
| Operator | A named person, not a TA role, who creates and deactivates accounts, resets passwords and runs privacy erasures through a command-line tool on the server. | Outside the app UI |
| Interviewer | A name from a managed list, one per interview. Does not log in. | No |
| Candidate | Visits the office. Photographed only if they agree. | No (assumed) |
| System scheduler | Background worker that detects overruns and sends notifications. | Internal |

## 3. Scope

**In scope (from the brief):** day-wise dashboard, check-in (manual and optional photo), time tracking, overrun notification, time extension, check-out, visit history, filters, edge-case handling, audit and application logs, security and privacy controls.

**First-release boundary:** the full brief in one release (DEC-13), minus the items listed as out of scope below.

**Needed to make the above work (derived, confirm):** interview and candidate data management (how interviews get into the system — OQ-01/02), authentication and roles, settings.

**Out of scope:** applicant tracking (resumes, pipeline, feedback and scoring), candidate self-service, candidate-facing notifications, native mobile apps, visitors who are not interview candidates; and, by your decisions, walk-in check-in (DEC-02), CSV/ATS/calendar import (DEC-01), automatic face matching (DEC-05), multi-office or multi-time-zone support (DEC-12), single sign-on (DEC-06), email/chat/SMS alert channels (DEC-04).

## 4. Functional requirements

### 4.1 Authentication & authorization (AUTH)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-AUTH-01 | Every page and API (except a health endpoint) requires an authenticated user. | Must | D | |
| FR-AUTH-02 | One role, "TA User": every authenticated user has the same permissions in the app ([BR-R-01](business-rules.md#roles-and-permissions)); sensitive actions are audited with the user's identity. | Must | U | |
| FR-AUTH-03 | Sessions expire after inactivity; users can log out; expiry never silently discards a completed action. | Must | D | |
| FR-AUTH-04 | Local user accounts are created, deactivated and have passwords reset by the operator through the command-line tool (DEC-20). Deactivation takes effect immediately, including existing sessions. | Must | U | |
| FR-AUTH-05 | Repeated failed sign-ins are rate-limited and cause a temporary lockout. | Must | D | |
| FR-AUTH-06 | Passwords are stored only as salted slow hashes, meet a minimum policy, and can be changed by the user. Initial and reset passwords are single-use and must be changed at first sign-in. Reset has no email path (no mail channel exists). | Must | D | OQ-39 |
| FR-AUTH-07 | Operator command-line tool: create/deactivate users, reset a password (single-use), erase a candidate's personal data on request. Every use is audited with the operator's identity and runs only with server access. | Must | U | |

### 4.2 Interview management (INT)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-INT-01 | An interview record holds: candidate, interviewer (from the managed list, one per interview), optional assigned TA user, date, start time, scheduled duration, status, optional notes/location/round. | Must | B | |
| FR-INT-02 | TA users create interviews through a form, which is the only input method. A double submit does not create a duplicate. | Must | U | |
| FR-INT-03 | A TA user can edit interview details (interviewer, time, duration) while the interview is `Expected`; edits are audited. | Must | D | OQ-18 |
| FR-INT-04 | A TA user can cancel an interview with a reason. Cancelled interviews remain in history and are excluded from `Expected` counts. | Must | B | OQ-18 |
| FR-INT-05 | A TA user can reschedule an interview (new date/time). The original and the new slot stay linked; history is preserved. | Must | B | OQ-18 |
| FR-INT-06 | On create, edit, reschedule and extension, the system detects overlaps (same interviewer, same candidate) and warns or blocks per [BR-I-04](business-rules.md#scheduling). | Must | B | OQ-17 |
| FR-INT-07 | Candidates who check in more than 5 minutes after the scheduled start are flagged as late (threshold is a configuration constant); the delay is visible on the dashboard and in history. | Should | U | |
| FR-INT-08 | `Expected` interviews whose scheduled end has passed with no check-in are flagged "no check-in" (potential no-show). The status is not changed automatically (DEC-22). | Should | U | |
| FR-INT-09 | TA users maintain a list of interviewers (create, edit, deactivate); deactivated interviewers stay on past interviews. | Must | U | |

### 4.3 Candidate management (CAND)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-CAND-01 | A candidate record holds name, email and phone, and is created by a TA user, typically while scheduling an interview. Photos belong to the visit, not the candidate record (DEC-11). | Must | B | |
| FR-CAND-02 | Search by name (partial, case-insensitive), email, or phone (format-insensitive). | Must | B | |
| FR-CAND-03 | On create/import the system detects likely duplicates (normalised email, normalised phone, similar name) and warns before saving. | Must | B | |
| FR-CAND-04 | TA users can merge duplicate candidates; interviews, visits and audit history are preserved and re-pointed. | Should | D | |
| FR-CAND-05 | ~~Walk-in check-in for a candidate with no scheduled interview.~~ **Withdrawn** (DEC-02). | — | U | |

### 4.4 Dashboard (DASH)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-DASH-01 | Day view lists interviews for the selected date; default is today in the office time zone. | Must | B | OQ-20 |
| FR-DASH-02 | Each row shows candidate name, email, phone, interviewer, date, time (start–end), duration and status. | Must | B | |
| FR-DASH-03 | Status shown is `Expected`, `IN` or `OUT`; cancelled and rescheduled interviews are shown distinctly. | Must | B | OQ-18 |
| FR-DASH-04 | Filters for date, interviewer and status, combinable; selection survives reload (kept in the URL). | Must | B | |
| FR-DASH-05 | Interviews with status `IN` past their effective end are highlighted with a non-colour-only indicator. | Must | B | |
| FR-DASH-06 | For `IN` rows the dashboard shows time remaining or time over. | Should | D | |
| FR-DASH-07 | Summary counts per status for the selected day. | Should | D | |
| FR-DASH-08 | The dashboard refreshes without manual reload and shows when it was last updated; a banner appears if updates stop arriving. | Must | D | |
| FR-DASH-09 | Row-level quick actions: check in, extend, check out (only where valid). | Must | D | |
| FR-DASH-10 | Layout works on desktop, tablet and phone widths. | Must | B | OQ-31 |
| FR-DASH-11 | Loading, empty and error states are defined and clear. | Must | D | |

### 4.5 Candidate check-in (CHK)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-CHK-01 | TA can start a check-in from a dashboard row or from a search box. | Must | B | |
| FR-CHK-02 | Manual flow: search by name/email/phone → results with that day's interviews → TA selects one → confirms. | Must | B | OQ-04 |
| FR-CHK-03 | Photo capture is optional. The camera opens only when the TA asks for it. | Must | B | |
| FR-CHK-04 | Photo flow: the TA captures a photo, which is shown next to the day's expected candidates or the search results; the TA picks the candidate and confirms. **No automatic face matching** (DEC-05). | Should | U | OQ-25 |
| FR-CHK-05 | Every check-in path works with no camera, no permission and no photo. | Must | B | |
| FR-CHK-06 | Camera failure (denied, missing, in use, unsupported, insecure origin) shows a clear message and keeps the manual flow available without losing entered data. | Must | B | |
| FR-CHK-07 | Nobody on the list matches: the TA can retake the photo, search manually, or tell the candidate to be scheduled first. No walk-in check-in (DEC-02). | Must | B | |
| FR-CHK-08 | The actual check-in time is recorded using the server clock, with the TA who did it. | Must | B | |
| FR-CHK-09 | Check-in is allowed only for an `Expected`, non-cancelled interview and is idempotent: repeats or simultaneous attempts produce one check-in. | Must | D | |
| FR-CHK-10 | A captured photo is stored with the visit and deleted automatically after 7 days (DEC-10, DEC-11); the TA can discard it before confirming. | Must | U | |
| FR-CHK-11 | Check-in more than 60 minutes before the scheduled start shows a warning and needs the TA's confirmation (it is not blocked); lateness is flagged per FR-INT-07 (DEC-22). | Should | U | |

### 4.6 Time tracking (TIME)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-TIME-01 | Initial effective end = scheduled start + scheduled duration (the clock runs from the scheduled start, DEC-08). Each extension sets a new end = max(current end, now) + 15 min (DEC-09). | Must | U | |
| FR-TIME-02 | Actual duration is tracked from check-in until check-out (or now). | Must | B | |
| FR-TIME-03 | Overrun detection is computed on the server from the server clock, never in the browser. | Must | B | |
| FR-TIME-04 | History shows scheduled duration, actual duration and extensions side by side. | Must | B | |

### 4.7 Time extension (EXT)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-EXT-01 | TA can extend an interview by 15 minutes. | Must | B | |
| FR-EXT-02 | Allowed only while the candidate is `IN`, including after the scheduled end (DEC-09). | Must | B | |
| FR-EXT-03 | Maximum 2 extensions per candidate per interview, enforced on the server. The UI shows how many remain and disables the action at the limit. | Must | B | |
| FR-EXT-04 | Extension is atomic and idempotent: concurrent or retried requests never exceed the limit and never consume two extensions for one intent. | Must | B | |
| FR-EXT-05 | Each extension records who, when, and the new effective end. | Must | D | |
| FR-EXT-06 | An extension re-runs overlap detection and reschedules the pending overrun notification. | Must | D | OQ-17 |

### 4.8 Notifications (NOT)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-NOT-01 | When the effective end passes and the candidate is still `IN`, the system notifies the assigned TA user, or every subscribed TA user if none is assigned (DEC-04). | Must | B | |
| FR-NOT-02 | Detection and sending run on the server and work with the dashboard tab closed. The browser itself must be running (DEC-04). | Must | B | |
| FR-NOT-03 | At most one overrun notification per (interview, effective end). A later extension that also expires produces a new one. | Must | D | |
| FR-NOT-04 | Alerts are delivered by **Web Push** through a service worker, which can arrive with the dashboard tab closed. **Accepted limit (DEC-04):** it needs a running browser and granted permission, and there is no email/chat backup, so an alert can be missed if the browser is fully closed or the device is off. | Must | U | OQ-30 |
| FR-NOT-05 | Recipients are determined per [BR-N-03](business-rules.md#notifications). | Must | B | |
| FR-NOT-06 | Failed sends are retried with back-off; persistent failure is logged and visible to TA users in the missed-alert list. | Must | D | |
| FR-NOT-07 | A delivery log records channel, recipient, time and outcome for every notification. | Must | D | |
| FR-NOT-08 | Pending notifications are cancelled or recomputed on check-out, cancel, reschedule and extension. | Must | D | |
| FR-NOT-09 | When the dashboard is open, the overrun also appears in-app as a supplement (not a replacement). | Should | D | |
| FR-NOT-10 | ~~Pre-expiry reminder and repeat alerts.~~ **Not in the first release** (DEC-25). | — | U | |
| FR-NOT-11 | Push subscription management: a user opts in per browser/device; the app shows their subscription status; expired or rejected subscriptions are detected and flagged. | Must | D | |
| FR-NOT-12 | Missed-alert safety net: unacknowledged overrun alerts appear as a banner/list when a TA user opens the dashboard, and each interview row shows its alert state (sent / delivery failed / no subscribers). | Must | D | |
| FR-NOT-13 | A user can send themselves a test push to verify their setup. | Should | D | |

### 4.9 Check-out (OUT)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-OUT-01 | TA manually marks an `IN` candidate as `OUT`. | Must | B | |
| FR-OUT-02 | Actual check-out time is recorded from the server clock, with the TA who did it. | Must | B | |
| FR-OUT-03 | Check-out is allowed in overrun, is idempotent, and is valid only from `IN`. | Must | D | |
| FR-OUT-04 | A TA user can correct a mistaken check-in/out with a mandatory reason; the original values stay in the audit trail. | Should | D | |
| FR-OUT-05 | Interviews still `IN` from an earlier date appear in a "still IN from an earlier day" banner on the dashboard until checked out. There is no automatic check-out (DEC-24). | Should | U | |

### 4.10 Visit history (HIST)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-HIST-01 | Each candidate has a visit history: interview, interviewer, check-in, check-out, scheduled vs actual duration, extensions. | Must | B | |
| FR-HIST-02 | History is searchable and filterable by date range, candidate and interviewer. | Must | B | |
| FR-HIST-03 | History records are not editable through the UI except via audited corrections (FR-OUT-04). | Must | D | |
| FR-HIST-04 | CSV export of visit history with date-range and interviewer filters; each export is audited (DEC-27). | Should | U | |

### 4.11 Audit & logging (AUD)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-AUD-01 | Every state-changing action writes an audit record: actor, action, target, before/after values, timestamp, request id. | Must | B | |
| FR-AUD-02 | Audit records are append-only; the application offers no way to edit or delete them. | Must | B | OQ-34 |
| FR-AUD-03 | Structured application logs with correlation ids; no passwords, tokens, photos or unnecessary personal data in logs. | Must | B | |
| FR-AUD-04 | TA users can browse and filter the audit log. | Should | D | |

### 4.12 Settings (SET)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-SET-01 | Office time zone (Asia/Kolkata, single office, DEC-12) is a configuration value; working hours are configurable if needed. | Should | U | OQ-13 |
| FR-SET-02 | The 15-minute step and the maximum of 2 extensions are fixed system constants, changed only through a documented change request. | Must | B | |
| FR-SET-03 | Web Push configuration (key pair) and notification message text are configurable through server configuration; changes are audited. | Should | D | |
| FR-SET-04 | ~~Face-identification switch.~~ **Withdrawn**: there is no automatic face matching (DEC-05). | — | U | |

### 4.13 Privacy (PRIV)

| ID | Requirement | Pri | Src | Depends |
|---|---|---|---|---|
| FR-PRIV-01 | Before a photo is captured, an on-screen notice explains its purpose and 7-day retention; the TA ticks that it was shown, and the tick is stored with the visit (DEC-21). | Must | U | OQ-25 |
| FR-PRIV-02 | Photos are accessible only to authorised roles, are never in URLs that can be guessed or shared, and are encrypted at rest. | Must | D | OQ-28 |
| FR-PRIV-03 | Scheduled purge/anonymisation after retention: photos 7 days; visit history, audit log and notification log 1 year; a candidate record with no interview inside the 1-year window (DEC-10, DEC-26). | Must | U | |
| FR-PRIV-04 | A documented process handles candidate erasure/access requests; the operator runs erasure through the command-line tool and history is anonymised rather than orphaned (DEC-20). | Should | D | OQ-27 |

## 5. Non-functional requirements

The brief lists these qualities without numbers. **These targets were proposals; you confirmed them at G4 (DEC-41).**

| ID | Category | Requirement (proposed target) |
|---|---|---|
| NFR-PERF-01 | Performance | Dashboard for a day of up to 200 interviews loads in ≤ 2 s on office broadband (p95). |
| NFR-PERF-02 | Performance | Check-in, extension and check-out actions complete in ≤ 1 s (p95) excluding photo upload. |
| NFR-PERF-03 | Performance | ~~Photo identification latency~~ **Withdrawn** (no automatic matching). Photo upload must never block check-in: it completes in ≤ 10 s or the TA can skip it. |
| NFR-REL-01 | Notification latency | Overrun notification is sent within 60 s of effective end (p95), including after a worker restart (OQ-24). Applies to server-side sending; what happens in the browser afterwards is outside our control (DEC-04). |
| NFR-REL-02 | Reliability | No lost and no duplicate notifications across worker restarts and multiple instances. |
| NFR-AVAIL-01 | Availability | 99.5 % during office hours (exact hours: OQ-20); planned maintenance outside them. |
| NFR-REC-01 | Recovery | Backups daily; RPO ≤ 24 h, RTO ≤ 4 h (OQ-34). |
| NFR-SCAL-01 | Scalability | Sized for one office, ≤ 200 interviews/day, ≤ 20 concurrent TA users; scaling beyond is possible by running more app instances without redesign. |
| NFR-SEC-01 | Security | HTTPS only (also required for the camera and for Web Push; OQ-30); secure session cookies or tokens; OWASP ASVS L1 controls as a baseline; no critical or high findings open at release. |
| NFR-SEC-02 | Security | All inputs validated server-side; output encoded; CSRF protection for cookie sessions; rate limiting on authentication and photo upload. |
| NFR-SEC-03 | Security | Secrets never in the repository; configuration per environment. |
| NFR-PRIV-01 | Privacy | Data minimisation: collect only fields in FR-CAND-01; photos optional; retention enforced automatically. |
| NFR-USE-01 | Usability | A trained TA member checks in a known candidate in ≤ 3 interactions after finding the row. |
| NFR-USE-02 | Accessibility | WCAG 2.1 AA (OQ-32): keyboard operable, sufficient contrast, status never conveyed by colour alone. |
| NFR-USE-03 | Compatibility | Latest two versions of Chrome, Edge, Safari (iOS/macOS) and Firefox (OQ-31). |
| NFR-OBS-01 | Observability | Health endpoint, structured logs, error tracking, metrics for notification failures and worker liveness. |
| NFR-MNT-01 | Maintainability | One deployable application plus one worker, a single relational database, automated tests per module, documented module boundaries. Technology choice must fit the team's skills (OQ-35). |
| NFR-MNT-02 | Maintainability | Requirement-to-test traceability maintained for every Must requirement. |
| NFR-DATA-01 | Data integrity | State transitions, extension limits and one-active-visit rules enforced by database constraints/transactions, not only application code. |
| NFR-TIME-01 | Time | All timestamps stored in UTC; displayed in the configured office time zone; server clock authoritative. |

## 6. Key workflows

**W1 — Check-in (manual).** TA finds candidate (dashboard row or search) → selects the interview → confirms → server records `IN` with timestamp and user → dashboard updates.

**W2 — Check-in (with optional photo).** TA opens camera → captures → system proposes matches → TA confirms one *or* switches to manual search *or* skips the photo → same confirmation as W1. A failure at any photo step falls through to W1.

**W3 — Overrun alert.** Worker finds interviews with status `IN` whose effective end has passed and no alert yet sent for that end → sends notification → logs delivery → retries on failure. The dashboard highlight is a separate, supplementary view of the same server-side fact.

**W4 — Extension.** TA presses Extend → server verifies `IN`, count < 2, applies overlap check → adds 15 min, writes audit → pending alert recomputed.

**W5 — Check-out.** TA presses Check out → server verifies `IN` → records `OUT` with timestamp → pending alert cancelled → visit appears in history.

**W6 — Cancel / reschedule.** TA cancels (reason) or reschedules (new slot, linked to original) → overlap check → audit → pending alert cancelled/recomputed.

## 7. External integrations and dependencies

| Integration | Needed? | Notes |
|---|---|---|
| Identity provider (SSO) | No — local accounts (DEC-06) | Password handling is in our scope (FR-AUTH-06). |
| Web Push (browser vendors' push services) | **Yes** (DEC-04) | VAPID key pair, HTTPS, user permission per browser. No email, chat or SMS provider. Payloads are end-to-end encrypted by the Web Push protocol. |
| Interview/candidate source | No — manual entry (DEC-01, DEC-02) | |
| Face-matching component | No (DEC-05) | |
| Time source (NTP) | Yes | Server clock must be correct. |
| Storage for photos | Yes — 7-day retention (DEC-11) | Encrypted, access-controlled. |
| TLS certificate | Yes | Camera needs a secure context. |

## 8. Gaps, ambiguities and conflicts found in the brief

Status after the 2026-12-15 answers: #1 resolved (DEC-01, DEC-02); #2 resolved (DEC-05); #3 resolved (DEC-14); #4 resolved (DEC-04); #5 **accepted risk** (DEC-04); #6 resolved (DEC-08); #7 resolved (DEC-09); #8 resolved (DEC-03, DEC-15, DEC-19); #9 resolved (DEC-16); #10 resolved (DEC-24); #11 partly (DEC-10, DEC-11, DEC-21, DEC-26; legal review open, OQ-25); #12 open (OQ-05, OQ-29).

| # | Finding | Why it matters | Question |
|---|---|---|---|
| 1 | The brief never says how interviews and candidates get into the system. | The dashboard has no data without a source. | OQ-01, OQ-02 |
| 2 | "Identifying the candidate from existing records" by photo requires reference photos, but a first-time candidate has none. Automatic matching would only work for repeat visitors or if photos come from another system. | The feature may deliver little value for its legal and technical cost. | OQ-09, OQ-10 |
| 3 | Statuses are only `Expected`, `IN`, `OUT`, yet the brief also requires handling cancelled, rescheduled and no-show interviews. | Need a status model that does not break the three displayed values. | OQ-18 |
| 4 | "Notify the TA member" — which one, if several? | Needs an assignment or recipient rule. | OQ-08, OQ-22 |
| 5 | "Notifications must work even when the dashboard is closed" excludes frontend timers but does not name a channel. Browser push only works if a browser is running. | Channel choice drives infrastructure. | OQ-21 |
| 6 | Does the interview clock start at scheduled start or at check-in? `IN` means "arrived at the office", not "interview started". A candidate waiting in reception counts as `IN`. | Defines when overrun occurs and what "ongoing" means for extensions. | OQ-15 |
| 7 | Extensions add 15 minutes, but to what? If an interview is already 20 min over, adding 15 min to the old end is still in the past. | Defines the extension formula. | OQ-16 |
| 8 | One visit may span several interviews (rounds) or several candidates may share one interviewer slot (panel). | Defines whether check-in is per visit or per interview. | OQ-03, OQ-04 |
| 9 | "Overlapping interviews" is not defined (interviewer, candidate, room?) and the response (warn or block) is not stated. | Drives validation rules. | OQ-17 |
| 10 | "Manual check-out" only, but people forget. | Stale `IN` records pollute the dashboard and history. | OQ-19 |
| 11 | Retention, consent and applicable law for candidate data and photos are unstated. | Photos and face matching are the highest compliance risk. | OQ-12, OQ-25, OQ-26 |
| 12 | Performance, scale and availability have no numbers. | Cannot size or verify the design. | OQ-05, OQ-29 |
