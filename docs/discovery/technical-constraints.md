# Technical Constraints, Dependencies & Risks

> **Superseded in parts (2026-12-15).** Decisions DEC-01 to DEC-27 in `docs/requirements/open-questions.md` replace several assumptions here: no automatic face matching (so D-03 and R-02 shrink to photo storage only), Web Push as the only alert channel (D-04, R-04), local accounts, manual interview entry. This file is kept as the Phase 1 snapshot.

| | |
|---|---|
| Phase | 1 — Project Discovery & Codebase Analysis |
| Status | Draft for review |
| Note | This lists constraints and risks only. No stack or architecture decision is made here; those belong to Phase 5 with ADRs. |

## 1. Constraints from the brief (hard)

| ID | Constraint | Technical consequence |
|---|---|---|
| C-01 | Photo capture is never mandatory | Check-in must be fully functional with no camera, no permission, no photo. The photo path is an enhancement, never a gate. |
| C-02 | Notifications must not rely solely on frontend timers; must work with the dashboard closed | A server-side scheduler or worker must detect overruns and send notifications. The browser is only a display. |
| C-03 | Max two 15-minute extensions per candidate per interview | Enforced on the server, atomically. Two concurrent requests must not produce a third extension (row lock or conditional update). Requests should be idempotent so a retry or double click does not consume an extension. |
| C-04 | Extension allowed only if the interview is ongoing | The server must check status is `IN`. Whether "ongoing" also covers a short grace period after scheduled end is an open question. |
| C-05 | No unnecessary services, dependencies or infrastructure | Strong bias toward a modular monolith, one database, and one worker process (or in-process scheduler). |
| C-06 | Audit history and application logs | Append-only audit trail of check-in, check-out, extension, cancel/reschedule and who did it. |
| C-07 | Do not code before approval | Phases 1–7 produce documents only. |
| C-08 | No delegation to subagents | I work directly. |

## 2. Constraints implied by the problem (derived — need confirmation)

