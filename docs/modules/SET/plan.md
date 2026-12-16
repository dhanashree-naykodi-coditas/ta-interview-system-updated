# SET — Settings & Configuration: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
One validated place for every value other modules read: fixed constants, adjustable settings and environment configuration. No module reads `process.env` or invents its own constant.

## 2. Scope
**In scope:** FR-SET-01, FR-SET-02, FR-SET-03 (FR-SET-04 withdrawn); environment configuration schema; the `setting` table; the public settings endpoint; the operator command to change a setting.

**Out of scope:** a settings screen (none in release 1, so settings change by operator command only); secrets management (the platform, Phase 10).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| AUD | Audit every change | `AUD.record` |

## 4. Approach
1. Environment configuration validated with zod at start-up; process refuses to start on error.
2. Constants live in `packages/contracts` so the browser and server share them.
3. Adjustable settings are rows with a typed schema per key; reads are cached in memory for 60 seconds, so a change reaches every instance within a minute.
4. Changes only through the operator command, audited.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| A setting is edited to a harmful value (for example a 0-minute lockout) | Each key has bounds in its schema; out-of-range values are rejected |
| Instances disagree for up to a minute after a change | Accepted; documented. Constants never change at run time |
| Secrets end up in the settings table | The table is for non-secret values only; the schema has no key for a secret |

## 6. Size and order
Wave 0, size S. Built right after AUD; AUTH reads session and lockout values from it.
