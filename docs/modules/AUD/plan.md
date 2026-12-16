# AUD — Audit & Activity Logs: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Give every module one way to record who did what and when (an append-only audit trail written in the same transaction as the change), give TA users a read-only view of it, and keep application logs free of personal data.

## 2. Scope
**In scope:** FR-AUD-01, FR-AUD-02, FR-AUD-03, FR-AUD-04; the log redaction list; the audit read endpoint and screen.

**Out of scope:** retention purge of audit rows (PRIV runs it, AUD provides the deletion operation); tamper-evident hash chaining (only if OQ-34 asks); log shipping and dashboards (DevOps, Phase 10).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| none (wave 0) | | |
| Called by | every module | `AUD.record(tx, event)` (SC-4) |

Open questions: OQ-34 (tamper evidence), decided "not in release 1" in the baseline design; revisit only if you ask.

## 4. Approach
1. Platform logger first (pino, redaction, request id), because every later module logs.
2. Audit table with database grants that make it append-only for the application role.
3. A single `record` function that every module calls inside its transaction; the action catalogue is a typed list so a new action cannot be added without being named.
4. Read endpoint with filters and cursor paging, then the audit screen.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| A module forgets to audit | A review rule and a test per write operation (each module's `tests.md` has an "audited" case); the catalogue type makes omissions visible in code review |
| Personal data leaks into `before`/`after` | Only changed fields are stored; contact fields appear only when they are what changed; erasure scrub exists (database design §7) |
| Audit failure blocks business actions | Intended (module breakdown): the action fails rather than going unrecorded |

## 6. Size and order
Wave 0, size S. First module built after the platform skeleton; SET and AUTH depend on it.
