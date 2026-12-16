# PLAT — Platform and Cross-cutting: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

These tests cover the non-functional acceptance criteria. Marked ⚠ criteria have numbers that are still proposals (OQ-05, OQ-24, OQ-29, OQ-34) and are confirmed at G4; the test procedure does not change when the numbers do. The Phase 7 testing strategy will add the environment and data rules.

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-PLAT-01 | Toolchain smoke test | AC-NFR-MNT-01-1 | build | Fresh clone; install; build; run a script that hashes with argon2, runs a Kysely query, signs a push payload, renders a React page | All succeed on Node 24; versions recorded in the lockfile |
| TC-PLAT-02 | Module boundaries hold | AC-NFR-MNT-01-1 | static | Run dependency-cruiser; add a deliberate upward or cross-`internal` import | Clean run; the bad import fails CI |
| TC-PLAT-03 | Hostile input | AC-NFR-SEC-02-1, EC-SEC-05 | API | Script tags, oversized bodies, wrong types, unknown fields on every write endpoint | 4xx with the standard error body; nothing stored; output encoded when shown |
| TC-PLAT-04 | Transport and headers | AC-NFR-SEC-01-1 | integration + scan | Check HTTPS redirect, HSTS, CSP, cookie flags; run the dependency and web scans | All present; no critical or high finding open at release ; the end-to-end suite runs under the production CSP and fails on any CSP violation report (RV-G4-05) |
| TC-PLAT-05 | Idempotency mechanism | AC-NFR-DATA-01-1 | API | Same key and body twice; same key with a different body; expired key | Replay returns the first response; mismatch 422; after 24 h treated as new |
| TC-PLAT-06 | Server clock authority | AC-NFR-TIME-01-1 | e2e | Set the browser clock one hour off; check in, extend, check out; read overrun | Stored times and overrun decisions equal server time |
| TC-PLAT-07 | Database enforces the invariants | AC-NFR-DATA-01-1 | database | Insert a second open visit for one candidate, a third extension, a check-out before check-in; try an OUT to IN change outside a correction | Each rejected by constraint or transaction rule ; a visit whose `candidate_id` differs from its interview's is rejected at commit, while a merge that re-points both in one transaction succeeds |
| TC-PLAT-08 | Worker restart safety | AC-NFR-REL-02-1 | integration | Kill the worker mid-run; restart; run two workers | Every due notification sent exactly once as seen by the user (topic and tag), one alert per effective end |
| TC-PLAT-09 | Health and alerts | AC-NFR-OBS-01-1, EC-NET-05 | integration | Stop the worker; make the database fail | `/readyz` reports each failure; the alert rule fires in the monitoring set-up; with the database down, writes return a clear "service unavailable" message and leave no partial data |
| TC-PLAT-10 | Traceability gate | AC-NFR-MNT-02-1 | CI | Run `tools/check_docs.py --strict` | Every Must requirement links to at least one task and one test; otherwise CI fails |
| TC-PLAT-11 | Clean build | AC-NFR-MNT-01-1 | CI | Build from scratch; start the application, the worker and the database; run the suites | One application, one worker, one database; tests pass |
| TC-PLAT-12 | No secrets | AC-NFR-SEC-03-1 | CI | Secret scan over history and build output | No findings |
| TC-PLAT-13 | Browser matrix | AC-NFR-USE-03-1 | e2e | Run the key flows in the latest two versions of Chrome, Edge, Firefox and Safari | All pass; push checked separately (TC-NOT-06) |
| TC-PLAT-14 | Accessibility audit ⚠ | AC-NFR-USE-02-1 | automated + manual | axe on every screen; keyboard-only pass; NVDA and VoiceOver passes | No WCAG 2.1 AA failure on the key flows |
| TC-PLAT-15 | Dashboard load ⚠ | AC-NFR-PERF-01-1 | performance | 200 interviews, 20 virtual users loading and polling | p95 load ≤ 2 s |
| TC-PLAT-16 | Action latency ⚠ | AC-NFR-PERF-02-1 | performance | 20 concurrent users calling check-in, extend, check-out | p95 ≤ 1 s |
| TC-PLAT-17 | Notification burst ⚠ | AC-NFR-REL-01-1 | integration (staging) | 50 interviews expire in the same minute | All sent within 60 s of their end, none duplicated |
| TC-PLAT-18 | Two instances and slow upload | AC-NFR-SCAL-01-1, AC-NFR-PERF-03-1 | integration | Run two application instances and two workers under load; throttle a photo upload past 10 s | No duplicate alerts or extensions; check-in completes and the TA can skip the photo |
| TC-PLAT-19 | Privacy by design | AC-NFR-PRIV-01-1 | review + automated | Compare the schema to the allowed personal fields; check every personal-data table has a retention rule; scan logs from the test run | Only FR-CAND-01 fields plus the optional photo, notes and audit values; all covered by retention; no personal data in logs |
| TC-PLAT-20 | Restore drill ⚠ | AC-NFR-REC-01-1 | drill (Phase 10 and 11) | Restore the latest backup into a clean environment; time it; compare data | Within RTO and RPO (OQ-34) ; after the restore, erasures performed since the backup are re-applied (EC-PRV-03) and the result is checked |
| TC-PLAT-21 | Availability measurement ⚠ | AC-NFR-AVAIL-01-1 | operations (Phase 13) | Measure a month of office hours from health checks | At least 99.5 % |
| TC-PLAT-22 | Usability test ⚠ | AC-NFR-USE-01-1 | UAT | TA staff check in a known candidate from a visible row | At most 3 interactions |

## Coverage check
All 20 non-functional requirements have a task and a test criterion. NFR-PERF-03 and NFR-SCAL-01 share TC-PLAT-18. TC-PLAT-20 and TC-PLAT-21 cannot run until there is an environment (Phases 10 to 13).
