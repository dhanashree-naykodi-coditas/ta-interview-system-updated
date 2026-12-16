# SET — Settings & Configuration: Specification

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
| FR-SET-01 | Should | MS-SET-01: the office time zone is a setting with default `Asia/Kolkata`; the value must be a valid IANA zone. MS-SET-02: working hours are not modelled in release 1 (nothing depends on them). |
| FR-SET-02 | Must | MS-SET-03: the 15-minute step and the maximum of 2 are constants in code, exposed read-only to the UI; changing them needs a change request. |
| FR-SET-03 | Should | MS-SET-04: the push key pair and subject come from the environment; notification title and body templates are settings. MS-SET-05: settings change only through the operator command, which audits it (FR-AUTH-07 harness). |

FR-SET-04 is withdrawn (no face matching).

## 2. Requirements supported
FR-CHK-11, FR-INT-07 (thresholds), FR-AUTH-03, FR-AUTH-05 (session and lockout values), FR-PRIV-03 (retention periods), FR-NOT-04 (push configuration).

## 3. Business rules applied
BR-T-01 (zone), BR-C-04 (60 and 5 minute thresholds), BR-E-01, BR-E-02 (constants), BR-P-03 (retention).

## 4. Acceptance criteria
AC-FR-SET-01-1, AC-FR-SET-02-1, AC-FR-SET-03-1.

## 5. Workflows
1. **Start-up:** read and validate environment → fail fast with a clear message listing every invalid variable (values never printed).
2. **Read:** a module calls `get(key)` → typed value from cache (refreshed after 60 s).
3. **Change:** the operator runs `setting set --key K --value V` → validated against the key's schema → stored → audited.

## 6. Edge cases covered
None specific in the edge-case catalogue; see tests for invalid values and cache behaviour.

## 7. Out of scope
Settings UI; per-user preferences.

## 8. Open questions
None open. OQ-24 (alert latency) affects only the `WORKER_TICK_SECONDS` default, which is an environment value.
