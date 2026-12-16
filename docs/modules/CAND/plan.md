# CAND — Candidate Management: Plan

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [design.md](design.md) · [tasks.md](tasks.md) · [tests.md](tests.md) |

## 1. Objectives
Keep candidate identity data clean and findable: create, edit, search by name, email or phone, warn about likely duplicates, merge duplicates without losing history.

## 2. Scope
**In scope:** FR-CAND-01 to FR-CAND-04 (FR-CAND-05 withdrawn); email and phone normalisation; the candidate screens (search, create, detail, merge).

**Out of scope:** applicant data of any kind beyond name, email and phone (NFR-PRIV-01); walk-ins (DEC-02); candidate photos (they belong to visits, CHK).

## 3. Dependencies
| Depends on | For what | Contract |
|---|---|---|
| AUTH | Actor | request context |
| AUD | Audit | `AUD.record` |
| SET | Default country and thresholds | `SET.get` |
| Called by | INT, VIS, CHK, DASH, PRIV | `get`, `getMany`, `search`, `anonymise`, `purgeUnreferenced` |
| Guard port | Merge needs to know about open visits and to re-point records owned by INT and VIS | CAND defines the port `CandidateReferenceHandler`; INT and VIS implement it (see design §6) |

## 4. Approach
Normalisation as pure functions first, then the table and search, then duplicate detection, then merge with its port, then the screens.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Merge touches data owned by other modules | Done through the port, in one transaction, never by SQL on foreign tables (SC-7) |
| Phone parsing rejects valid numbers | Library handles international formats; numbers must carry a country code or default to +91; a clear field error otherwise |
| Duplicate warnings annoy users | Warning only, with "Create anyway" (BR-D-02) |
| Name-only similarity gives false positives | Separate, lower-confidence label; only shown when no contact matches |

## 6. Size and order
Wave 1, size M. Built before INT; INT needs `getMany` and `get`.
