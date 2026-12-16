# CHK — Candidate Check-in: Specification

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [plan.md](plan.md) · [design.md](design.md) · [tests.md](tests.md) |

## 1. Requirements owned
| ID | Priority | Module-specific clarification |
|---|---|---|
| FR-CHK-01 | Must | MS-CHK-01: the dashboard row action and the check-in screen open the same confirmation dialog and call the same endpoint. |
| FR-CHK-02 | Must | MS-CHK-02: results show each matching candidate with that day's interviews (time, interviewer, derived state). Only `Expected` ones can be selected; others show why not ("Already IN since 10:05", "Cancelled"). The nearest upcoming one is highlighted, never preselected (BR-C-03). With no interview that day the screen lists interviews within the next 7 days or the previous 7 days, labelled with their date, for information only. |
| FR-CHK-03 | Must | MS-CHK-03: the camera is requested only after the TA presses "Take a photo". |
| FR-CHK-04 | Should | MS-CHK-04: the captured picture is held in the browser only; it is shown beside the day's Expected list (or the search results); the check-in is saved first and the photo is uploaded afterwards (ADR-0010). No server or browser code analyses the image beyond JPEG encoding. |
| FR-CHK-05 | Must | MS-CHK-05: every route to check-in works with no camera hardware, no permission and no photo; the photo controls are the only part of the screen that depends on the camera. |
| FR-CHK-06 | Must | MS-CHK-06: camera states and their messages are in ui-design §8; typed text and the selected candidate are preserved. |
| FR-CHK-07 | Must | MS-CHK-07: with no match the screen offers retake, manual search, or "schedule an interview first" (link to the interview form with the candidate prefilled when the candidate exists). **A cancelled interview cannot be reinstated in release 1**: the TA creates a new interview, because reinstating (EC-CHK-04) would need a new INT operation and the requirement text for FR-INT-04 has no such action. Confirm at G3. |
| FR-CHK-10 | Must | MS-CHK-08: `expires_at = created_at + retention_photo_days` (default 7); expiry deletes the row and audits `photo.expired` per photo. The TA can discard before confirming (the photo is then never sent). MS-CHK-09: a photo can be uploaded only for an open, non-voided visit created with `noticeShown = true`; one photo per visit (a new upload replaces the old). |
| FR-PRIV-01 | Must | MS-CHK-11: the notice screen comes first; the camera can start only after the TA ticks "notice shown"; the tick is sent as `noticeShown` and stored on the visit. If the candidate declines, check-in continues with no photo and nothing is recorded against the candidate (BR-P-01). |
| FR-PRIV-02 | Must | MS-CHK-12: photos are served only through the authenticated endpoint, never from a guessable or shareable URL, are encrypted at rest, and appear only inside the check-in step and the visit detail page, never on the day dashboard (EC-PRV-05). With one role, "authorised" means any signed-in TA user; every view is audited. |
| FR-CHK-11 | Should | MS-CHK-10: the early threshold is `early_check_in_minutes` (60). The warning code is `early_check_in`; the TA confirms in the dialog; `early_confirmed` is stored on the visit. Lateness is computed by VIS (FR-INT-07). |

## 2. Requirements supported
FR-CHK-08, FR-CHK-09 (VIS), FR-PRIV-03 and 04 (PRIV runs expiry and erasure through CHK's operations), FR-DASH-09 (the check-in action on the dashboard).

## 3. Business rules applied
BR-C-01 to BR-C-09, BR-P-01, BR-P-02, BR-P-03, BR-A-01.

## 4. Acceptance criteria
AC-FR-CHK-01-1, -02-1, -03-1, -04-1, -04-2, -04-3, -05-1, -06-1, -07-1, -10-1, -11-1, AC-FR-PRIV-01-1, AC-FR-PRIV-02-1, AC-FR-PRIV-02-2.

## 5. Workflows
1. **Manual:** open Check-in → type text → pick the interview → dialog (names, time, early warning if any) → Confirm → visit created.
2. **From the dashboard:** row action **Check in** → same dialog.
3. **With a photo:** dialog → "Take a photo" → notice and tick → camera → capture → shown beside the list → pick the candidate → Confirm → check-in saved → photo uploads with Retry or Skip.
4. **Failure:** camera error or upload error → message → continue without the photo.
5. **Expiry:** daily job → delete expired photos → audit each.

## 6. Edge cases covered
EC-CHK-01 to EC-CHK-11, EC-ID-01, EC-ID-02, EC-NET-04 (superseded: the photo is uploaded only after the check-in exists, so a photo without a check-in cannot occur, ADR-0010), EC-CAM-01 to EC-CAM-07, EC-CAM-09, EC-CAM-10, EC-CAM-11, EC-SEC-04, EC-SEC-07, EC-NET-07, EC-PRV-05.

## 7. Out of scope
Face detection or matching (withdrawn), walk-ins, kiosk mode for candidates.

## 8. Open questions
None. MS-CHK-07 is listed for confirmation at G3.
