# Design, Security and Quality Review (gate G4)

| | |
|---|---|
| Phase | 7 — Reviews & Quality Gates |
| Status | v0.1, **approved at gate G4 on 2026-12-16** (decisions DEC-40 to DEC-46). **Self-review by the author; the only other human reviewer is you (DEC-37, DEC-38).** |
| Reviewed | Architecture, technology stack, database design, API specification, security design, `ui-design.md`, the 12 module designs, `testing-strategy.md`, `implementation-plan.md`; a dependency resolution and `npm audit` run on 2026-12-15 |
| Earlier reviews | Requirements: [requirements/review.md](requirements/review.md) (G1). Architecture: [architecture-review.md](architecture-review.md) (G2). Module specifications: [spec-review.md](spec-review.md) (G3). This file adds the G4 reviews and does not repeat them. |
| Result | **0 Critical findings. 1 High (photo legal basis, now decided: DEC-40). 11 Medium, 9 Low.** 12 findings were fixed in the documents during this review, 2 were closed as accepted or as designed, 3 are carried to Phase 10, and the 5 that needed your decision were all decided on 2026-12-16 (DEC-40 to DEC-46, §4). |

## 1. Which reviews were done

The brief lists twelve review types. Some can only be partly done before code exists. This table says what was reviewed and what is left.

| # | Review | Done now | Left for later |
|---|---|---|---|
| 1 | Requirement completeness and consistency | G1 and G3: IDs, ownership, traceability checked by script (0 errors, all 68 Must requirements have a task and a test, every acceptance criterion has a test, every edge case is covered) | Change-controlled updates as they occur |
| 2 | Architecture and technical design | G2, plus the clock rule and the visit consistency constraint added here (RV-G4-09, 10) | Code review at G5 |
| 3 | Database schema and API design | §3 | Migration review per module at G5 |
| 4 | Security and privacy | §5 (threats, ASVS Level 1 walk-through, privacy) | Build-time scans and the manual security pass at G6 |
| 5 | UI design | §7 | Build and visual check at G5 and G6 |
| 6 | UX and usability | §7 | Usability test with TA staff at G7 (NFR-USE-01) |
| 7 | Accessibility | §7 (design rules and contrast ratios) | axe, keyboard and screen-reader passes at G6 and G7 |
| 8 | Performance and scalability | §8 (design-level) | Measured at G6 with the load scripts |
| 9 | Test coverage and edge cases | §9 and [testing-strategy.md](testing-strategy.md) | Execution in Phases 8 and 9 |
| 10 | Dependency and vulnerability | §6, with a real lockfile resolution and `npm audit` | Every build; before each release |
| 11 | Code quality and maintainability | §10 (design-level: boundaries, conventions, checklist) | Real code review at G5 |
| 12 | DevOps and deployment readiness | §11 (design-level gaps) | Phase 10 |

## 2. Findings

Severity: **Critical** blocks the gate; **High** must be fixed or decided before the gate; **Medium** should be fixed or consciously accepted; **Low** minor. Status: *Resolved* = the documents were changed in this review; *Decision* = needs you; *Carried* = scheduled for a later phase with an owner and a place.

