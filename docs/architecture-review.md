# Architecture and Design Review (for gate G2)

| | |
|---|---|
| Phase | 5 — Technology Stack & Architecture |
| Status | v0.2: G2 outcome recorded in §6. Review of [architecture.md](architecture.md), [technology-stack.md](technology-stack.md), [database-design.md](database-design.md), [api-specification.md](api-specification.md), [security-design.md](security-design.md) and ADR-0002 to ADR-0014 |
| Reviewer | **Me (Claude), the author. This is a self-review, not an independent one.** OQ-41 asks who else should review. Findings below are real problems I found, not a formality, but a second reader will find more. |
| Severity scale | As in [gates.md](process/gates.md): Critical, High, Medium, Low |

**Result: no Critical and no High findings open.** Three Medium findings are resolved (RV-ARCH-01 by a design fix; RV-ARCH-03 and RV-ARCH-04 by your G2 decisions). Two Medium findings stay open as planned tasks: RV-ARCH-02 (UI design document) and RV-ARCH-05 (toolchain smoke test). Gate rule: do not pass a gate with unresolved critical issues.

## 1. Findings

| ID | Sev | Dimension | Finding | Required change / resolution | Status |
|---|---|---|---|---|---|
| RV-ARCH-01 | Medium | Data design | The alert de-duplication key was `(interview, effective end)`. If a mistaken check-in is voided and the candidate is checked in again after the end has passed, the second visit would never alert, because the first visit's row already holds the key. | Key on the visit: `UNIQUE (visit_id, effective_end)`. Updated in database design §3 and §4 and in architecture §9. In normal use this is still one alert per interview and effective end (FR-NOT-03). | **Resolved** |
| RV-ARCH-02 | Medium | UI / UX / accessibility | The brief asks for UI, UX, accessibility and responsiveness reviews, but no document describes the screens, flows, states (loading, empty, error, camera failure) or accessibility rules. DASH and CHK cannot be specified without them. | Add `docs/ui-design.md` in Phase 6 before the DASH, CHK and INT specifications: screen list, flows for check-in/extension/check-out, states, responsive rules (desktop, tablet, phone), WCAG 2.1 AA checklist. UI, UX and accessibility reviews run at G4. | Open, planned |
| RV-ARCH-03 | Medium | Security / usability | Idle timeout of 60 minutes with dashboard polling **not** extending the session (my reading of DEC-29). A TA screen left on all day will sign out at lunchtime and show the "not updating" banner. Alerts still arrive. | You decide: keep (safer), or let polling extend the session up to the 12-hour limit (more convenient, a stolen open screen stays usable longer). Documented in security-design §3 and §10. | **Resolved (DEC-34): kept at 60 minutes** |
| RV-ARCH-04 | Medium | Requirements | BR-N-01 and BR-T-04 define overrun as "IN and now > effective end". A candidate who arrives *after* the scheduled end (flagged as late, then checked in) is therefore overrun at the moment of check-in, and an alert fires within seconds: "X is 20 min over" when X has just walked in. Literal, but probably noise. | Options: keep the rule; or do not alert unless the candidate was IN when the end passed (alert only if `checked_in_at < effective_end`). No change made. Raised as OQ-45. | **Resolved (DEC-33): rule amended, CR-001** |
| RV-ARCH-05 | Medium | Technology | The package versions come from `npm view` and nothing is installed. The registry lists TypeScript 7 as the current version; compatibility of ESLint/typescript-eslint, Vitest and Kysely tooling with it is unverified. `crypto.argon2` in Node 24 is new. | First Phase 8 task: toolchain smoke test (install, build, lint, test, run, hash a password). Fallbacks: pin the previous TypeScript major; use `@node-rs/argon2`. Recorded in ADR-0003 and the stack document. | Open, planned |
| RV-ARCH-06 | Low | Security / DevOps | The operator tool needs the application database credentials, and for erasure also the retention role (to scrub audit values). Two credential sets on the server widen who could misuse them. | Phase 10: define who has server access, store both credentials in the platform secret store, and give the erasure command its own short-lived access if the platform allows. | Carried to Phase 10 |
| RV-ARCH-07 | Low | Security | Rate-limit counters are in memory, so with several app instances the limits multiply. | Accepted: lockout is stored in the database and is authoritative for sign-in; the in-memory limits are a coarse extra layer. | Accepted |
| RV-ARCH-08 | Low | Notifications / documentation | Web Push needs a running browser. Chrome and Edge normally keep running in the background unless the user turns that off; iOS and iPadOS only deliver to a web app added to the Home Screen. | User guide, UAT script and the onboarding checklist state this; the test button (FR-NOT-13) is the self-check. Part of RV-01 (accepted limit). | Carried to Phase 10 and 11 |
| RV-ARCH-09 | Low | Privacy | Audit rows keep before/after values that can include personal data; erasure must scrub them although audit is append-only, and backups keep purged data until they age out. | Separate retention role scrubs and audits the scrub (database design §7); backup retention and re-scrubbing after a restore are Phase 10 items (EC-PRV-03). The privacy review at G4 confirms the approach. | Carried to G4 |
| RV-ARCH-10 | Low | Privacy | The idempotency table stores replayed responses, which can contain candidate details, for 24 hours. | Covered by the 24-hour purge in database design §7. | **Resolved** |
| RV-ARCH-11 | Low | Design | Merged candidate records stay in the table (they point to the survivor). Search, dashboards and duplicate checks must ignore them. | Add to the CAND specification and tests (Phase 6). | Carried to Phase 6 |
| RV-ARCH-12 | Low | Requirements | Volume and performance numbers are still my proposals (OQ-05, OQ-24, OQ-29). The design is sized for them with wide margin (database design §8, ADR-0011). | Confirm or correct at G2. | Deferred; proposals stand, confirm before G4 |

