# CHK — Candidate Check-in: Tasks

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16; task statuses updated for M3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [design.md](design.md) · [tests.md](tests.md) |

| ID | Task | Implements: | Depends: | Test cases: | Status |
|---|---|---|---|---|---|
| T-CHK-01 | `search` and `expected` operations and endpoints | FR-CHK-02, BR-C-03, EC-CHK-01 | T-CAND-04, T-INT-09, T-VIS-03 | TC-CHK-02, TC-CHK-03 | Done |
| T-CHK-02 | `checkIn` orchestration with the early warning, idempotent return and endpoint | FR-CHK-01, FR-CHK-11, BR-C-01, BR-C-04 | T-VIS-02, T-INT-09 | TC-CHK-01, TC-CHK-04, TC-CHK-05 | Done |
| T-CHK-03 | Migration for `photo`; encryption helper with key ring and rotation test | FR-CHK-10, NFR-SEC-03 | T-SET-02 | TC-CHK-08 | Done |
| T-CHK-04 | `putPhoto` with validation, expiry, rate limit; no-decode rule | FR-CHK-04, FR-CHK-10, EC-SEC-07 | T-CHK-02, T-CHK-03 | TC-CHK-07, TC-CHK-09 | Done |
| T-CHK-05 | `getPhoto` with audit and security headers; `deletePhoto`; `onVoided` handler | FR-PRIV-02, EC-SEC-04 | T-CHK-04, T-VIS-05 | TC-CHK-10, TC-CHK-11 | Done |
| T-CHK-06 | `purgeExpiredPhotos` and `deletePhotosForCandidate`; operator command `photo delete` | FR-CHK-10, FR-PRIV-03, FR-PRIV-04 | T-CHK-04, T-AUTH-09 | TC-CHK-12 | Partial (purge methods done; operator command and PRIV wiring open, RV-M3-04) |
| T-CHK-07 | UI: check-in screen (search, results, dialog with early warning), dashboard row action wired to the same dialog | FR-CHK-01, FR-CHK-02, FR-CHK-11 | T-CHK-01, T-CHK-02 | TC-CHK-13 | Done (dashboard row action arrives with DASH) |
| T-CHK-08 | UI: `PhotoCapture` component, notice and tick, camera states, discard, upload retry and skip | FR-CHK-03, FR-CHK-04, FR-CHK-05, FR-CHK-06, FR-CHK-07, FR-CHK-10 | T-CHK-04, T-CHK-07 | TC-CHK-14, TC-CHK-15, TC-CHK-16 | Done |
| T-CHK-10 | UI: notice screen and tick gating the camera; photos shown only in the check-in step and on the visit detail page | FR-PRIV-01, FR-PRIV-02, EC-PRV-05 | T-CHK-08 | TC-CHK-18, TC-CHK-19 | Partial (gating done; photo viewer on the visit page open, RV-M3-05) |
| T-CHK-09 | Check that no biometric code or external call exists (dependency list, CSP, code search wired into CI) | FR-CHK-04, AC-FR-CHK-04-3 | T-CHK-08 | TC-CHK-06 | Done |
