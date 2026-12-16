# Scope & Module Breakdown

| | |
|---|---|
| Phase | 3 — Scope & Module Breakdown |
| Status | v0.1, approved by you on 2026-12-15. Boundaries are confirmed together with the architecture at gate G2. |
| Inputs | Requirements v0.3 (gate G1 approved), decision log DEC-01 to DEC-27 |
| Related | [requirements.md](../requirements/requirements.md) · [business-rules.md](../requirements/business-rules.md) · [edge-cases.md](../requirements/edge-cases.md) |

## 1. Scope

**In scope:** everything in requirements v0.3 (87 functional and 20 non-functional requirements), delivered as one release (DEC-13).

**Out of scope** (from the requirements and your decisions): applicant tracking, candidate self-service or candidate-facing messages, native apps, visitors who are not interview candidates, walk-in check-in, interview import or integrations, automatic face matching, multi-office support, single sign-on, email/chat/SMS alerts, pre-expiry reminders and repeat alerts.

**Entry points the system must offer** (what exists, not how it is built): a web UI for TA users, an API behind it, a background worker for scheduled work, and an operator command-line tool.

## 2. Principles for the split

These keep the design simple and match your brief's "no unnecessary services or infrastructure".

1. **Logical modules, one deployable.** Modules are code and documentation boundaries inside one application plus one worker, not separate services. (Final confirmation at G2.)
2. **Each module owns its data.** Only the owner writes to its tables. Others use the owner's operations.
3. **Calls go downward only.** A module may call modules in earlier build waves. Anything that needs to tell an earlier module something uses a **domain event** instead (for example "user deactivated"). This keeps the dependency graph free of cycles.
4. **Server-side rules live in one place.** Every business rule has one owning module; other modules ask it rather than re-implement it.
5. **Derived values are computed, not copied**, unless a stored copy is needed for correctness or speed (the effective end is stored; see INT).
6. **Modules are independently specifiable.** Each gets its own `plan`, `spec`, `design`, `tasks` and `tests` documents in Phase 6.

## 3. Module catalogue

Twelve modules in five build waves. "Size" is a rough relative effort (S/M/L) for planning only.

| Wave | Code | Module | Purpose | Size |
|---|---|---|---|---|
| 0 | **AUD** | Audit & Activity Logs | Append-only audit trail and application logging. | S |
| 0 | **SET** | Settings & Configuration | Office time zone, fixed constants (15 min, max 2, 60 min, 5 min, retention periods), push keys. | S |
| 0 | **AUTH** | Authentication & Access | Local accounts, sessions, password policy, lockout, identifying the actor. | M |
| 1 | **CAND** | Candidate Management | Candidate records, search, duplicate detection, merge. | M |
| 1 | **INT** | Interview Management | Interviewers, interviews, schedule changes, overlap detection, effective end. | L |
| 2 | **VIS** | Check-out & Visit History | The visit record (check-in/out times, actors), check-out, corrections, history, CSV export. | M |
| 2 | **CHK** | Candidate Check-in | The front-desk workflow: search or pick, optional photo, notice tick, early warning. | M |
| 2 | **EXT** | Time Extension | Granting extensions with the limit enforced atomically. | S |
| 3 | **TIME** | Interview Time Tracking | Derived time facts: overrun, lateness, no-show, stale `IN`, actual duration; the scanner that detects overruns. | M |
| 3 | **NOT** | Notification Management | Alert records, Web Push delivery, retries, subscriptions, alert state. | L |
| 4 | **DASH** | Dashboard | The day view, filters, highlights, quick actions, live refresh, missed-alert banner. | L |
| 4 | **PRIV** | Privacy & Retention | Scheduled purge/anonymisation, erasure on request. | S |

I split the brief's "Dashboard & Interview Management" into **INT** and **DASH**. The dashboard reads from almost every module, so keeping it with interview management would create a dependency cycle.

I also folded the brief's "Check-out & Visit History" into one module (**VIS**) because check-out is just the closing of a visit record. Check-in (**CHK**) is a separate workflow module that starts a visit by calling VIS.

## 4. Dependencies and build order

