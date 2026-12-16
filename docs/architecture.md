# Architecture

| | |
|---|---|
| Phase | 5 — Technology Stack & Architecture |
| Status | **v0.2 — approved at gate G2 on 2026-12-15.** Changes follow change control. Deferred items are listed in the approval log in [gates.md](process/gates.md). |
| Inputs | Requirements v0.3 (G1 approved), module breakdown v0.1, decisions DEC-01 to DEC-34 |
| Decisions | [ADR index](adr/README.md): the reasoning and alternatives for each choice are in the ADRs, not repeated here |
| Related | [technology-stack.md](technology-stack.md) · [database-design.md](database-design.md) · [api-specification.md](api-specification.md) · [security-design.md](security-design.md) |

## 1. Design drivers

The few requirements that shape everything else:

| Driver | Source | Consequence |
|---|---|---|
| Overrun alerts must come from the server, not from a browser timer | FR-NOT-02, FR-TIME-03 | A background worker detects overruns from database state. |
| No lost and no duplicate alerts across restarts and several instances | NFR-REL-02 | Alerts are rows with a unique key; workers claim work with `SKIP LOCKED`; sending is re-validated just before it happens. |
| At most two 15-minute extensions, even under concurrency and retries | FR-EXT-03, FR-EXT-04, NFR-DATA-01 | The limit is a database constraint, not only application code. |
| One check-in per interview, one open visit per candidate | BR-C-02, BR-C-07, NFR-DATA-01 | Partial unique indexes on the visit table. |
| Web Push only, with a known limit | DEC-04 | The notification module owns subscriptions, delivery states and the missed-alert safety net. |
| Photo is optional, short-lived and private | FR-CHK-03, FR-CHK-10, FR-PRIV-02 | Check-in never depends on a photo; photos are encrypted, stored for 7 days and served only to signed-in users. |
| Small scale, one office | NFR-SCAL-01, DEC-12 | One application, one worker, one database. No queue, cache or search service. |
| Hosting undecided, HTTPS mandatory | DEC-18 | Host-neutral containers; TLS ends at the platform edge. |

## 2. System context

```mermaid
flowchart LR
    TA["TA user<br/>browser: React app + service worker"]
    OP["Operator<br/>command-line tool"]
    subgraph Platform["Your hosting platform (undecided, OQ-30)"]
        EDGE["TLS termination<br/>(reverse proxy / load balancer)"]
        APP["App container<br/>Fastify: API + static web files"]
        WRK["Worker container<br/>same image, different command"]
        DB[("PostgreSQL")]
    end
    PUSH["Browser vendors' push services<br/>(FCM, Mozilla, Apple)"]
    TA -- HTTPS --> EDGE --> APP
    APP --> DB
    WRK --> DB
    WRK -- "Web Push (VAPID)" --> PUSH -. "push message" .-> TA
    OP -- "runs on the server" --> DB
```

| Component | Responsibility | State |
|---|---|---|
| **Web app** (React single-page app) | Dashboard, check-in, forms, camera capture, push opt-in. A small service worker receives push messages and shows notifications. | None (server is authoritative) |
| **App** (Fastify) | HTTP API, serves the built web files from the same origin (no CORS), the request pipeline, all business modules. | Stateless; sessions live in the database |
| **Worker** | Overrun scan, alert delivery with retries, retention purge, heartbeat. Same code base and image as the app, started with a different command. | Stateless; all work state is in the database |
| **Operator tool** | Create or deactivate users, reset passwords, erase a candidate's data (FR-AUTH-07). Runs only on the server, against the same database. | None |
| **PostgreSQL** | System of record, constraints, the work queue for the worker, the authoritative clock. | All data |

Nothing else is needed: no message broker, cache, object store, search engine or identity provider.

## 3. Code structure (DD-08)

One repository, npm workspaces:

```
apps/
  api/              Fastify app, worker entry, operator CLI, all modules
    src/
      platform/     clock, config, db, logging, errors, idempotency, request context
      modules/
        aud/ set/ auth/ cand/ int/ vis/ chk/ ext/ time/ not/ dash/ priv/
          index.ts        the module's public operations and event types (only entry point)
          internal/       everything else; never imported from outside the module
      http/         route registration, one file per module, thin: validate → call module → shape reply
      worker/       scan, deliver, retention loops
      cli/          operator commands
  web/              React app (feature folders mirror the modules) and the service worker
packages/
  contracts/        zod schemas and TypeScript types shared by api and web (request/response shapes)
```

Boundary rules, enforced in CI by dependency-cruiser (ADR-0002):

