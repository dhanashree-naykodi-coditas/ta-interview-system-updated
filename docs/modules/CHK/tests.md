# CHK — Candidate Check-in: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-CHK-01 | Same flow from dashboard and search | AC-FR-CHK-01-1 | UI + API | Start check-in from a dashboard row and from the search screen | The same dialog and the same endpoint; same result |
| TC-CHK-02 | Selecting among several interviews | AC-FR-CHK-02-1, EC-CHK-02, EC-ID-02 | integration + UI | Candidate with two interviews today; select the second; confirm | Only that interview is IN; nearest upcoming is highlighted but not preselected |
| TC-CHK-03 | Search quality and empty states | EC-CHK-01, EC-CHK-09 to 11, EC-ID-01, AC-FR-CHK-07-1 | integration | No interview today; common name; messy text; no match | Information list of other dates; disambiguating details; normalised matching; "schedule an interview first" with no check-in created |
| TC-CHK-04 | Early and late arrival | AC-FR-CHK-11-1, EC-CHK-05, EC-CHK-06 | integration (fake clock) | Check in 90 min early; 30 min early; 12 min late | 90: 409 `confirmation_required` then success with `early_confirmed`; 30: no prompt; late: flagged, effective end unchanged |
| TC-CHK-05 | Blocked states | EC-CHK-04, EC-CHK-07, EC-CON-03 | integration | Cancelled interview; candidate IN elsewhere; interview checked in by another TA a second ago | Clear reasons; no visit created; row refreshes |
| TC-CHK-06 | No biometric processing | AC-FR-CHK-04-3 | static + integration | Inspect dependencies and source for face or image-analysis libraries; check CSP and network log during a photo check-in | None present; only calls to our own origin |
| TC-CHK-07 | Upload rules | AC-FR-CHK-04-1, EC-SEC-07, EC-NET-04 | API | Valid JPEG; PNG; 2 MB; truncated JPEG; script with a `.jpg` name; no `noticeShown`; voided visit | Valid 204; PNG 415; 2 MB 413; truncated and script 422; others 409 (including an upload for a visit that does not exist, so no orphan photo can be created); nothing stored on failure |
| TC-CHK-08 | Encryption at rest and key rotation | AC-FR-PRIV-02-2, FR-CHK-10, NFR-SEC-03 | integration | Read the row; add a new active key; read an old photo | Ciphertext differs from the bytes; old photo still decrypts; AAD mismatch fails |
| TC-CHK-09 | Photo attaches and discards correctly | AC-FR-CHK-04-1, AC-FR-CHK-04-2 | e2e | Capture, select candidate, confirm; capture then leave the screen | First: visit has a photo; second: no status change and nothing sent to the server |
| TC-CHK-10 | Photo access | AC-FR-PRIV-02-1, EC-SEC-04 | API | View as a signed-in user; without a session; after expiry | Image with `no-store` and `nosniff` and an audit row each time; 401; 404 |
| TC-CHK-11 | Void removes the photo | EC-CHK-08 | integration | Void the visit (VIS) | Photo deleted in the same transaction |
| TC-CHK-12 | Expiry and erasure | AC-FR-CHK-10-1, EC-PRV-02 | integration (fake clock) | Advance 7 days with one photo on a closed visit and one on a visit still IN; run the purge; erase a candidate | Closed visit's photo deleted and `photo.expired` audited; the IN visit's photo untouched; erasure deletes the candidate's photos |
| TC-CHK-13 | Check-in dialog states | AC-FR-CHK-02-1 | UI | Open dialog; early warning; error; success | Names candidate, interviewer, time; warning needs an explicit button; keyboard and screen reader operable |
| TC-CHK-14 | Camera starts only on request | AC-FR-CHK-03-1 | UI | Open the check-in screen; observe media permission and device activity | No permission prompt and no camera until "Take a photo" |
| TC-CHK-15 | Every camera failure keeps manual check-in | AC-FR-CHK-05-1, AC-FR-CHK-06-1, EC-CAM-01 to 04, EC-CAM-06 | UI (mocked media) | Denied, none, busy, unsupported, HTTP origin, device lost mid-capture | Message per ui-design §8; typed text and selection kept; check-in completes with no photo |
| TC-CHK-16 | Photo upload failure and refusal | EC-CAM-07, EC-CAM-09, EC-CAM-05 | e2e | Fail the upload after check-in; candidate refuses a photo; poor image | Check-in stays; Retry and Skip shown; no flag for no-photo; retake offered |
| TC-CHK-18 | Notice before camera | AC-FR-PRIV-01-1, EC-CAM-09 | UI + API | Open the photo step; try to start the camera before ticking; tick; check in; candidate declines | Notice first; camera cannot start before the tick; `notice_shown` stored on the visit; declining leads to check-in with no photo and no mark |
| TC-CHK-19 | Photos not on the dashboard | EC-PRV-05 | UI | Open the day dashboard for a visit that has a photo | No photo or photo URL appears; it is reachable only from the check-in step and visit detail |
| TC-CHK-17 | Parallel check-in with different paths | AC-FR-CHK-09-2 (in VIS) | concurrency | Dashboard and search check-in the same interview at once | One visit; the other shows "already IN" |

## Coverage check
All 14 acceptance criteria (11 CHK and 3 PRIV-01/02) and the assigned edge cases are covered. Accessibility of the camera dialog is part of the Phase 9 accessibility pass.