## 2. How the review was done

| Review dimension (brief, Phase 7) | Done in Phase 5? | Basis |
|---|---|---|
| Requirement completeness and consistency | Re-checked against the design | Every Must requirement has an owner (module breakdown) and a design element (table below). The documentation checker passes. |
| Architecture and technical design | Yes (self-review) | Boundaries and waves are checkable; failure table in architecture §15; concurrency walked through for check-in, cancel, extension, alert send. |
| Database schema and API design | Yes (self-review) | §3 maps each business rule to a constraint; endpoints cover every workflow W1 to W6. |
| Security and privacy | Preliminary | Threat table in security-design §2; the formal review is gate G4, and the photo legal basis (OQ-25) is unresolved. |
| Performance and scalability | Preliminary, by calculation | See §4; measured in Phase 9. |
| Dependency and vulnerability | Preliminary | Licences listed; `npm audit` cannot run until packages are installed. |
| DevOps and deployment readiness | Preliminary | ADR-0014 lists what the platform must provide; the full hand-off is Phase 10. |
| UI design, UX, accessibility | **Not yet** | RV-ARCH-02. |
| Test coverage and edge cases | Not yet | Phase 6 `tests.md` and Phase 9. |
| Code quality | Not applicable yet | Phase 8. |

## 3. Business rules to database constraints

| Rule | Enforced by |
|---|---|
| BR-C-02 one open visit per candidate | partial unique index on `visit (candidate_id)` where open and not voided |
| BR-C-07 one check-in per interview, idempotent | partial unique index on `visit (interview_id)` where not voided; repeat returns the existing visit |
| BR-E-02 maximum two extensions | `UNIQUE (interview_id, seq)` and `CHECK (seq IN (1, 2))`, plus the row lock |
| BR-E-04, BR-E-09 atomic limit, rejected attempts not counted | one transaction with row lock; nothing is written on rejection |
| BR-N-01 one alert per effective end | `UNIQUE (visit_id, effective_end)` |
| BR-N-02 re-check before sending | worker re-validation step (architecture §9) |
| BR-I-05 no exact duplicates | partial unique index on `interview` |
| BR-I-06 duration bounds | `CHECK` on duration |
| BR-D-04 name plus email or phone | `CHECK` on `candidate` |
| BR-O-02 check-out time not editable | time from database clock; correction path audited (FR-OUT-04) |
| BR-A-02 audit append-only | no update or delete grant for the application role |