1. A module is imported only through its `index.ts`.
2. A module may import only modules in an earlier build wave (AUD, SET, AUTH, then CAND, INT, then VIS, CHK, EXT, then TIME, NOT, then DASH, PRIV). Same-wave imports are forbidden except where the module breakdown lists the call.
3. Only the owning module reads or writes its tables. Other modules call its operations.
4. `http/`, `worker/` and `cli/` call modules; modules never import them.
5. `apps/web` imports only `packages/contracts`, never `apps/api`.

## 4. Request pipeline (cross-cutting)

Every API request passes the same steps, in this order. Modules do not repeat them.

1. **Request context** is created: a request id that the server always generates (one sent by a client is ignored, so a forged id cannot reach the log), start time. It carries the actor (SC-3) once known.
2. **Security headers, size limits, address rate limit** (600 a minute per client address; 10 a minute on sign-in; a 64 KB body limit, higher only on the photo route; JSON bodies only, so other types get 415).
3. **Authentication**: session cookie → session row → active user. Unauthenticated requests get 401, except `/healthz`, `/readyz`, `/api/v1/auth/login`.
4. **CSRF check** on every non-GET request (see security-design.md), then the **per-user rate limit** (300 a minute, 2 a minute on export). The user limit sits here because it needs to know who the user is. It is an in-memory counter, correct for one API process (RV-PLAT-03).
5. **Validation** of path, query and body against the shared zod schemas. Unknown fields are rejected.
6. **Idempotency** (SC-6): `Idempotency-Key` header on creating or state-changing POSTs.
7. **Handler**: opens one database transaction, calls the module operation, which writes its rows and its audit record in that transaction, then commits.
8. **Response shaping and error mapping** to the problem format. Internal errors return a generic message with the request id; details go to the log only.
9. **Access log** line: method, route, status, duration, request id, user id. No query values, no bodies.

## 5. State model (SC-1, DD-01 → ADR-0005)

The three statuses the TA sees are **derived**, not stored twice:

| Stored on the interview (`status`) | Visit row (non-voided) | Shown status |
|---|---|---|
| `scheduled` | none | **Expected** |
| `scheduled` | exists, no check-out | **IN** |
| `scheduled` | exists, with check-out | **OUT** |
| `cancelled` | none | Cancelled |
| `rescheduled` | none | Rescheduled (linked to the new interview) |

The visit table is the only place that says a candidate is in or out. Nothing has to be kept in step by events, so the two cannot disagree.

Allowed transitions and where each is enforced:

| Transition | Operation | Guard |
|---|---|---|
| Expected → IN | `VIS.startVisit` (called by CHK) | Interview `scheduled` and no open visit. Unique index on `visit(interview_id)` and on `visit(candidate_id)` where open. |
| IN → OUT | `VIS.endVisit` | Visit open. Guarded update; repeat returns the existing result (idempotent). |
| Expected → Cancelled | `INT.cancel` | No visit exists. Row lock on the interview first. |
| Expected → Rescheduled | `INT.reschedule` | No visit exists; creates the new interview in the same transaction. |
| IN → IN (new times) | `INT.delay`, `EXT.extend` | Visit open. |
| Correction | `VIS.correct` | Mandatory reason; before and after values kept (FR-OUT-04). |

Flags (late, no check-in, overrun, still IN from an earlier day) are computed by TIME from the facts and the current time; they are never stored.

## 6. Time (SC-2)

- **One clock: the database server's clock** (`now()` inside the transaction). Several app instances and the worker therefore always agree, and no client or app-host clock is trusted (BR-T-02). A `Clock` interface lets tests fix the time. **Rule (RV-G4-09):** the `Clock` reads the database `now()` once at the start of each transaction and the application passes that value into every statement; business times (check-in, check-out, extension, alert, audit `occurred_at`) never come from a SQL `DEFAULT now()`. That is what makes a fake `Clock` effective in tests without sleeping.
- Timestamps are `timestamptz`, stored as UTC and shown in the office zone (Asia/Kolkata, a setting). A day is the office-zone calendar day of the interview's scheduled start (BR-T-06); the day view converts the date to a UTC range.
- **Effective end** is stored on the interview. Initial value = scheduled start + duration. Extension sets `max(current end, now) + 15 min` (BR-T-03). `delay` shifts scheduled start and effective end by the same amount.
- The 15-minute step and the limit of 2 are constants in code (FR-SET-02). Thresholds (60 min early, 5 min late) and the zone are settings.
- The server's clock must be synchronised by NTP; the health check reports clock drift between the app host and the database (> 5 s is a warning).

