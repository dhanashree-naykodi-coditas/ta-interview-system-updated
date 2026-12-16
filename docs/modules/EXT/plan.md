# EXT — Time Extension: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Let a TA add 15 minutes to an interview that is under way, at most twice per interview, with the limit enforced atomically on the server so no race, retry or direct API call can exceed it.

## 2. Scope
**In scope:** FR-EXT-01 to FR-EXT-06; the `extension` table; the extension endpoint; the Extend dialog and the "n remaining" display.

**Out of scope:** the idempotency mechanism itself (platform, ADR-0012); alert rescheduling (NOT reacts to the stored effective end, ADR-0007); undoing an extension (BR-E-06, none in release 1).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| INT | Lock the interview, read and set the effective end, overlap check | `getForUpdate`, `setEffectiveEnd`, `findOverlaps` |
| VIS | Is the candidate IN | `getOpenVisit` |
| SET | Constants 15 and 2 | `SET` constants |
| AUTH, AUD | Actor, audit | as usual |
| Port (VIS) | Extension counts for history | implements `ExtensionCountProvider` |
| Called by | DASH (counts for rows), TIME (none) | `countFor`, `usedFor` |

Open questions: none.

## 4. Approach
Small module: table with constraints, the single transactional operation, the endpoint, then the dialog. Concurrency and idempotency tests carry most of the effort.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| A third extension slips through a race | Row lock on the interview first, then count, then insert; `UNIQUE (interview_id, seq)` with `CHECK (seq IN (1,2))` as a second guard (NFR-DATA-01) |
| A retry consumes a second extension | Required `Idempotency-Key`; the key and response are stored in the same transaction |
| A rejected attempt consumes an extension | Everything runs in one transaction; any failure rolls back (BR-E-09) |
| The old alert fires after an extension | NOT re-checks the effective end before sending (BR-N-02); the alert key includes the effective end |

## 6. Size and order
Wave 2, size S. After INT and VIS.