```mermaid
flowchart TD
    subgraph W0[Wave 0: foundation]
        AUD
        SET
        AUTH
    end
    subgraph W1[Wave 1: core data]
        CAND
        INT
    end
    subgraph W2[Wave 2: visit flow]
        VIS
        CHK
        EXT
    end
    subgraph W3[Wave 3: time and alerts]
        TIME
        NOT
    end
    subgraph W4[Wave 4: views and housekeeping]
        DASH
        PRIV
    end
    SET --> AUD
    AUTH --> AUD
    AUTH --> SET
    CAND --> AUTH
    INT --> CAND
    INT --> AUTH
    VIS --> INT
    VIS --> CAND
    CHK --> VIS
    CHK --> CAND
    CHK --> INT
    EXT --> INT
    EXT --> VIS
    TIME --> INT
    TIME --> VIS
    NOT --> TIME
    NOT --> INT
    NOT --> AUTH
    DASH --> NOT
    DASH --> TIME
    DASH --> CHK
    DASH --> EXT
    DASH --> VIS
    DASH --> INT
    PRIV --> VIS
    PRIV --> CHK
    PRIV --> CAND
    PRIV --> INT
    PRIV --> NOT
    DASH --> CAND
```

Every module also uses AUD, SET and AUTH; those edges are left out of the diagram to keep it readable. An arrow means "calls".

**Events (upward notification, no compile-time dependency):**

| Event | Published by | Consumed by |
|---|---|---|
| `user.deactivated` | AUTH | NOT (removes push subscriptions) |
| `interview.created / updated / cancelled / rescheduled / delayed` | INT | NOT (recompute pending alerts), DASH (refresh) |
| `visit.started` | VIS | DASH |
| `visit.ended`, `visit.corrected` | VIS | NOT (cancel pending alert), DASH |
| `interview.extended` | EXT | NOT (recompute pending alert), DASH |
| `overrun.detected` | TIME | NOT |
| `alert.state.changed` | NOT | DASH |
| every state change | all modules | AUD (audit record) |

**Build order for Phase 6 specifications and Phase 8 implementation:** AUD → SET → AUTH → CAND → INT → VIS → CHK and EXT (independent of each other) → TIME → NOT → DASH and PRIV (independent of each other).

## 5. Shared contracts to finalise first

These cross-module agreements must be written (in Phase 5 and the first Phase 6 specs) before dependent modules are designed.

| # | Contract | Used by | Defined in |
|---|---|---|---|
| SC-1 | **Interview and visit state model** and allowed transitions (`Expected → IN → OUT`, `Cancelled`, `Rescheduled`, flags for no-show/late/overrun) | INT, VIS, CHK, EXT, TIME, DASH | `architecture.md` + INT/VIS specs |
| SC-2 | **Time rules**: server clock only, UTC storage, office-zone display, effective-end definition, 15-min/max-2 constants | INT, EXT, TIME, NOT, DASH | SET + `architecture.md` |
| SC-3 | **Actor context**: how every request carries "who is acting" | all | AUTH spec |
| SC-4 | **Audit event shape**: actor, action, target, old/new values, request id | all → AUD | AUD spec |
| SC-5 | **Domain event catalogue** (table above) with delivery guarantees | all | `architecture.md` |
| SC-6 | **Error and validation format**; idempotency-key rules | all with an API | `api-specification.md` |
| SC-7 | **Data-ownership and purge interface**: each data module exposes how to anonymise or purge its records | PRIV + data modules | `database-design.md` + PRIV spec |
| SC-8 | **Identifier conventions** (IDs, timestamps, soft versioning for optimistic concurrency) | all | `database-design.md` |

## 6. Module details

Each module lists its requirement IDs, what it owns, what it calls, what it publishes, and the main risks. Operation names are **provisional**; signatures are fixed in Phase 6.

### 6.1 AUD — Audit & Activity Logs (wave 0)

| | |
|---|---|
| Responsibility | Record who did what and when, tamper-resistant at the application level, and keep application logs free of personal data. |
| Requirements | FR-AUD-01 to 04, NFR-OBS-01 (logs part) |
| Owns (conceptual) | AuditRecord (append-only). Application log stream is a platform concern, not stored data. |
| Calls | none |
| Called by | every module (write audit); TA users (read and filter audit log) |
| Provisional operations | `record(event)`, `search(filters)` |
| Key rules | BR-A-01 to 03, BR-P-03 (audit retention 1 year) |
| Edge cases | EC-PRV-04, EC-SEC-02 |
| Risks / open | OQ-34 (audit integrity target). Audit must never block a business action silently: failure to audit fails the action. |