## 7. Concurrency and idempotency

Rules every module follows:

1. **Lock order**: lock the interview row first (`SELECT … FOR UPDATE`), then the visit, then dependent rows. One order everywhere avoids deadlocks.
2. **Constraints are the last line of defence.** Code checks first to give good messages; the database refuses what code misses.
3. **Optimistic concurrency** on edited records: a `version` column; an edit sent with a stale version gets 409 (SC-8).
4. **Idempotency keys** (ADR-0012): the client creates a UUID per user intent and sends it again on retry. The key row is inserted in the same transaction as the action. A concurrent duplicate waits for the first to commit, then receives the stored response. Keys are kept 24 hours.
5. **Natural idempotency** also holds: repeating check-in returns the existing check-in; repeating check-out returns the existing check-out.

**Extension algorithm** (FR-EXT-03/04, BR-E-04): in one transaction —

```
lock interview row
require visit open (IN)                       → else 409 not_in
n = count(extension rows for interview)
require n < 2                                  → else 409 extension_limit_reached
now = database clock
new_end = max(effective_end, now) + 15 minutes
insert extension(interview, seq = n+1, old_end, new_end, actor, reason)
update interview set effective_end = new_end, version = version + 1
audit record; commit
```

The row lock serialises concurrent requests, and `UNIQUE(interview_id, seq)` with `CHECK (seq IN (1, 2))` makes a third extension impossible even if the code is wrong. A rejected attempt writes nothing, so it does not use up an extension (BR-E-09).

## 8. Events (SC-5, DD-02 → ADR-0006)

Two kinds, with different guarantees:

| Kind | Mechanism | Guarantee | Used for |
|---|---|---|---|
| **Audit** | Direct call to `AUD.record(tx, …)` inside the business transaction | Atomic: if the audit write fails, the action fails (module breakdown, AUD risks) | Every state change |
| **Domain events** | In-process notification **after commit** | Best effort; nothing depends on it for correctness | Wake-ups only: tell the dashboard hub to refresh, tell NOT to re-check sooner than the next tick |

**Correctness never relies on an event arriving.** The worker finds work by reading database state on a short cycle, and re-checks facts immediately before acting. A lost event can delay something by seconds; it cannot lose or duplicate an alert. This is why no outbox table or broker is needed.

The event catalogue in the module breakdown stays as the list of wake-ups and consumers. Payloads carry ids only.

## 9. Overrun detection and notification (DD-04 → ADR-0007, ADR-0008)

The worker runs one loop every **10 seconds** (setting, `WORKER_TICK_SECONDS`):

```mermaid
sequenceDiagram
    participant W as Worker
    participant DB as PostgreSQL
    participant P as Push service
    participant B as TA browser
    W->>DB: 1. scan: IN visits whose effective end has passed → insert alert (unique per visit + end, only if checked in before that end) + one pending delivery per recipient subscription
    W->>DB: 2. claim due deliveries (SKIP LOCKED, 60 s lease)
    W->>DB: 3. re-check: still IN? same effective end? subscription active?
    W->>P: 4. Web Push (encrypted, TTL 10 min, Topic = alert)
    P-->>W: 201 / 404 / 410 / 429 / 5xx
    W->>DB: 5. record outcome, next attempt or final state
    P-->>B: push message (if browser is running)
    B->>B: service worker shows notification (tag = alert)
```

1. **Scan (TIME + NOT).** *(Phase 6, CR-002: TIME reads the open visits and their interviews through INT and VIS and NOT inserts the alerts with the same unique key; the guarantees below are unchanged, and the single-statement form remains a valid optimisation.)* One SQL statement inserts an `alert` for each open visit whose interview's `effective_end <= now()` and which was checked in before that end (`checked_in_at < effective_end`; a candidate who arrives after the end is highlighted on screen but not pushed, DEC-33). `UNIQUE(visit_id, effective_end)` with `ON CONFLICT DO NOTHING` gives **at most one alert per effective end of a visit**, which is one per interview and effective end in normal use (FR-NOT-03), however many workers run. Keying on the visit also covers a voided and redone check-in (RV-ARCH-01). An extension moves the effective end, so a later overrun creates a new alert (BR-N-04).
2. **Recipients (BR-N-03).** The assigned TA's active subscriptions; if no TA is assigned, **or the assigned TA has no active subscription (DEC-32)**, all active subscriptions of active users (`recipient_mode` is `all` or `fallback`). If there are none at all, the alert is stored as `no_subscribers` and appears in the missed-alert list.
3. **Claim.** `UPDATE … WHERE state = 'pending' AND next_attempt_at <= now() … FOR UPDATE SKIP LOCKED` sets a 60-second lease. No database lock is held during the network call.
4. **Re-check just before sending (BR-N-02).** If the interview was checked out, cancelled, rescheduled, delayed or extended in the meantime, the delivery is marked `cancelled` and nothing is sent (FR-NOT-08).
5. **Send.** The payload shows first name, interviewer and minutes over (BR-N-06). `Topic` and the notification `tag` are derived from the alert id, so a re-sent message replaces the earlier one instead of showing twice.
6. **Outcomes.** 201 → `sent`. 404 or 410 → the subscription is gone: mark it `expired` and the delivery `gone`, no retry. 429, 5xx or network error → retry after 1, 2, 5, 10 minutes (BR-N-05), then `failed`. 400, 401, 403 → configuration fault: `failed`, logged as an error (alert for the operator, since all sends will fail).

