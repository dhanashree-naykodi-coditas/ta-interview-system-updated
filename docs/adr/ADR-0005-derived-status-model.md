# ADR-0005: Derive IN and OUT from the visit record

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DD-01, SC-1, BR-C-02, BR-C-07, [architecture.md](../architecture.md) §5 |

## Context

The dashboard shows Expected, IN and OUT, plus Cancelled and Rescheduled. The interview (INT) and the visit (VIS) belong to different modules. If both held a status, they could disagree after a failed update or a lost event.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Store lifecycle (`scheduled`, `cancelled`, `rescheduled`) on the interview; derive Expected / IN / OUT from the visit row** | One source of truth for in/out; no dual write; invariants map to unique indexes on `visit`; works with voiding for corrections | A join in every listing (trivial at this volume) |
| Store the full status on the interview and update it from visit events | Simple reads | Two places to keep in step; needs reliable events; corrections must patch both |
| Store status only on the visit and create a visit at scheduling | One table | A visit would exist before anyone arrives; breaks "one check-in per interview" semantics and history meaning |

## Decision

The interview's stored `status` has three values: `scheduled`, `cancelled`, `rescheduled`. For a `scheduled` interview, the displayed status is **Expected** when there is no non-voided visit, **IN** when one exists without a check-out, **OUT** when it has a check-out. Flags (late, no check-in, overrun, still IN from an earlier day) are computed, never stored. Corrections void or amend the visit; the derived status follows automatically.

## Consequences

- Nothing needs to "update the status" on check-in or check-out, so there is nothing to forget.
- All listings join `interview` to `visit`; the partial indexes make this cheap.
- INT must expose "has a visit" to its own cancel and reschedule rules through VIS, and both lock the interview row first to avoid races (architecture §7).
- The dashboard and API compute the same derived status from one shared function so the rule exists once.

## Review trigger

A need to filter large histories by status where the join becomes costly.
