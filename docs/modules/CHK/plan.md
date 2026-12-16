# CHK — Candidate Check-in: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Make arrival at the desk quick and safe: find the candidate and the right interview, confirm, record the check-in. Support an optional photo as a visual aid for the TA, never as a requirement and never as automatic identification.

## 2. Scope
**In scope:** FR-CHK-01 to FR-CHK-07, FR-CHK-10, FR-CHK-11, FR-PRIV-01, FR-PRIV-02; the check-in search and expected-list endpoints; the check-in operation (warnings and orchestration); photo upload, storage, view and expiry; the check-in screen and camera component; the camera failure states.

**Out of scope:** the visit record itself (VIS); automatic face matching or any biometric processing (DEC-05; AC-FR-CHK-04-3 checks that none exists); walk-ins (DEC-02); reinstating a cancelled interview (see MS-CHK-07).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| CAND | Search by name, email, phone | `CAND.search` |
| INT | Interviews of the day, lock | `INT.listForDay`, `getForUpdate` |
| VIS | Record the visit, visit states | `VIS.recordCheckIn`, `statesFor`, `getVisitForInterview` |
| SET | Early threshold, photo retention, size limit | `SET.get` |
| AUTH, AUD | Actor, audit | as usual |
| Port (VIS) | Delete a voided visit's photo | implements `VisitLifecycleHandler.onVoided` |
| Called by | PRIV | `purgeExpiredPhotos`, `deletePhotosForCandidate` |

Open questions: none for the design. The photo notice wording and the legal basis are the OQ-25 review before G4.

## 4. Approach
1. Manual check-in end to end first (search, expected list, check-in operation, screen), because it is the Must path.
2. Photo storage and the upload endpoint (encryption, validation, expiry), then audited viewing.
3. Camera component with all failure states, last, so it cannot affect the manual path.
4. Expiry job hook and the erasure hook.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Photo handling is the highest privacy risk | Encrypted at rest, 7-day expiry, notice and tick, audited views, no biometric code, review at G4 |
| Upload failure blocks the desk | Photo uploads after the check-in is saved; failure never undoes it (EC-CAM-07) |
| A malicious file posing as a photo | Type, size and structure checks; served as an attachment-safe image with `nosniff`; never decoded server-side |
| Wrong person selected while looking at a photo | The photo is not proof (BR-C-06); the confirm dialog names candidate and interview |
| Camera code leaks the stream | Tracks stopped on capture, cancel, route change and tab hide; tested |

## 6. Size and order
Wave 2, size L. After VIS (needs `recordCheckIn`); DASH reuses the check-in dialog.
