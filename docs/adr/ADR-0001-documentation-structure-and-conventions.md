# ADR-0001: Documentation structure and conventions

| | |
|---|---|
| Status | Accepted (Phase 4 approved 2026-12-15) |
| Date | 2026-12-15 |
| Gate | Phase 4 |
| Related | [documentation-standards.md](../process/documentation-standards.md), [gates.md](../process/gates.md) |

## Context

The brief requires Specification-Driven Development with requirement-to-test traceability, version-controlled specifications, documented change impact, and documentation that stays synchronised with the code. It also asks to avoid duplication and keep documents proportional to complexity. The team is small and the system has twelve modules.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Markdown in the repository, ID-based, one home per fact, small checker script** | Versioned with the code; reviewable in pull requests; no extra tool; IDs enable automated traceability | Needs discipline; no rich editing UI |
| Wiki or shared documents outside the repository | Easy editing and comments | Drifts from the code; weak versioning; no automated traceability |
| One large specification file | Simple to find | Hard to review, merge and assign per module |
| Machine-first specs only (OpenAPI, schema files) | Executable | Does not cover requirements, rules, decisions or reviews |

## Decision

Keep all documents as Markdown under `docs/` in the repository. Give every requirement, rule, edge case, criterion, question, decision, task and test a stable ID. Each kind of fact has one home; other documents link by ID. Each module has `plan`, `spec`, `design`, `tasks` and `tests` (plus `research` and `review` only when they have content). A standard-library Python script, `tools/check_docs.py`, verifies ID integrity and coverage and generates the traceability matrix. Machine-readable contracts (such as an OpenAPI file) may be added in Phase 5 as a generated or companion artefact; they do not replace the module design documents.

## Consequences

- Specification review happens in the same pull requests as code.
- Traceability is cheap to maintain and checked automatically.
- Contributors must follow the ID and single-home rules; the checker enforces the mechanical part.
- If the team later prefers a wiki, the Markdown can be published to it; the repository stays the source of truth.

## Review trigger

Revisit if the checker becomes a burden, or if a second documentation system is adopted.
