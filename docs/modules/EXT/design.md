# EXT — Time Extension: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../architecture.md](../../architecture.md) §7 · [../../database-design.md](../../database-design.md) §4 · ADR-0003 · ADR-0012 |

> Single home for EXT's table, operation and endpoint.

## 1. Overview and boundaries
EXT owns `extension`. It changes the interview's effective end only through `INT.setEffectiveEnd` and never touches `visit`, `alert` or the clock directly.

## 2. Data
**`extension`**: `id uuid`, `interview_id`, `seq smallint`, `extended_by`, `extended_at timestamptz default now()`, `old_end timestamptz`, `new_end timestamptz`, `reason text null` (≤ 200).

Constraints: `UNIQUE (interview_id, seq)`, `CHECK (seq IN (1, 2))`, `CHECK (new_end > old_end)`, foreign key to `interview`. Index `(interview_id)`.

## 3. Operation `grantExtension`
Called inside one transaction by the route, after the platform idempotency step has reserved the key:

1. `interview = INT.getForUpdate(tx, id)` (the lock; 404 if absent).
2. `interview.status` must be `scheduled`, else `invalid_state` (EC-EXT-08).
3. `VIS.getOpenVisit(id)` must exist, else `invalid_state` (Expected or OUT, EC-EXT-03).
4. `used = count(extension where interview_id)`; if `used >= 2` → `extension_limit_reached` (EC-EXT-04).
5. `now = db now()`; `newEnd = max(interview.effective_end, now) + 15 min`.
6. `warnings = INT.findOverlaps(tx, { candidateId, interviewerId, from: max(effective_end, now), to: newEnd, excludeId: id })`; if any and `interview_overlap` ∉ `confirm` → 409 `confirmation_required` (nothing written, so nothing counted, EC-EXT-09).
7. Insert `extension(seq = used + 1, old_end, new_end, extended_by, reason)`.
8. `INT.setEffectiveEnd(tx, id, newEnd)`.
9. `AUD.record(tx, extension.granted, before {effectiveEnd, used}, after {effectiveEnd: newEnd, used: used + 1}, reason)`.
10. Commit. After commit raise `extension.granted` (wake-up).

Result: `{ interviewId, effectiveEnd, extensionsUsed, extensionsRemaining, overrun: false }`.

**Why this is safe:** two requests for the same interview serialise on the row lock; the second counts after the first has inserted. If some other code path ever inserted without the lock, the unique `(interview_id, seq)` constraint and the `CHECK` stop a third row. A failed attempt rolls back everything including the idempotency reservation, so a client can retry with the same key after fixing the problem; a successful attempt stores the response under the key.

## 4. Other operations
| Operation | Purpose |
|---|---|
| `countFor(interviewIds)` | `ExtensionCountProvider` for VIS history |
| `usedFor(interviewIds)` | Counts and last extension time for DASH rows |
| `purge(tx, interviewIds)` | Retention (PRIV, first): deletes the extensions of those interviews |

## 5. API
| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `POST /interviews/{id}/extensions` | Header `Idempotency-Key` (required); body `reason?` (≤ 200), `confirm?: ["interview_overlap"]` | 201 with the result above (a replay returns the original body and status) | 409 `confirmation_required` (overlap), 409 `extension_limit_reached`, 409 `invalid_state`, 422 `idempotency_key_required`, 422 `validation_failed`, 404 |

Dashboard rows carry `extensionsUsed`, `extensionsRemaining` and `actions.extend` (false at the limit or when not IN) so the UI never computes the rule.

## 6. UI
Extend dialog: shows "New end 11:15 (extension 1 of 2)", an optional reason, any overlap warning with "Extend anyway", and the buttons Extend and Cancel. At the limit the row shows a disabled "Extend" with the text "Both extensions used. Check out, or reschedule the next round." Success text is announced with `aria-live`.

## 7. Errors, security, performance
Error messages are plain ("This interview has already been extended twice."). Only signed-in users; the actor is the session user. One transaction with five small statements (target p95 ≤ 200 ms). No personal data stored beyond the optional reason, which is not logged and is scrubbed with the audit record on erasure.

## 8. Alternatives considered
A counter column on the interview (two sources of truth); `SERIALIZABLE` isolation instead of the row lock (retries and more complexity for no gain); cancelling the old alert from EXT (would make EXT depend on NOT, a later wave, and correctness already comes from the pre-send re-check).
