# M3 review: Visits, Check-in and Extensions (VIS, CHK, EXT)

| | |
|---|---|
| Phase | 8 (implementation), self-review for gate G5 |
| Status | In review. Approval is yours; I am the only author and reviewer (DEC-37), so this is a first pass and not an independent review |
| Date | 2026-12-16 |
| Scope | T-VIS-01 to 11, T-EXT-01 to 06, T-CHK-01 to 10 (parts of T-CHK-06 and T-CHK-10 and T-EXT-07 are open, see section 4) |
| Related | [tasks.md](tasks.md) · [tests.md](tests.md) · [../CHK/tasks.md](../CHK/tasks.md) · [../EXT/tasks.md](../EXT/tasks.md) · [../../process/change-control.md](../../process/change-control.md) (CR-005) |

## 1. Result

M3 is built and tested: check-in with search or from the day's Expected list, an optional photo that never blocks a check-in, check-out, corrections, visit history with a CSV export, and two 15-minute extensions per interview enforced by the server. The screens for all of it are built, and the delay dialog deferred from M2 (RV-M2-02) is done. `npm run ci` passes all 10 steps on the final run. The whole suite is 708 tests in 64 files (M2 ended at 562 in 50; the test pool is now threads, RV-M3-07), 0 runtime vulnerabilities, 394 packages within licence policy, no secret findings, and the strict documentation check shows 0 errors.

There are no Critical or High findings. Four Medium findings need your attention (RV-M3-01, 03, 04, 07). I fixed five problems that the browser check or the full pipeline found (RV-M3-09).

## 2. What each task delivered

| Task | Delivered | Evidence |
|---|---|---|
| T-VIS-01 | Migration 0007: `visit`, `visit_correction`, constraints and indexes | `vis.test.ts` |
| T-VIS-02 | `recordCheckIn`: row lock, idempotent return, late minutes, constraint translation | `vis.test.ts` (24) |
| T-VIS-03 | `getOpenVisit`, `hasOpenVisit`, `listOpen`, the `VisitStateReader` for INT | `vis.test.ts` |
| T-VIS-04 | `checkOut` and its route; a time in the body is refused | `vis.test.ts`, `visits.test.ts` (8) |
| T-VIS-05 | `VisitLifecycleHandler` and `ExtensionCountProvider` ports registered in the composition root | `composition.test.ts` |
| T-VIS-06 | Corrections: check-in time, check-out time, reopen, void | `vis.test.ts` |
| T-VIS-07 | History, global and per candidate | `vis.test.ts`, `visits.test.ts` |
| T-VIS-08 | CSV export: formula neutralising, quoting, streaming, audit, 366-day limit | `csv.test.ts`, `visits.test.ts` |
| T-VIS-09 | No update or delete route for visits (route inventory) | `visits.test.ts` |
| T-VIS-10 | CAND ports (`hasOpenVisit`, `repoint`) and `purge(retentionDb, interviewIds)` | `vis.test.ts` |
| T-VIS-11 | Check-out dialog, correction dialog, history screen with filters, paging and export link, link from the candidate page | `VisitPanel.test.tsx`, `VisitHistoryPage.test.tsx`, `CandidatePages.test.tsx` |
| T-EXT-01 | Migration 0008: `extension` with unique and check constraints | `integration/ext.test.ts` (13) |
| T-EXT-02 | `grantExtension`: lock, state checks, limit of two, new end = later of (end, now) plus 15 minutes, audit | `ext.test.ts` |
| T-EXT-03 | Overlap check for the newly occupied time, confirmation flow | `ext.test.ts` |
| T-EXT-04 | Route with a required `Idempotency-Key` | `extensions.test.ts` (6) |
| T-EXT-05 | `usedFor`, `countProvider`, `purge` | `ext.test.ts` |
| T-EXT-06 | Extend dialog, count, disabled state with its reason, overlap confirmation | `VisitPanel.test.tsx` (11) |
| T-CHK-01 | `search` and `expected`, with why an interview cannot be chosen | `chk.test.ts` (13), `check-in.test.ts` |
| T-CHK-02 | `checkIn` with the early-arrival warning, open-visit check, idempotent return | `chk.test.ts`, `check-in.test.ts` |
| T-CHK-03 | Migration 0009: `photo`; AES-256-GCM with the visit id as associated data and a key ring | `photo.test.ts` (12) |
| T-CHK-04 | `putPhoto`: structural JPEG check without decoding, 1 MB limit, notice required, rate limit | `photo.test.ts`, `photos.test.ts` (4) |
| T-CHK-05 | `getPhoto` (audited, no-store, sandboxed headers), `deletePhoto`, void handler | `photo.test.ts`, `photos.test.ts` |
| T-CHK-06 | `purgeExpired` (keeps photos of open visits) and `deleteForCandidate`. The operator command and the PRIV wiring are open | `photo.test.ts` |
| T-CHK-07 | Check-in screen: search, Expected list, one dialog with the early warning, shared with the interview page | `CheckInPage.test.tsx` (10) |
| T-CHK-08 | `PhotoCapture`: notice and tick first, camera on request, every failure state, discard, upload retry and skip | `PhotoCapture.test.tsx` (12), `CheckInPage.test.tsx` |
| T-CHK-09 | Guard: no face or image-analysis package, no pixel-reading call, CSP allows no outside connection | `no-biometrics.test.ts` (3) |
| T-CHK-10 | Notice and tick gate the camera. The photo viewer on the visit page is open | `PhotoCapture.test.tsx` |