### 6.2 SET — Settings & Configuration (wave 0)

| | |
|---|---|
| Responsibility | One place for values other modules read: office time zone, the fixed constants, thresholds, retention periods, Web Push key references, notification text. |
| Requirements | FR-SET-01, 02, 03 (FR-SET-04 withdrawn) |
| Owns | Configuration values. The 15-minute step and the maximum of 2 are **constants**, not editable settings (FR-SET-02). |
| Calls | AUD (changes audited) |
| Called by | all modules (read) |
| Provisional operations | `get(key)`, `getAll()` |
| Key rules | BR-T-01, BR-C-04 thresholds, BR-P-03 periods |
| Risks / open | Secrets (push private key, database credentials) must come from the environment, not the application's config store (NFR-SEC-03); the boundary is set in Phase 5. |

### 6.3 AUTH — Authentication & Access (wave 0)

| | |
|---|---|
| Responsibility | Prove who the user is, keep sessions, protect against guessing, and give every other module a trustworthy "current user". Own account lifecycle, performed by the operator. |
| Requirements | FR-AUTH-01 to 07 |
| Owns | User, Credential (hash only), Session, LoginAttempt |
| Calls | SET (session length, lockout limits), AUD |
| Called by | all modules (current user); operator tool (create, deactivate, reset) |
| Publishes | `user.deactivated` |
| Provisional operations | `signIn`, `signOut`, `currentUser`, `createUser`, `deactivateUser`, `resetPassword` |
| Workflows | Sign-in; session expiry without losing a completed action; operator creates a user or resets a password (single-use password, forced change); deactivation ends sessions at once |
| Key rules | BR-R-01 (one TA role; operator tasks outside the UI) |
| Edge cases | EC-SEC-01, 02, 03, 08, 09 |
| Risks / open | OQ-39 (password rules, MFA, session length). Operator tool needs server access and a safe way to run it (Phase 10). |

### 6.4 CAND — Candidate Management (wave 1)

| | |
|---|---|
| Responsibility | Keep candidate identity data clean: create, edit, search, flag duplicates, merge. |
| Requirements | FR-CAND-01 to 04 (FR-CAND-05 withdrawn) |
| Owns | Candidate (name, email, phone) |
| Calls | AUTH (actor), AUD, SET |
| Called by | INT, VIS, CHK, DASH, PRIV |
| Provisional operations | `create`, `update`, `search(text)`, `findDuplicates`, `merge(a, b)`, `anonymise(id)` |
| Key rules | BR-D-01 to 04, BR-P-03 |
| Edge cases | EC-DUP-01 to 04, 06 to 08, EC-CHK-09 to 11 |
| Risks / open | Merge must re-point records owned by INT and VIS. It does so by calling their operations, not by touching their tables (SC-7). |

### 6.5 INT — Interview Management (wave 1)

| | |
|---|---|
| Responsibility | Everything about the schedule: interviewers, interviews and their lifecycle changes; overlap detection; the stored **effective end**. |
| Requirements | FR-INT-01 to 06, FR-INT-09; FR-TIME-01 (initial effective end) |
| Owns | Interviewer, Interview (scheduled start, duration, effective end, status, assigned TA, links to rescheduled-from/to, cancel reason) |
| Calls | CAND (reference), AUTH (actor, assigned TA), AUD, SET |
| Called by | VIS, CHK, EXT, TIME, NOT, DASH, PRIV |
| Publishes | `interview.created / updated / cancelled / rescheduled / delayed` |
| Provisional operations | `create`, `update`, `cancel`, `reschedule`, `delay`, `findOverlaps(range, interviewer, candidate)`, `setEffectiveEnd` (only EXT and `delay` use it), `listForDay` |
| Workflows | W6 (cancel / reschedule) in requirements; delay while the candidate is `IN` |
| Key rules | BR-I-01 to 07, BR-T-03, BR-T-06, BR-E-08 (overlap warning) |
| Edge cases | EC-SCH-01 to 11, EC-DUP-05, EC-CON-01 |
| Risks / open | RV-10 (default assigned TA). The status transitions to `IN`/`OUT` are driven by VIS events; the "single source of truth for status" is design decision DD-01. |

### 6.6 VIS — Check-out & Visit History (wave 2)