| ID | Sev | Area | Finding | Required change and resolution | Status |
|---|---|---|---|---|---|
| RV-G4-01 | Medium | Security | The lockout (5 failures, 15 minutes) lets anyone who knows a username lock that account out repeatedly. With about 20 users and guessable names, a person could keep a colleague from signing in. Alerts are not affected (they do not need a session). | Accept for release 1. Controls: IP rate limit on sign-in; `user reset-password` now also clears the lock (AUTH design), so the operator can unblock at once; Phase 10 alert on any lockout. Revisit with MFA in release 2. | Resolved (accepted, DEC-43) |
| RV-G4-02 | Medium | Security / DevOps | The operator tool is controlled only by access to the server. The operator name is typed in, not authenticated, and the retention credential can change audit rows. Whoever has shell access has full power. (Extends RV-ARCH-06.) | Phase 10 requirements: shell access only for named operators; operating-system session logging; the retention credential readable only by the operator group; the tool records the OS user next to the typed name (already designed). Added to the DevOps hand-off list (§11). | Carried to Phase 10 |
| RV-G4-03 | **High** | Privacy / legal | Storing a candidate's photo for 7 days has no confirmed legal basis (OQ-25, "not sure yet"). The design is conservative (optional, notice and tick, encrypted, 7-day expiry, no matching, audited views), but nobody qualified has reviewed it. security-design §10 lists this as blocking G4. | **Your decision (D-1):** accept the residual risk and run a legal check in parallel before go-live; or defer photo capture to release 2 (check-in tasks are not affected, photo tasks are isolated in CHK); or hold G4 for a legal review. | Resolved by DEC-40: risk accepted, legal check required before go-live |
| RV-G4-04 | Low | Security | The session cookie is `SameSite=Strict`. Clicking a push notification opens the app in a new window. Browsers should send the cookie (the request comes from the same site's service worker), but this is unverified and a failure would show the sign-in page on every alert click. | Test added to TC-NOT-06 (staging, real browsers). If a browser does not send it, relax to `Lax`; CSRF token and Origin checks stay as they are. | Resolved (verify in staging) |
| RV-G4-05 | Low | Security | The CSP is `style-src 'self'` with no inline styles. React's `style` prop is allowed, but a library that adds `<style>` tags or style attributes would break silently in production only. | TC-PLAT-04 now runs the end-to-end suite under the production CSP and fails on any violation report. | Resolved |
| RV-G4-06 | Low | Privacy | Search terms (email, phone) travel in GET query strings, which an edge proxy or platform access log may record. The application's own logs already exclude query values. | Phase 10 requirement: edge and platform access logs must not record query strings. Added to the hand-off list (§11). Switching to POST was considered and rejected as unnecessary churn once logs are controlled. | Carried to Phase 10 |
| RV-G4-07 | Low | Privacy | Staff data (username, display name, IP and user agent in sessions and audit rows) had no stated retention. Deactivated accounts stay referenced by audit rows. | Stated in security-design §6: sessions are purged after expiry, audit rows (with IP) after one year, the account row is kept while referenced and can be removed by the operator once nothing references it. A short staff privacy statement is part of the user guide (Phase 11). | Resolved |
| RV-G4-08 | Medium | UX / security | The idle-timeout warning said it shows "where the user is active", but the server counts requests, not mouse movement, and polling does not extend the session. "Stay signed in" had no defined action. | AUTH design: the warning appears 2 minutes before `idleExpiresAt` regardless of page activity; "Stay signed in" calls `GET /auth/session` without the background header, which extends the idle expiry. | Resolved |
| RV-G4-09 | Medium | Design / testing | "The database clock is the single time source" and "tests use a fake clock" conflict if business times come from SQL `DEFAULT now()`: a fake clock would have no effect, and time-dependent tests would need real waiting. | Architecture §6: the `Clock` reads the database `now()` once per transaction and the application passes that value into every statement; no SQL default for business times. T-PLAT-05 updated. | Resolved |
| RV-G4-10 | Medium | Database | `visit.candidate_id` repeats the interview's candidate. A bug or a bad merge could make them differ, which would break the one-open-visit-per-candidate rule. | Deferrable composite foreign key `visit (interview_id, candidate_id)` → `interview (id, candidate_id)` (database-design §4, VIS design); deferred so a merge can re-point both in one transaction. Test added to TC-PLAT-07. | Resolved |
| RV-G4-11 | Medium | Notifications / UX | iPhone and iPad deliver Web Push only to a web app added to the Home Screen, which needs a web app manifest. None was designed, although phones are in scope (DEC-35). | T-NOT-09 now includes the manifest and icons. If any TA user has an iPhone, UAT tests one real device (D-8). | Resolved (iOS out of scope, DEC-45) |
| RV-G4-12 | Medium | Technology | Resolving the planned dependencies fails: TypeScript 7.0.2 is outside typescript-eslint 8.76's supported range (`>=4.8.4 <6.1.0`). Without the check, Phase 8 would have started with a broken toolchain. | Pin TypeScript 6.0.3 (latest below 6.1). technology-stack §2 updated; T-PLAT-01 re-verifies the toolchain; revisit when typescript-eslint supports 7. | Resolved |
| RV-G4-13 | Low | Dependencies | Audit results (§6): 0 known vulnerabilities; two licences and two install scripts to be aware of. | Accepted. CI audit gate defined (§6). | Resolved |
| RV-G4-14 | Low | Performance | The CSV export streams up to about 75 000 rows and shared the general rate limit; the database connection pool had no stated limits. | Export limited to 2 per minute per user (API spec §8); pool limits per process in T-PLAT-06 (app 10, worker 5). | Resolved |
| RV-G4-15 | Medium | Testing / privacy | No test covered restoring a backup after erasures: purged personal data would come back (EC-PRV-03). | TC-PLAT-20 (restore drill) now includes re-applying erasures made since the backup and checking the result. The erasure command already logs a line for this purpose. | Resolved (executed in Phases 10 and 11) |
| RV-G4-16 | Low | Accessibility | Row action buttons repeat on every row; "Check in" alone is not a useful name for a screen-reader user. | ui-design §9: row actions name their candidate ("Check in Priya Shah"). | Resolved |
| RV-G4-17 | Low | UX | The phone-camera check-in item was left open in `ui-design.md` §11 at G3 and was not in the C-01 to C-09 list. | Resolved as drafted: allowed by design on phones, not a tested primary path; phones are mainly for the dashboard, extend, check-out and alerts. | Resolved |
| RV-G4-18 | Medium | DevOps | Hosting (OQ-30), CI host (OQ-40) and backup and recovery numbers (OQ-34) are unanswered. Phase 10 and the first real push test cannot start without them. | Decision needed by the start of milestone M3 (implementation-plan §6). | Resolved: decision before M3 (DEC-46) |
| RV-G4-19 | Low | DevOps | Operational items outside the application are listed but unowned until Phase 10 (NTP, non-root image, read-only file system, database TLS and encryption, secret store, VAPID key handling, edge headers). | Checklist in §11, to become the DevOps hand-off document. | Carried to Phase 10 |
| RV-G4-20 | Medium | Requirements | Performance, availability and recovery targets are still my proposals (OQ-05, OQ-24, OQ-29, OQ-34); tests marked ⚠ depend on them. | Confirm or correct at G4 (D-2). Tests are parameterised and do not change. | Resolved (confirmed, DEC-41) |
| RV-G4-21 | Medium | Privacy | How an erasure or photo-access request is received, verified and answered (OQ-27, OQ-28) is only my proposal (MS-PRIV-04). | Confirm or replace at G4 (D-3); the runbook is written in Phase 10. | Resolved (confirmed, DEC-42) |

Carried from earlier reviews and unchanged: RV-SPEC-13 (single human reviewer), RV-SPEC-14 (real push cannot be automated; manual staging tests planned), RV-SPEC-16 (brand font and logo files still to be supplied), RV-ARCH-05 (toolchain smoke test is T-PLAT-01; partly pre-checked in §6).

## 3. Database schema and API design

**Checked and found sound:**
- Every invariant that must never break is a constraint, not only code (database-design §4): one open visit per candidate, one visit per interview, at most two extensions per interview, one alert per effective end, one subscription per browser, anonymisation keeps a contact or a marker.
- Transaction and lock order is the same everywhere (interview row first), with the unique indexes as the backstop. The extension and check-in designs follow it explicitly; the check-out design is to be confirmed against it at G5.
- Every table has one owning module that alone writes it; retention goes through each owner's id-based purge in a fixed order; the retention role is the only one that can delete audit rows.
- Indexes cover each query on the day view, search, overrun scan, claim queue and retention; at 200 interviews a day nothing needs partitioning.
- The retention order (children before parents, candidates last) is fixed in the PRIV design and proven by TC-PRIV-03, which purges a fully populated database and checks for foreign-key errors and orphans. Deleting a push subscription sets the delivery's `subscription_id` to null.
- The API has one error format with stable codes, idempotency keys on every state-changing POST, versions on editable records, confirmable warnings that the server re-evaluates, additive versioning, no unknown fields.

**Changed by this review:** composite foreign key for visit consistency (RV-G4-10); deferred-constraint merge test; export rate limit (RV-G4-14); idle-warning action defined (RV-G4-08).

**Accepted as designed:** `GET /visits/export.csv` writes an audit record on a GET, which departs from "GET has no side effects" on purpose (the audit is the point); it is recorded in the VIS design. `POST /interviews/conflicts` is a read-only POST with no idempotency key, stated in the API specification.

## 4. Decisions needed from you at G4

| # | Decision | My recommendation |
|---|---|---|
| D-1 | **DECIDED (DEC-40): accept, legal check before go-live.** Photo storage with an unknown legal basis (RV-G4-03). Accept the risk and get a legal check before go-live; defer photos to release 2; or wait for a legal review before G4. | Accept and run the legal check in parallel, because photos are optional, short-lived and never matched. If any doubt, defer: only CHK photo tasks are affected. |
| D-2 | **DECIDED (DEC-41).** **Proposed numbers (RV-G4-20):** dashboard load ≤ 2 s and actions ≤ 1 s (p95), alert within 60 s of the end, up to 200 interviews a day and 20 TA users at once, availability 99.5 % in office hours, RPO 24 h and RTO 4 h. | Confirm, or tell me the real figures. |
| D-3 | **DECIDED (DEC-42).** **Erasure and photo-access request handling (RV-G4-21):** requests reach the operator outside the app, who verifies identity by the organisation's own procedure and runs `candidate erase` or `candidate export`. | Confirm, or give the organisation's procedure. |
| D-4 | **DECIDED (DEC-43).** **Lockout abuse (RV-G4-01) and no MFA (DEC-29):** accept both for release 1 with the controls listed. | Accept; MFA is first on the release 2 list. |
| D-5 | **DECIDED (DEC-46), answered 2026-12-16 by DEC-47 to 49: local only, GitHub without CI, no production backups yet; production decisions before deployment.** **Hosting, CI host and backup targets (RV-G4-18):** decide OQ-30, OQ-40 and OQ-34 before milestone M3. | Answer as early as possible; development and CI do not wait for them. |
| D-6 | **DECIDED (DEC-44).** **TypeScript pinned to 6.0.3 (RV-G4-12)** instead of 7. | Approve. |
| D-7 | **DECIDED (DEC-44).** **Proposed test tools** (ZAP baseline or equivalent, k6 or autocannon, gitleaks or equivalent) are free and run in CI or locally. | Approve; the CI host may change the choice. |
| D-8 | **DECIDED (DEC-45): no iOS users.** **Does any TA member use an iPhone or iPad?** If yes, UAT includes one real device and the Home Screen install guide matters (RV-G4-11). | Tell me; if none, iOS is documented as unsupported for alerts. |

## 5. Security and privacy review

**Threat model:** the table in [security-design.md](security-design.md) §2 lists 18 threats with controls. This review re-read each against the module designs and found a corresponding control in the designs. I did not trace every control to an individual test case; that traceability is part of G5 and G6. New or changed: lockout abuse (RV-G4-01), session cookie on notification click (RV-G4-04), CSP regressions (RV-G4-05).

**OWASP ASVS Level 1 walk-through** (the baseline named in NFR-SEC-01). "Designed" means a control exists in the specification and a test case covers it; it is verified for real at G6.

| Chapter | Result | Notes |
|---|---|---|
| V1 Architecture | Designed | Threat table, trust boundaries, module boundaries enforced by tooling |
| V2 Authentication | Designed, one gap | Length 12 to 128, no composition rules, Argon2id, generic errors, constant-time-ish unknown-user path, lockout, operator-issued one-time passwords, forced change. L1 asks for a breached-password check: a bundled list of the most common passwords approximates it (no network call). No MFA at L1 is allowed (DEC-29) |
| V3 Session | Designed | Random 256-bit token, hash at rest, new token on sign-in, idle and absolute timeouts, revocation on sign-out, password change and deactivation, `HttpOnly`, `Secure`, `SameSite`, `__Host-` prefix (RV-G4-04) |
| V4 Access control | Designed | Deny by default with a route inventory test; one role; record ids are UUIDs; CSRF token plus Origin check; operator tasks outside the API |
| V5 Validation, encoding | Designed | Shared zod schemas, unknown fields rejected, parameterised SQL only, React escaping, CSV formula neutralisation |
| V7 Error handling, logging | Designed | Generic 5xx with request id, redaction list, audit in the business transaction, security events logged |
| V8 Data protection | Designed, one gap | `no-store` on personal data, photo encryption, no sensitive data in logs. Search terms in query strings are the gap (RV-G4-06, Phase 10) |
| V9 Communications | Platform dependent | HSTS and TLS at the edge are Phase 10 (RV-G4-18, RV-G4-19) |
| V10 Malicious code | Designed | Small pinned dependency set, audit and licence gate, secret scan, no external calls from the browser (CSP) |
| V11 Business logic | Designed | Rules enforced as constraints and under row locks, idempotency, rate limits, concurrency tests |
| V12 Files | Designed | JPEG by signature, size limit, never executed or decoded on the server, stored encrypted in the database, served with `nosniff` |
| V13 API | Designed | Content types enforced, CSRF, rate limits, problem+json |
| V14 Configuration | Designed | Security headers, no debug in production, secrets from the environment, build in a minimal non-root image (RV-G4-19) |

**Privacy review**
- *Data held:* candidate name and one or both contacts; optional photo (7 days); interview and visit times; staff accounts. No date of birth, address, documents or biometric template (DEC-05).
- *Purpose and minimisation:* each field has a stated use; photos only help the TA pick the candidate; the CSV excludes contacts and notes.
- *Retention:* enforced by a daily job with a run record (FR-PRIV-03); open visits never purged; staff data covered (RV-G4-07).
- *Rights:* erasure and access are operator commands (FR-PRIV-04); the handling procedure needs your confirmation (RV-G4-21).
- *Notice:* shown before the camera opens; the tick is stored with the visit; the wording is a draft for legal review (RV-G4-03).
- *Third parties:* the only outside parties are the browser vendors' push services, which see ciphertext and the endpoint. No analytics, fonts or scripts are loaded from outside (CSP).
- *Legal basis:* unknown (OQ-25). Decision D-1.

## 6. Dependency and vulnerability review

I resolved the planned dependency set into a lockfile in a scratch folder (nothing was installed or run) and ran `npm audit` against the live registry on 2026-12-15.

| Check | Result |
|---|---|
| Resolution | **Failed at first**: TypeScript 7.0.2 conflicts with typescript-eslint 8.76.0's peer range (RV-G4-12). With TypeScript 6.0.3 it resolves. |
| Size | 366 packages in total, 121 of them runtime (server and browser together); 14 direct runtime dependencies |
| Known vulnerabilities | **0** (info, low, moderate, high, critical all zero) |
| Licences | MIT 295, Apache-2.0 19, ISC 13, BSD 18, BlueOak 7, MPL-2.0 13, Python-2.0 1. MPL-2.0 packages: `web-push` (runtime, file-level copyleft, fine for unmodified use) and `lightningcss` with its platform builds (development only, via Vite). No GPL, AGPL or unlicensed packages. |
| Install scripts | `esbuild` and `fsevents` (development only). CI installs with `npm ci --ignore-scripts` and rebuilds `esbuild` explicitly. |
| Maintenance | `web-push` 4.0.0 modified 2026-11-06; `libphonenumber-js` 2026-12-03; `dependency-cruiser` 2026-12-08; `kysely-codegen` 2026-02-16 (development tool only). `web-push` brings four small dependencies (`asn1.js`, `http_ece`, `https-proxy-agent`, `jws`); sending is isolated behind NOT's sender interface, so it can be replaced if it stalls. |
| Limits of this check | It reads the lockfile only. It cannot find unreported vulnerabilities, malicious packages or issues in the container base image. |

**Gate to apply in CI (T-PLAT-10):** fail on any high or critical finding in runtime dependencies (`npm audit --omit=dev --audit-level=high`); report others; re-run at every build, at least monthly, and before each release; scan the container image; new runtime dependencies need your approval. The lockfile and `npm ci` make builds reproducible.

## 7. UI, UX and accessibility review

**Reviewed:** [ui-design.md](ui-design.md) against FR-DASH-10 and 11, FR-CHK-06, NFR-USE-01 to 03 and WCAG 2.1 AA.

**Found sound:** colour pairs are contrast-checked (text 17.9:1, muted text 7.3:1, input border 3.7:1, focus ring 7.1:1, every status chip pair at least 4.8:1); status is never colour alone (icon, word, border); table becomes cards below 640 px with no horizontal page scroll from 320 px; every state (loading, empty, error, offline, stale, conflict, expired) is defined; every camera failure has a "continue without photo" route; the check-in path is two interactions after finding the row (NFR-USE-01 asks for three); keyboard, focus, live-region and zoom rules are stated; fonts and logo are self-hosted for the CSP.

**Changed:** idle-timeout warning made workable (RV-G4-08); row action names (RV-G4-16); web app manifest for iOS (RV-G4-11); phone-camera item closed (RV-G4-17).

**Left for later (needs a running UI):** real contrast and focus checks on the built screens, screen-reader passes (NVDA with Firefox, VoiceOver with Safari), the usability test with TA staff (NFR-USE-01), the idle-warning wording, and the Coditas font and logo files.

## 8. Performance and scalability review

- **Dashboard:** one endpoint, six indexed reads for at most 200 interviews; target p95 ≤ 2 s (proposed). At 20 users polling every 10 s that is about 2 requests a second; paused tabs do not poll; ETag lets unchanged days return 304. A 2-second server cache keyed by day is the first remedy if measurements disagree.
- **Writes:** one transaction per action with a single row lock; contention only between actions on the same interview, which is the point.
- **Worker:** a 10-second tick reads only open visits (a handful) through indexes; claims deliveries with `SKIP LOCKED`; retries bounded. 50 simultaneous overruns means 50 alerts and a few hundred deliveries, well inside the 60-second target.
- **Photos:** stored in their own table, at most about 140 MB at any time, downscaled in the browser to 640 px, never read by ordinary queries.
- **CSV export:** streamed in constant memory, limited to 366 days and 2 requests a minute per user (RV-G4-14).
- **Scaling:** two or more app instances and several workers are safe by design (database locks, constraints, advisory lock, `SKIP LOCKED`); this is tested (TC-PLAT-18). Beyond one office or about ten times the volume the first changes are a connection pooler and the dashboard cache.
- **Connections:** per-process pool limits fixed in T-PLAT-06 so PostgreSQL's limit is not exceeded by two app instances, one worker and the operator tool.
- **Not yet known:** real latency. The load scripts (T-PLAT-12) measure it at G6 with the numbers you confirm (D-2).

## 9. Test coverage and edge-case review

- **Coverage:** 205 test cases and 120 tasks across 13 documents. Script checks: every acceptance criterion appears in at least one test; every active edge case is named in a module document; all 68 Must requirements have a task and a test; all 20 non-functional requirements have a task and a test criterion in PLAT.
- **Quality of the plan:** the test levels, entry and exit criteria for G5 to G8, test data rules (synthetic only), environments and ten cross-module scenarios are in [testing-strategy.md](testing-strategy.md).
- **Gaps found and closed:** clock testability (RV-G4-09), visit consistency constraint (RV-G4-10), CSP regressions (RV-G4-05), cookie on notification click (RV-G4-04), restore with erasure (RV-G4-15).
- **Known limits:** real push delivery and real browser behaviour are manual (5 manual cases); real-device iOS depends on D-8; performance numbers depend on D-2.

## 10. Code quality and maintainability review (design level)

No code exists, so this checks that quality is designed in:
- **Structure:** modules with public `index.ts`, `internal/` folders, build waves and five ports, enforced by dependency-cruiser in CI (T-PLAT-02, T-PLAT-09).
- **Single sources:** one shared contracts package; one clock; one idempotency mechanism; pure time functions shared by server, worker and history; one place for every kind of fact (documentation standards).
- **Conventions:** strict TypeScript, naming and formatting rules, Conventional Commits, a self-review checklist per module ([implementation-plan.md](implementation-plan.md) §5).
- **Size and simplicity:** one application image with two commands, one database, no queue, cache or extra service; 14 direct runtime dependencies.
- **Documentation:** every module has plan, spec, design, tasks and tests; `check_docs.py` keeps them in step.
- **Risk:** one reviewer for all code (RV-SPEC-13). Real code review is G5.

## 11. DevOps and deployment readiness (design level) — hand-off checklist

Nothing here blocks G4, but all of it must be answered in Phase 10. This list becomes the DevOps hand-off document.

| # | Item | Why | Related |
|---|---|---|---|
| 1 | Hosting platform, regions, environments (dev, QA, staging/UAT, production) | OQ-30; nothing deploys without it | RV-G4-18 |
| 2 | Domain, DNS, trusted HTTPS certificate, TLS 1.2+, HSTS | Camera and Web Push need HTTPS | NFR-SEC-01 |
| 3 | Edge access logs must not record query strings; edge applies network rate limits | Search terms contain emails and phones | RV-G4-06 |
| 4 | PostgreSQL 17 with `pg_trgm`, storage encryption, TLS, roles `ta_migrator`, `ta_app`, `ta_retention`, connection limits | Database design §7, RV-G4-14 | ADR-0004 |
| 5 | Secret store for database URLs, VAPID keys, photo encryption key; rotation procedure | NFR-SEC-03 | security-design §6 |
| 6 | Container image: pinned minimal base, non-root, read-only file system, image scan | Supply chain | security-design §8 |
| 7 | CI/CD host and pipeline (OQ-40): build, tests, scans, strict document check, migration step, rollback | Gates G5 to G8 | T-PLAT-10 |
| 8 | Worker process (always running, at least one), health and readiness endpoints, restart policy | Alerts must not depend on a browser | ADR-0007 |
| 9 | Monitoring and alerts: worker heartbeat, failed deliveries, oldest pending delivery, last retention run older than 36 hours, any lockout, repeated sign-in failures, error rate | NFR-OBS-01 | T-PLAT-08 |
| 10 | Backups, retention and restore drill; re-applying erasures after a restore | NFR-REC-01, EC-PRV-03 | OQ-34, RV-G4-15 |
| 11 | Server clock synchronised by NTP; drift check | BR-T-02 | architecture §6 |
| 12 | Operator access: who may open a shell on the server, session logging, who holds the retention credential | Account, reset and erasure commands | RV-G4-02 |
| 13 | Log retention and access for application logs (no personal data in them) | Audit of operations | security-design §7 |
| 14 | Staging for real push tests (Chrome, Edge, Firefox, Safari; iOS if D-8 says yes) | G7 | RV-SPEC-14 |

## 12. Gate G4 readiness

| Gate condition ([gates.md](process/gates.md)) | Status |
|---|---|
| Design review: database, API, architecture | Met (§3) |
| Security and privacy review | Met except the legal basis for photos (RV-G4-03, your decision D-1) |
| UI, UX and accessibility review (design level) | Met (§7) |
| Performance, dependency, test-coverage, code-quality and DevOps reviews | Met at design level (§6, §8 to §11) |
| No unresolved Critical findings | **None** |
| High findings | One (RV-G4-03), resolved by your decision D-1 (DEC-40) with a go-live condition |
| Your decisions D-1 to D-8 | **All made** (DEC-40 to DEC-46) |
| Your approval of G4 | **Given 2026-12-16** |

G4 is approved. Implementation starts only when you say so in chat (G4 is a precondition, not the trigger).