Mutation checks, all caught and the files restored byte for byte: EXT (end ignores now, limit raised by one, overlap ignores confirmation), photos (no associated data, notice not checked, purge ignores open visits).

## 3. Checked in a real browser

I built the API and the web app and ran them against the dev database, then signed in as a throwaway account. The CSP produced no console violations.

| Check | Result |
|---|---|
| Expected list on the check-in screen, in office time | Worked |
| Photo step: notice, tick, Start camera | The pane blocks the camera, and the page showed "The camera is blocked for this site. You can check in without a photo." with Retry and Continue |
| Check in without a photo | Worked; the interview page then showed IN since |
| Extend twice | End moved 01:31 → 02:31 → 02:46; after the second, the button was disabled with the reason |
| Check out | Worked; the panel showed OUT with the times |
| Visit history | Row with scheduled and actual times and 2 extensions |
| Phone width | The history cards had no column names (fixed, RV-M3-09) |

Not exercised in a real browser: real camera capture, the preview, the photo upload from a browser, the early-arrival prompt, the overlap prompts on extend and delay, the correction dialog and the CSV download. They are covered in jsdom and at the API (RV-M3-01).

Cleanup: the throwaway account is deactivated, its password files are deleted, and the server I started is stopped. A synthetic interview and its visit remain in the dev database.

## 4. Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| RV-M3-01 | Medium | Real camera capture and the browser-to-server photo upload were never run, because the browser pane blocks the camera. They are tested with a fake `MediaStream` in jsdom and the upload at the API. The early-arrival, overlap, correction and CSV paths were also not clicked through in a browser | Open. Manual UAT on a laptop with a webcam (TC-CHK-14), and a click-through of the other paths, before G6 |
| RV-M3-02 | Low | The VIS service and its tests were written together, so I never saw them fail first. EXT, CHK, photo and all web tests were seen red first | Mitigated by mutation checks on VIS earlier and on EXT and photos now |
| RV-M3-03 | Medium | TC-EXT-12 (an extension stops or reschedules a pending overrun alert) cannot run until NOT exists | Open. Task T-EXT-07, M4 |
| RV-M3-04 | Medium | The operator command `photo delete` is not built, and nothing calls `purgeExpired` or the VIS and EXT `purge` methods yet. An expired photo is already refused on read (404), but its row stays until PRIV runs retention | Open. Built with PRIV in M5. Dev data only |
| RV-M3-05 | Low | No screen shows a stored photo. The API route exists and audits each view | Open. T-CHK-10 |
| RV-M3-06 | Low | Cancel and Reschedule are still offered once a visit exists. The server refuses with a clear message, so nothing breaks | Open. Hide them when a visit exists, with the dashboard work |
| RV-M3-07 | Medium | The intermittent test-worker crash on this machine (RV-M1-03) kept happening: three full runs in this stretch lost a file (63 of 64), once inside `npm run ci`. The worker dies as it starts with exit code 0xC0000409 (a native fail-fast), in a different file each time (`locks.test.ts` this time, `composition.test.ts` before). I switched `vitest.config.ts` from the forks pool to threads. Seven full runs since were clean, including the final `npm run ci` (708 tests). That is encouraging, not proof, and the cause is not understood | Mitigated, not understood. Watch for it; run the suite on Linux or the CI host when one exists |
| RV-M3-08 | Low | The container image was not rebuilt or rescanned for M3. Rebuilding downloads packages and the scanner's database | Open. Needs your go-ahead; also on the Phase 10 pipeline |
| RV-M3-09 | Low | Five problems found and fixed: the check-in result was drawn in the red error style; table cells had no column names on a phone (history and the audit table from M1); "1 minutes"; an unused helper failed lint; two focus assertions in `App.test.tsx` read focus the instant the dialog appeared and failed about one run in four, and now wait for focus | Fixed, each with a test where one applies |
| RV-M3-10 | Low | "Take a photo" is offered even when the server has no `PHOTO_KEYS`. The check-in still works and the page says "Checked in. The photo could not be saved." | Open. Expose whether photos are on in the public settings (small change) |

Please read `visit-service.ts`, `photo-service.ts`, `photo-crypto.ts` and `extension-service.ts` yourself. I wrote both the code and the tests for them.

## 5. Decisions needed

1. **Approve M3 as gate G5**, so I can commit it as docs, server and web commits and tag `gate-G5-M3`.
2. **RV-M3-10:** should the page hide the photo button when photos are off? I suggest yes; it adds one field to `GET /settings/public`.
3. **RV-M3-08:** may I rebuild the image and rescan it? It downloads npm packages and the scanner database.