| | |
|---|---|
| Responsibility | The authoritative record of a visit: when it started and ended and who did it. Check-out, corrections, history views and export. Guards the "one open visit per candidate, one visit per interview" invariants. |
| Requirements | FR-OUT-01 to 04, FR-HIST-01 to 04, FR-CHK-08, FR-CHK-09; FR-TIME-04 (shows scheduled vs actual) |
| Owns | Visit (check-in time and actor, check-out time and actor, notice-shown flag, correction history) |
| Calls | INT (interview state), CAND (names in history), AUTH, AUD, SET |
| Called by | CHK (start a visit), EXT, TIME, NOT, DASH, PRIV |
| Publishes | `visit.started`, `visit.ended`, `visit.corrected` |
| Provisional operations | `startVisit`, `endVisit`, `correct(visit, reason)`, `history(filters)`, `exportCsv(filters)` |
| Workflows | W5 (check-out); correction; history browse and export |
| Key rules | BR-C-02, BR-C-07, BR-C-08, BR-O-01 to 04, BR-T-05 |
| Edge cases | EC-CHK-03, 07, 08, EC-CON-02, EC-SEC-06 (CSV injection) |
| Risks / open | Idempotent, race-free `startVisit` and `endVisit` rely on database constraints (NFR-DATA-01). |

### 6.7 CHK — Candidate Check-in (wave 2)