| ID | Constraint | Why it matters |
|---|---|---|
| D-01 | **Server clock is the single time source.** All timestamps in UTC, displayed in one configured office time zone. | Client clocks drift, and overrun and extension logic must be consistent across users and devices. Time zone and multi-office needs are not stated. |
| D-02 | **Camera access needs a secure context** (HTTPS, or `localhost`). | `getUserMedia` is unavailable on plain HTTP over a LAN. An intranet deployment without TLS would silently lose the camera feature. Another reason camera must stay optional. |
| D-03 | **Camera and photo identification are biometric-adjacent.** Face matching processes biometric data; storing candidate photos is personal data. | Privacy law applies (e.g. India's DPDP Act 2023 or GDPR, depending on where candidates are). Needs consent, purpose limitation, retention rules, access control and encryption. Scope of "identification" must be decided before design (see R-02). |
| D-04 | **Notification delivery needs an outbound channel.** | Email needs SMTP or a mail API; chat needs a webhook or bot; browser push needs a service worker and VAPID keys, and works only if the user granted permission and has a browser/profile running. The channel is unspecified. |
| D-05 | **Scheduler must survive restarts and run once.** | A missed or duplicated overrun alert is a functional defect. Requires persisted notification state, deduplication keys, and a single active worker or a lock when scaled out. |
| D-06 | **Dashboard needs near-real-time updates.** | Another TA member's check-in should appear without manual refresh. Polling is the simplest option; server push (SSE/WebSocket) is a later decision. |
| D-07 | **Concurrent users editing the same interview** (two TAs check the same candidate in/out) | Optimistic concurrency or state-machine guards so state transitions are valid and idempotent (e.g. `Expected → IN → OUT`; no double check-in). |
| D-08 | **Candidate PII (name, email, phone, photo) is the sensitive core.** | Encrypted transport; photos stored outside the web root with access control; photos excluded from logs; role-based access; retention and deletion path. |
| D-09 | **Responsive UI** | TAs may use a tablet or phone at reception. The camera works on mobile only over HTTPS. |

## 3. Development environment inspected

Machine: Windows 11 Pro, PowerShell and Git Bash available.

| Tool | Version / state | Notes |
|---|---|---|
| Node.js / npm | 24.15.0 / 11.12.1 | npm registry reachable at the default `registry.npmjs.org` config (connectivity itself not tested). pnpm and yarn not installed. |
| Python / pip | 3.12.10 | |
| Java | 25.0.3 | Maven not installed. |
| .NET, Go | Not installed | |
| Git | 2.45.1, global identity configured | Project folder is not yet a git repository. |
| PostgreSQL | Two Windows services running: `postgresql-x64-14` and `postgresql-x64-17`; `psql` 17.10; something accepts connections on `:5432` | Unclear which instance owns 5432. Credentials and existing databases unknown. |
| Docker | CLI and daemon 29.9.3 (Docker Desktop) | The daemon was slow to answer (`docker info` took over 2 minutes on first call, likely cold start) but it works. Podman Desktop is also installed. Container workflow not yet exercised. |
| Free disk (C:) | ~72.6 GB | |
| Postman | Desktop shortcut present; the Postman plugin needs sign-in in this session | Useful later for API contract/testing. Not required. |

None of this fixes the stack. It shows that a Node/TypeScript or Python stack with PostgreSQL would run locally without installing anything, and that Java would too if wanted. The final choice is made in Phase 5 on requirements and team skills, not on what happens to be installed.

## 4. External dependencies (known or likely)

| Dependency | Status |
|---|---|
| Identity provider (SSO) | Unknown |
| Mail/chat/push provider for notifications | Unknown |
| Source of candidate / interview data (ATS, HRMS, calendar, spreadsheet) | Unknown |
| Face-recognition capability (library or cloud API) | Only if automated identification is in scope; otherwise none |
| Hosting, DNS, TLS certificate, secrets store, backups | Unknown — Phase 10 |
| Object/file storage for photos | Only if photos are stored |

## 5. Risks

| ID | Risk | Likelihood | Impact | Mitigation direction |
|---|---|---|---|---|
| R-01 | No schedule source defined — dashboard has no data | High | High | Decide input method in Phase 2 (G1). |
| R-02 | "Identify candidate from photo" is ambiguous. Automated face matching adds accuracy risk (false match checks in the wrong person), bias risk, legal exposure and a heavy dependency. | High | High | Clarify. Lowest-risk reading: show the photo and suggested candidates for human confirmation, with manual search always available. |
| R-03 | Privacy/legal obligations for photos and face data unknown | Medium | High | Legal/DPO input; consent notice; retention policy; encryption. |
| R-04 | Notification channel unspecified; push-only fails when no browser is open | High | High | Choose a server-sent channel (e.g. email or chat webhook); verify delivery independently (also required by Phase 11). |
| R-05 | Scheduler duplicates or misses alerts (restart, multiple instances, clock) | Medium | High | Persisted state, dedup key, single-runner lock, health check, alert on worker failure. |
| R-06 | Race on extension limit or double check-in | Medium | Medium | Server-side atomic checks plus idempotency keys; concurrency tests. |
| R-07 | Camera unavailable (permission denied, no device, HTTP origin, browser support) | High | Low if optional | Manual flow always present; clear fallback message. |
| R-08 | Duplicate candidate records (same person, different email/phone spelling) | High | Medium | Matching and merge rules in Phase 2; unique constraints where safe. |
| R-09 | Rescheduling / overlap semantics undefined (same interviewer double-booked, same candidate in two slots, extension colliding with the next interview) | High | Medium | Define rules in `business-rules.md`; warn vs block decision from the user. |
| R-10 | Local environment ambiguity (two PostgreSQL versions both running, unclear which owns port 5432; slow Docker cold start) | Medium | Low | Pin the PostgreSQL major version in Phase 5 and verify the local setup before Phase 8. |
| R-11 | Scope creep into a full ATS | Medium | Medium | Keep candidate management minimal; the brief is about office visits. |

## 6. Non-functional targets (not provided)

The brief says "performance, scalability" but gives no numbers. Phase 2 needs figures: interviews per day, concurrent TA users, number of offices, data retention period, acceptable notification latency (e.g. within 1 minute of expiry), availability expectation (business hours only?). Until then, designs will target a single-office, small-team workload and must stay easy to scale vertically.
