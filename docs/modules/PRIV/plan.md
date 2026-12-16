# PRIV — Privacy & Retention: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Keep personal data only as long as the policy allows (daily purge), and make erasure and access requests possible through a documented operator process. PRIV orchestrates; each module deletes its own data.

## 2. Scope
**In scope:** FR-PRIV-03, FR-PRIV-04; the daily retention job; the `retention_run` table; operator commands `candidate erase` and `candidate export`; the erasure and access runbook.

**Out of scope:** the photo notice and photo security (CHK owns FR-PRIV-01 and 02); the legal review (OQ-25); backup retention (Phase 10, EC-PRV-03).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| CHK | Expired photos; erase a candidate's photos | `purgeExpiredPhotos`, `deletePhotosForCandidate` |
| INT, EXT, NOT, VIS | Purge by interview ids | `INT.listPurgeable`, then `EXT.purge`, `NOT.purge`, `VIS.purge`, `INT.purge`; `INT.scrubNotes` |
| CAND | Remove or anonymise candidates | `purgeUnreferenced`, `anonymise` |
| AUD | Purge and scrub audit rows | `purgeOlderThan`, `scrubPersonalValues` |
| AUTH | Expired sessions | `purgeExpiredSessions` |
| SET | Retention periods, run hour | `SET.get` |
| Called by | the worker (daily), the operator CLI | |

Open questions: OQ-25 (legal basis) before G4; OQ-27 and OQ-28 (who may request erasure and photo access) before G4, proposals recorded in the design.

## 4. Approach
1. Retention run skeleton with advisory lock, batching and the `retention_run` record, then one step at a time in dependency order.
2. Erasure command with its transaction.
3. Access export command.
4. Runbook text for the operator.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Deleting the wrong data | Cutoffs from settings, batches by explicit id lists, open visits never purged, dry-run option (`--dry-run`) prints counts only; restricted database role |
| Foreign-key order mistakes | One documented order; test purges a fully populated database and checks no orphans |
| Run overlaps itself | Advisory lock; second run exits |
| Job silently stops | `retention_run` is checked by `/readyz`-adjacent monitoring (last success younger than 36 h) and alerts (Phase 10) |
| Erasure incomplete | Checklist in the design; test asserts no personal value remains in candidate, interviews, audit, photos |

## 6. Size and order
Wave 4, size M. Last: it touches every data owner.