**Guarantees and limits, stated honestly.**
- Detection and sending to the push service are server-side and at-least-once. A worker crash between a send and its record can repeat the send; the Topic and tag make the user see one notification (NFR-REL-02 as experienced by the user).
- Detection latency ≤ 10 s plus send time, so well within the proposed 60 s (NFR-REL-01, OQ-24). It restarts cleanly: on start the worker scans immediately and picks up anything overdue.
- **Not guaranteed (accepted, DEC-04):** that the browser is running, permission is granted, or the device is online. Mitigations: FR-NOT-11 (subscription status and test push), FR-NOT-12 (missed-alert banner and per-row alert state), FR-NOT-09 (in-app highlight), and `no_subscribers` / `failed` states that a TA can see.

**Missed-alert list.** An alert stays *open* until a TA user acknowledges it or its interview is checked out. Clicking the notification opens the dashboard on that interview and acknowledges the alert (EC-NOT-17). The dashboard shows open alerts with their delivery state.

## 10. Push subscriptions on shared devices (DD-06 → ADR-0008) and default assignee (DD-07)

- A subscription belongs to **one user and one browser profile** (unique on the push endpoint). If a different user opts in on the same browser, the subscription is **re-bound** to them, so a shared reception PC never alerts the previous user.
- **Signing out removes that browser's subscription.** Expiry of the session by inactivity does **not**, so alerts continue while the TA is away from the keyboard. (This matches the intent of FR-AUTH-03: expiry never silently drops a completed action.)
- Deactivating a user deletes their subscriptions immediately (`user.deactivated`).
- The settings screen shows each subscription's status and has a **Send test notification** button (FR-NOT-13).
- *Default assigned TA (RV-10, DEC-31):* the interview's assigned TA is pre-filled with its creator; the form lets the TA change or clear it. Cleared means "alert everyone subscribed".

## 11. Dashboard refresh (DD-03 → ADR-0011)

The dashboard **polls** one endpoint every 10 seconds while the tab is visible. The response carries the day's rows, summary counts, open alerts and the "still IN from an earlier day" banner, and an `ETag`; an unchanged state returns 304. After three consecutive failures (about 30 s) it shows a "not updating" banner with the time of the last update (FR-DASH-08). Row actions refetch immediately. For ≤ 20 users this is about 2 requests per second, simpler than a push channel and unaffected by proxies. Revisit if the user count grows well beyond the sizing.

## 12. Camera and optional photo (FR-CHK-03 to 07, FR-CHK-10)

1. Check-in is a single request: `POST /interviews/{id}/check-in`, with `noticeShown` and, if needed, `earlyConfirmed`. It never carries a photo, so a camera or upload problem cannot block it.
2. The camera opens only on request, using the browser's `getUserMedia` (needs HTTPS or localhost). The captured frame is shown **in the browser only** next to the day's expected candidates; the TA picks the candidate. There is no automatic matching (DEC-05).
3. After the check-in succeeds, the browser reduces the image (maximum 640 px side, JPEG) and uploads it with a second request, `PUT /visits/{id}/photo`. The server accepts it only if the visit exists and `notice_shown` is true. A failed upload offers a retry or "skip"; the check-in stands either way.
4. Photos are encrypted in the application (AES-256-GCM) and stored in their own table with an `expires_at` of 7 days; the worker deletes them at expiry. They are served only through an authenticated endpoint, with `no-store` caching (ADR-0010).
5. Every camera failure maps to a message and leaves the manual flow open (FR-CHK-06).

## 13. Logging, audit and observability (ADR-0013)