## 4. Non-functional requirements: where each is addressed

| NFR | Design element |
|---|---|
| NFR-PERF-01 dashboard ≤ 2 s | one query set per refresh, partial indexes (database design §6); a day is ≤ 200 rows |
| NFR-PERF-02 actions ≤ 1 s | single transaction, indexed lookups, no external calls in the request |
| NFR-PERF-03 photo never blocks | photo is a separate request after check-in (architecture §12) |
| NFR-REL-01 alert ≤ 60 s | 10-second tick plus send time; immediate scan on worker start |
| NFR-REL-02 no loss, no duplicates | unique alert key, `SKIP LOCKED`, lease, re-check, `Topic` + `tag` |
| NFR-AVAIL-01 99.5 % in office hours | stateless app and worker, platform restart and health probes; the database is the single point (managed service, Phase 10) |
| NFR-REC-01 backups, RPO 24 h, RTO 4 h | managed daily backups; targets need OQ-34 |
| NFR-SCAL-01 sizing | one office, 20 users, 200 interviews a day, about 2 requests per second of polling; scale-out by instances |
| NFR-SEC-01 to 03 | security-design §3 to §8 |
| NFR-PRIV-01 | minimal candidate fields, optional photo, automatic retention |
| NFR-USE-01 to 03 | server-computed `actions`, three-interaction check-in, accessibility rules in the UI design (RV-ARCH-02) |
| NFR-OBS-01 | health endpoints, structured logs, heartbeat, named metrics (ADR-0013) |
| NFR-MNT-01, 02 | ADR-0002 boundaries, shared contracts, traceability checker |
| NFR-DATA-01 | constraints in §3 above |
| NFR-TIME-01 | database clock, UTC storage (ADR-0004) |

Polling load: 20 users × 6 polls a minute = 120 requests a minute, about 2 a second, each a handful of indexed queries.

## 5. What gate G2 asks of you

G2 covers the architecture and technology (see [gates.md](process/gates.md)). To approve, I need:

1. **Approve the architecture and stack**: modular monolith with one worker, PostgreSQL, TypeScript/Fastify/React, ADR-0002 to ADR-0014 (ADR-0014 stays provisional until hosting is chosen).
2. **Answer or accept my suggestion for the design questions:** OQ-43 (default assigned TA), OQ-44 (fallback when the assigned TA is unreachable), OQ-45 (alert on late arrival), and RV-ARCH-03 (idle timeout).
3. **Confirm or correct the numbers:** performance, availability, volumes and the 60-second alert target (OQ-05, OQ-24, OQ-29, OQ-34).
4. **Say who else reviews and signs off** (OQ-41, OQ-42), and whether G2 may pass with hosting (OQ-30) still open. I recommend yes: the design is host-neutral, but OQ-30 must be answered before Phase 10, and the HTTPS requirement cannot be waived.
5. Remaining carried items: the legal review for photos (OQ-25) before G4; OQ-27, OQ-28 (erasure requests, photo access); OQ-31, OQ-32 (devices, accessibility language).

## 6. Gate G2 outcome

**Approved on 2026-12-15.** Your decisions: DEC-31 (creator is the default assigned TA), DEC-32 (fall back to all subscribers when the assigned TA is unreachable), DEC-33 (no push alert for a candidate who arrives after the effective end), DEC-34 (idle timeout 60 minutes, polling does not extend it). The rule changes are recorded as CR-001, with new acceptance criteria and edge cases.

**Not answered, my proposals stand** (also in the approval log in [gates.md](process/gates.md)):
- Before G3: Git host and CI (OQ-40).
- Answered afterwards (2026-12-15): devices, accessibility, reviewers and sign-offs (DEC-35 to DEC-38).
- Before G4: volumes, targets and backup targets (OQ-05, OQ-24, OQ-29, OQ-34); legal review of photo storage (OQ-25); erasure requests and photo access (OQ-27, OQ-28).
- Before Phase 10: hosting (OQ-30).