| | |
|---|---|
| Responsibility | The front-desk workflow: find the candidate or interview, show the day's candidates beside an optional photo, show the notice, handle camera problems, confirm. It is a use-case module: it decides nothing about visits itself. |
| Requirements | FR-CHK-01 to 07, FR-CHK-10, FR-CHK-11, FR-PRIV-01, FR-PRIV-02 |
| Owns | Photo (file reference, visit link, expiry date) and the photo store; the capture workflow |
| Calls | CAND (search), INT (the day's interviews), VIS (`startVisit`), SET (thresholds), AUTH, AUD |
| Called by | DASH (row action), PRIV (photo purge) |
| Provisional operations | `searchForCheckIn`, `attachPhoto`, `discardPhoto`, `confirmCheckIn` |
| Workflows | W1 (manual check-in), W2 (optional photo) |
| Key rules | BR-C-01, 03, 05, 06, 09; BR-P-01, 02 |
| Edge cases | EC-CHK-01 to 11, EC-CAM-01 to 11, EC-ID-01, 02, EC-NET-04, 07 |
| Risks / open | Camera needs HTTPS (OQ-30); device/browser support (OQ-31). A photo failure must never block check-in. The notice tick and photo access follow PRIV and AUTH rules. |

### 6.8 EXT — Time Extension (wave 2)

| | |
|---|---|
| Responsibility | Grant a 15-minute extension, never more than twice per interview, safely under concurrency and retries. |
| Requirements | FR-EXT-01 to 06 |
| Owns | Extension (interview, sequence 1 or 2, actor, time, old end, new end, optional reason, idempotency key) |
| Calls | INT (`findOverlaps`, `setEffectiveEnd`), VIS (is the candidate `IN`), SET (the constants), AUD, AUTH |
| Called by | DASH (row action) |
| Publishes | `interview.extended` |
| Provisional operations | `extend(interviewId, idempotencyKey, reason?)` |
| Workflows | W4 |
| Key rules | BR-E-01 to 09, BR-T-03 |
| Edge cases | EC-EXT-01 to 09, EC-CON-02 |
| Risks / open | The limit is enforced by a database-level guarantee, not only application code (NFR-DATA-01). |

### 6.9 TIME — Interview Time Tracking (wave 3)

| | |
|---|---|
| Responsibility | Compute everything that depends on "now": remaining or over time, overrun, late arrival, no-show flag, stale `IN` from an earlier day, actual duration. Run the scanner that detects overruns on the server. |
| Requirements | FR-TIME-02, 03; FR-INT-07, 08; FR-OUT-05; FR-DASH-06 (the calculation) |
| Owns | No data of its own: derived values only. The scanner reads INT and VIS. |
| Calls | INT (effective end, schedule), VIS (visit times), SET |
| Called by | NOT, DASH |
| Publishes | `overrun.detected` (interview, effective end) |
| Provisional operations | `timeFacts(interviewIds)`, `scanOverruns()` (worker) |
| Workflows | W3, first half |
| Key rules | BR-T-02 to 05, BR-C-04, BR-I-08, BR-O-05 |
| Edge cases | EC-TIME-01 to 04, EC-NOT-02, 03 |
| Risks / open | OQ-24 (alert latency target sets the scan interval). The scanner must tolerate restarts and run once, not twice (D-05). |

### 6.10 NOT — Notification Management (wave 3)

| | |
|---|---|
| Responsibility | Turn `overrun.detected` into exactly one Web Push alert per interview and effective end; retry; track delivery state; manage push subscriptions; keep the missed-alert list. |
| Requirements | FR-NOT-01 to 08, FR-NOT-11, 13 (FR-NOT-09 and 12 are shown by DASH, data from NOT); FR-NOT-10 withdrawn |
| Owns | PushSubscription, Alert (interview, effective end, recipient, state, attempts, acknowledged), DeliveryLog |
| Calls | TIME (events), INT (assigned TA, interview data), AUTH (users), SET (keys, text), AUD |
| Called by | DASH |
| Consumes events | `overrun.detected`, `interview.*`, `visit.ended`, `interview.extended`, `user.deactivated` |
| Publishes | `alert.state.changed` |
| Provisional operations | `subscribe`, `unsubscribe`, `sendTest`, `listUnacknowledged`, `acknowledge`, `process()` (worker) |
| Workflows | W3, second half |
| Key rules | BR-N-01 to 08 |
| Edge cases | EC-NOT-01 to 18, EC-SCH-05 |
| Risks / open | **RV-01**: push-only is an accepted limit. **RV-09**: subscriptions belong to a browser profile, which matters on shared PCs (DD-06). OQ-30: HTTPS required. Web Push provider rejections (404/410) must be handled. |

### 6.11 DASH — Dashboard (wave 4)

| | |
|---|---|
| Responsibility | The TA's working screen: day view, filters, statuses, highlights, quick actions, live refresh, banners for missed alerts and stale `IN` records. Contains no business rules of its own. |
| Requirements | FR-DASH-01 to 11; FR-NOT-09, FR-NOT-12 (display) |
| Owns | No data. A read model composed from INT, CAND, VIS, EXT, TIME and NOT. |
| Calls | INT, CAND, VIS, EXT, TIME, NOT, CHK (actions), AUTH |
| Called by | the web UI |
| Provisional operations | `dayView(date, filters)`, `summary(date)`, `changesSince(token)` |
| Workflows | Day view; row actions (check in, extend, check out) |
| Key rules | BR-T-06 (day boundary); display of BR-T-04 and BR-C-04 flags |
| Edge cases | EC-NET-01, 03, 06, EC-CON-03, EC-NOT-17, EC-OUT-01 |
| Risks / open | OQ-31 (devices), OQ-32 (accessibility). DD-03: polling vs push for refresh. NFR-PERF-01 targets apply here. |

### 6.12 PRIV — Privacy & Retention (wave 4)

| | |
|---|---|
| Responsibility | Enforce retention: purge or anonymise on schedule; run erasure on request through the operator tool. Orchestrates only: each data module performs its own purge. |
| Requirements | FR-PRIV-03, FR-PRIV-04 |
| Owns | RetentionRun log (what was purged, when) |
| Calls | CHK (photos), VIS, INT, CAND, NOT (logs), AUD (retention of audit itself), SET (periods) |
| Called by | the worker (scheduled) and the operator tool |
| Provisional operations | `runRetention()`, `eraseCandidate(id)` |
| Key rules | BR-P-01 to 03 |
| Edge cases | EC-PRV-01 to 03, EC-PRV-05 |
| Risks / open | OQ-25 legal review before G4; OQ-27 request handling; backup retention (EC-PRV-03). Purge must skip data tied to an `IN` visit (EC-PRV-02). |

## 7. Cross-cutting (platform) concerns

These are not business modules. Phase 5 specifies them once and every module uses them.

| Concern | Requirement | Applies through |
|---|---|---|
| Server clock, UTC storage, office-zone display | NFR-TIME-01, BR-T-01/02 | one clock service |
| Authorisation check on every request | FR-AUTH-01/02, NFR-SEC-01 | request pipeline |
| Input validation, output encoding, CSRF, rate limits | NFR-SEC-02 | request pipeline |
| Error and validation format; idempotency keys | SC-6 | request pipeline |
| Transactions and database constraints for invariants | NFR-DATA-01 | every write |
| Structured logging with correlation ids, no personal data | FR-AUD-03 | logger |
| Health endpoint, metrics, worker liveness | NFR-OBS-01 | platform |
| Scheduler and worker lifecycle (single runner) | NFR-REL-02, D-05 | worker process |
| Secrets and environment configuration | NFR-SEC-03 | deployment |
| Event publication | SC-5 | event mechanism |

## 8. Non-functional requirements by module

| NFR | Mainly affects |
|---|---|
| NFR-PERF-01 (dashboard load) | DASH, INT, VIS |
| NFR-PERF-02 (action latency) | VIS, CHK, EXT |
| NFR-PERF-03 (photo upload never blocks) | CHK |
| NFR-REL-01, 02 (alert latency, no loss or duplicates) | TIME, NOT |
| NFR-AVAIL-01, NFR-REC-01 | platform and DevOps |
| NFR-SCAL-01 | platform, TIME/NOT (two workers must not double-send) |
| NFR-SEC-01 to 03 | AUTH and platform |
| NFR-PRIV-01 | CAND, CHK, PRIV |
| NFR-USE-01 to 03 | DASH, CHK |
| NFR-OBS-01 | platform, AUD, NOT |
| NFR-MNT-01, 02 | all |
| NFR-DATA-01 | VIS, EXT, INT |
| NFR-TIME-01 | SET and platform |

## 9. Design decisions deferred to Phase 5 and 6

I am not deciding these here. Each becomes an ADR or a design section. **Update (Phase 5):** all eight are now resolved as proposals in [architecture.md](../architecture.md) §17 and ADR-0002 to ADR-0011; they were approved at gate G2 on 2026-12-15.

| ID | Decision | Why it matters |
|---|---|---|
| DD-01 | Is interview status **stored** and updated by events, or **derived** from visit records? | Single source of truth versus query speed; affects INT, VIS, DASH. |
| DD-02 | In-process event delivery, or a stored "outbox" for reliability? | Missed events could mean missed alerts. |
| DD-03 | Dashboard refresh by polling or by server push? | Simplicity versus freshness (FR-DASH-08). |
| DD-04 | Where the scheduler runs: a separate worker process, or inside the app with a lock? | Notification reliability, deployment simplicity. |
| DD-05 | Photo storage location, encryption and signed access | Privacy requirements FR-PRIV-02. |
| DD-06 | How push subscriptions tie to the signed-in user on shared devices (RV-09) | Alerts reaching the right person. |
| DD-07 | Default assigned TA for new interviews (RV-10) | Alert noise. |
| DD-08 | Code layout that makes the module boundaries enforceable | Maintainability (NFR-MNT-01). |

## 10. Requirement ownership

Every functional requirement has exactly one **owner** (the module that implements and specifies it) and, where needed, **supporting** modules. Generated from `requirements.md` and checked for completeness.

**Count per module**

| Module | Owned requirements |
|---|---|
| AUD | 4 |
| SET | 4 |
| AUTH | 7 |
| CAND | 5 |
| INT | 8 |
| VIS | 11 |
| CHK | 11 |
| EXT | 6 |
| TIME | 5 |
| NOT | 11 |
| DASH | 13 |
| PRIV | 2 |
| **Total** | **87** |

**Matrix**

| Requirement | Owner | Supporting | Priority |
|---|---|---|---|
| FR-AUTH-01 | AUTH |  | Must |
| FR-AUTH-02 | AUTH |  | Must |
| FR-AUTH-03 | AUTH |  | Must |
| FR-AUTH-04 | AUTH | NOT | Must |
| FR-AUTH-05 | AUTH |  | Must |
| FR-AUTH-06 | AUTH |  | Must |
| FR-AUTH-07 | AUTH | PRIV | Must |
| FR-INT-01 | INT |  | Must |
| FR-INT-02 | INT |  | Must |
| FR-INT-03 | INT | AUD | Must |
| FR-INT-04 | INT |  | Must |
| FR-INT-05 | INT |  | Must |
| FR-INT-06 | INT | EXT | Must |
| FR-INT-07 | TIME | DASH | Should |
| FR-INT-08 | TIME | DASH | Should |
| FR-INT-09 | INT |  | Must |
| FR-CAND-01 | CAND |  | Must |
| FR-CAND-02 | CAND |  | Must |
| FR-CAND-03 | CAND |  | Must |
| FR-CAND-04 | CAND | INT, VIS | Should |
| FR-CAND-05 | CAND |  | — |
| FR-DASH-01 | DASH |  | Must |
| FR-DASH-02 | DASH |  | Must |
| FR-DASH-03 | DASH |  | Must |
| FR-DASH-04 | DASH |  | Must |
| FR-DASH-05 | DASH | TIME | Must |
| FR-DASH-06 | DASH | TIME | Should |
| FR-DASH-07 | DASH |  | Should |
| FR-DASH-08 | DASH |  | Must |
| FR-DASH-09 | DASH | CHK, EXT, VIS | Must |
| FR-DASH-10 | DASH |  | Must |
| FR-DASH-11 | DASH |  | Must |
| FR-CHK-01 | CHK |  | Must |
| FR-CHK-02 | CHK | CAND, INT | Must |
| FR-CHK-03 | CHK |  | Must |
| FR-CHK-04 | CHK | CAND, INT | Should |
| FR-CHK-05 | CHK |  | Must |
| FR-CHK-06 | CHK |  | Must |
| FR-CHK-07 | CHK |  | Must |
| FR-CHK-08 | VIS | CHK | Must |
| FR-CHK-09 | VIS | CHK | Must |
| FR-CHK-10 | CHK | PRIV | Must |
| FR-CHK-11 | CHK |  | Should |
| FR-TIME-01 | INT | EXT | Must |
| FR-TIME-02 | TIME |  | Must |
| FR-TIME-03 | TIME |  | Must |
| FR-TIME-04 | VIS | TIME | Must |
| FR-EXT-01 | EXT |  | Must |
| FR-EXT-02 | EXT |  | Must |
| FR-EXT-03 | EXT |  | Must |
| FR-EXT-04 | EXT |  | Must |
| FR-EXT-05 | EXT |  | Must |
| FR-EXT-06 | EXT | INT, NOT | Must |
| FR-NOT-01 | NOT | TIME | Must |
| FR-NOT-02 | NOT | TIME | Must |
| FR-NOT-03 | NOT |  | Must |
| FR-NOT-04 | NOT |  | Must |
| FR-NOT-05 | NOT |  | Must |
| FR-NOT-06 | NOT |  | Must |
| FR-NOT-07 | NOT |  | Must |
| FR-NOT-08 | NOT | INT, VIS, EXT | Must |
| FR-NOT-09 | DASH | NOT | Should |
| FR-NOT-10 | NOT |  | — |
| FR-NOT-11 | NOT | AUTH | Must |
| FR-NOT-12 | DASH | NOT | Must |
| FR-NOT-13 | NOT |  | Should |
| FR-OUT-01 | VIS |  | Must |
| FR-OUT-02 | VIS |  | Must |
| FR-OUT-03 | VIS |  | Must |
| FR-OUT-04 | VIS |  | Should |
| FR-OUT-05 | TIME | DASH | Should |
| FR-HIST-01 | VIS |  | Must |
| FR-HIST-02 | VIS |  | Must |
| FR-HIST-03 | VIS |  | Must |
| FR-HIST-04 | VIS | AUD | Should |
| FR-AUD-01 | AUD |  | Must |
| FR-AUD-02 | AUD |  | Must |
| FR-AUD-03 | AUD |  | Must |
| FR-AUD-04 | AUD |  | Should |
| FR-SET-01 | SET |  | Should |
| FR-SET-02 | SET |  | Must |
| FR-SET-03 | SET | NOT | Should |
| FR-SET-04 | SET |  | — |
| FR-PRIV-01 | CHK |  | Must |
| FR-PRIV-02 | CHK |  | Must |
| FR-PRIV-03 | PRIV | CHK, VIS, INT, CAND, NOT | Must |
| FR-PRIV-04 | PRIV | CAND, INT, VIS, CHK | Should |

## 11. What happens next

Phase 4 sets up the documentation structure: one folder per module under `docs/modules/<code>/` with `plan`, `spec`, `design`, `tasks`, `tests` (and `research`/`review` when needed), plus project-level architecture, database, API, security, testing and DevOps documents.