- **Application logs**: structured JSON to stdout (collected by the platform), with request id, user id, module, route and outcome. Redaction list for credentials, tokens, cookies and photo bytes; contact details are never logged (FR-AUD-03).
- **Audit**: `audit_record` table, append-only by database permission (the application role can insert and read, not update or delete). Written in the business transaction. Retention 1 year, purged by a separate restricted role (BR-A-02, BR-P-03).
- **Health**: `/healthz` (process up) and `/readyz` (database reachable, worker heartbeat younger than 60 s, clock drift). Worker writes a heartbeat row every tick.
- **Metrics** the platform should alert on: failed deliveries per hour, oldest pending delivery age, worker heartbeat age, overrun-to-send latency, 5xx rate, login failure rate. Exposed as a small authenticated or internal-only endpoint, or log-derived (decided with DevOps, Phase 10).

## 14. Deployment and scaling (ADR-0014)

- **Images:** one image, two commands: `node dist/server.js` and `node dist/worker.js`; the operator tool is `node dist/cli.js <command>`.
- **Environments:** development (local, Docker Compose with PostgreSQL), QA, staging/UAT, production. Same image everywhere; only configuration differs.
- **Configuration:** environment variables validated at start-up; the process refuses to start on a missing or invalid value. Secrets (database URL, push private key, photo encryption key, session signing keys) come from the platform's secret store, never the repository.
- **Migrations:** run as a separate step before the new version starts. Backward-compatible changes only (expand, then contract), so rollback of the application is possible (Phase 10).
- **Scaling:** more app instances behind the proxy need nothing extra (stateless). More workers are safe because of `SKIP LOCKED` and the unique alert key. The retention job takes an advisory lock so only one runs.
- **TLS** terminates at the platform edge; the app trusts `X-Forwarded-*` only from configured proxies and sets `Secure` cookies.

## 15. Failure behaviour

| Failure | Effect | Design response |
|---|---|---|
| Worker down | No new alerts or retention purge | `readyz` fails; platform restarts it; on start it scans at once; the dashboard highlight still shows overruns |
| Database down | App returns 503; nothing is lost that was committed | Clear error in the UI; worker retries |
| Push service unreachable or slow | Deliveries retry per back-off | State `failed` after the last retry; visible in the missed-alert list |
| Subscription expired (410) | One user stops receiving | Marked `expired`; their settings screen asks them to re-enable |
| App instance dies mid-request | Transaction rolls back | Client retries with the same idempotency key |
| Two workers at once | Normal | `SKIP LOCKED` and unique keys; no duplicates |
| Clock skew between app host and database | Warning only | All decisions use the database clock |
| Photo upload fails | Check-in already done | Retry or skip; no effect on the visit |
| Camera unavailable | None | Manual flow, message explains why |
| Browser tab left open for hours | Session ends after inactivity | Polling banner explains sign-in is needed; push subscription unaffected |

## 16. Where each shared contract lives

| Contract | Defined in |
|---|---|
| SC-1 state model | §5 |
| SC-2 time rules | §6 |
| SC-3 actor context | §4 (the request context carries `actor` = user, operator or system) |
| SC-4 audit event shape | [database-design.md](database-design.md) §5 |
| SC-5 events | §8 |
| SC-6 error, validation, idempotency | [api-specification.md](api-specification.md) §2 to §4 |
| SC-7 purge interface | [database-design.md](database-design.md) §7 |
| SC-8 identifiers, versions | [database-design.md](database-design.md) §1 |

## 17. Deferred decisions, now resolved (approved at G2)

| ID | Decision | ADR |
|---|---|---|
| DD-01 | Status is derived from the visit table | ADR-0005 |
| DD-02 | In-process events after commit; audit in the transaction; correctness from database state, no outbox | ADR-0006 |
| DD-03 | Dashboard polls every 10 s with ETag | ADR-0011 |
| DD-04 | Separate worker process, database-polling with `SKIP LOCKED`, no leader election | ADR-0007 |
| DD-05 | Photos encrypted in the app and stored in PostgreSQL, 7-day expiry | ADR-0010 |
| DD-06 | Subscription bound to user + browser; re-bound on new opt-in; removed on sign-out | ADR-0008 |
| DD-07 | Creator is the default assigned TA, changeable (DEC-31) | ADR-0008 |
| DD-08 | npm workspaces, module public interface, dependency-cruiser rules | ADR-0002 |

## 18. Open points carried past G2

OQ-05 volumes, OQ-24 latency, OQ-29 targets and OQ-34 backups and audit integrity (my proposals stand; confirm before G4); OQ-30 hosting (before Phase 10); OQ-31, OQ-32, OQ-41 and OQ-42 were answered afterwards (DEC-35 to DEC-38).
