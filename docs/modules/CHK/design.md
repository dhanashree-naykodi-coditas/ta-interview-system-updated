# CHK — Candidate Check-in: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design and security review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../security-design.md](../../security-design.md) · [../../ui-design.md](../../ui-design.md) §6, §8 · ADR-0010 |

> Single home for CHK's table, operations and endpoints.

## 1. Overview and boundaries
CHK owns `photo`. It orchestrates check-in but the visit row is VIS's. CHK never imports DASH or TIME.

## 2. Data
**`photo`**: `visit_id` (PK, foreign key to `visit`), `content_type` (`image/jpeg`), `ciphertext bytea`, `nonce bytea` (12 bytes), `key_id text`, `size_bytes int` (`CHECK ≤ 1048576`), `created_by`, `created_at`, `expires_at timestamptz`. Index on `expires_at`. Encryption: AES-256-GCM in the application with the active key from `PHOTO_KEYS`; the additional authenticated data is the visit id (a stolen row cannot be re-attached to another visit); decryption tries the row's `key_id`.

## 3. Operations
| Operation | Behaviour |
|---|---|
| `search(q, date)` | `CAND.search(q)` (max 20) → `INT.listForDay` for those candidate ids and the day, plus the ±7-day information list when the day is empty → `VIS.statesFor` → rows `{ candidate (masked), interviews[{ id, start, end, interviewer, state, selectable, reason? }] }`. |
| `expected(date)` | The day's `Expected` interviews for the photo screen (name, masked contact, time, interviewer); only needed while a photo is on screen. |
| `checkIn(tx, interviewId, input, actor)` | 1. `INT.getForUpdate`. 2. `VIS.getVisitForInterview`: if present, return it (`alreadyCheckedIn`). 3. Interview status must be `scheduled`. 4. If `now < start − early_check_in_minutes` and `early_check_in` ∉ `confirm` → 409 `confirmation_required` with `minutesEarly`. 5. `VIS.recordCheckIn(tx, interview, { noticeShown, earlyConfirmed })`. 6. Return the visit. The photo is never part of this call. |
| `putPhoto(tx, visitId, bytes, actor)` | Visit must exist, be open and not voided, with `notice_shown`. Validates (§5), encrypts, upserts, sets `expires_at`, audits `photo.uploaded`. |
| `getPhoto(visitId, actor)` | Decrypts and returns bytes; audits `photo.viewed` (actor, visit id) every time. 404 if absent or expired. |
| `deletePhoto(tx, visitId, reason)` | Operator command and void handler; audits `photo.deleted`. |
| `onVoided(tx, visit)` | Lifecycle handler: deletes the visit's photo. |
| `purgeExpiredPhotos(now)` | Retention (called by PRIV with the retention role): takes photos with `expires_at <= now`, keeps those whose visit is still open (`VIS.closedAmong`, EC-PRV-02, AC-FR-PRIV-03-1), deletes the rest, audits `photo.expired` for each, returns the count. |
| `deletePhotosForCandidate(tx, candidateId)` | Erasure support. |

## 4. API
| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `GET /check-in/search?q=&date=` | `q` ≥ 2 characters, `date` default today (office zone) | rows as above | 422 |
| `GET /check-in/expected?date=` | | list | |
| `POST /interviews/{id}/check-in` | `noticeShown: boolean`, `confirm?: ["early_check_in"]`; `Idempotency-Key` header | 201 (new) or 200 (existing) visit `{ id, checkedInAt, checkedInBy, lateMinutes, alreadyCheckedIn }` | 409 `confirmation_required`, `invalid_state` (cancelled, rescheduled), `candidate_has_open_visit` |
| `PUT /visits/{id}/photo` | `Content-Type: image/jpeg`, body ≤ 1 MB | 204 | 413 `payload_too_large`, 415 `unsupported_media_type`, 422 `invalid_image`, 409 `invalid_state`, 429 |
| `GET /visits/{id}/photo` | | image bytes with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, `Content-Security-Policy: sandbox` | 404 |

`noticeShown` is true only when the TA ticked the box (the UI does not send it otherwise). A request with `noticeShown: false` is valid for check-in but blocks any later photo upload.

## 5. Photo validation (server)
Content type header is `image/jpeg`; length ≤ 1 048 576 bytes (the body limit is set for this route only); the first bytes are `FF D8 FF` and the last two `FF D9`; a light structural scan reads the JPEG segment markers to the start-of-frame, rejecting dimensions above 4 096 px on either side or a structure that does not parse. The server **never decodes pixels or runs any image analysis**, which keeps a malformed-image attack surface and any biometric processing out of the system (AC-FR-CHK-04-3). The bytes are stored as received (after encryption); the capture step in the browser already re-encodes through a canvas, which drops metadata such as location.

## 6. Browser side (ui-design §6 F2 and §8)
- **Component `PhotoCapture`:** requests `getUserMedia({ video: { facingMode: 'user', width: 1280 } })` only after the button press; renders a live preview; on **Capture** draws to a canvas, scales to at most 640 px on the long side (architecture §12), encodes JPEG at quality 0.8, reduces quality stepwise until at most 900 KB; stops every track at once.
- Tracks are also stopped on cancel, route change, `visibilitychange` hidden and unmount.
- Camera errors map to the states in ui-design §8 by `error.name` (`NotAllowedError`, `NotFoundError`, `NotReadableError`, `OverconstrainedError`, missing `navigator.mediaDevices`, `!window.isSecureContext`).
- The picture lives only in memory (a `Blob`); leaving the screen without confirming discards it (AC-FR-CHK-04-2). It is never written to local storage or IndexedDB.
- After the check-in response the photo uploads with 10 s timeout, one automatic retry, then the TA sees Retry and Skip.
- No face-detection API, no third-party script, and the content-security policy sets `connect-src 'self'`.

## 7. Events
`visit.checked_in` is raised by VIS. CHK raises none.

## 8. Errors and edge handling
Stale list (state changed): 409 `invalid_state` with the current visit if any; the screen refreshes the row (EC-CON-03). Two TAs: the second sees "already IN, checked in by X at HH:MM" (EC-CHK-03). Upload for an expired or voided visit: 409. Over-size: 413 before the body is fully read.

## 9. Security and privacy
Photos are personal data collected under a notice and tick (BR-P-01; wording pending OQ-25); encrypted at rest; never in logs; every view is audited; served `no-store`; not guessable and only reachable with a session (EC-SEC-04); deleted after 7 days, on void, on erasure; retention values come from SET. Upload is rate-limited to 10 per minute per user.

## 10. Performance
Search: one candidate query plus one interview query for at most 20 candidates (target p95 ≤ 300 ms). Photo upload ≤ 1 MB over the office network (target p95 ≤ 2 s). Encryption cost is negligible at this size.

## 11. Alternatives considered
Uploading the photo with the check-in request (a photo failure could block check-in, which the brief forbids); object storage for photos (extra infrastructure; ADR-0010 keeps them in the database at about 140 MB peak); server-side image re-encoding (adds a native dependency and parsing risk).
