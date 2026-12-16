# Definition of Ready and Definition of Done

| | |
|---|---|
| Status | Draft v0.1 (Phase 4, in review) |

## 1. Definition of Ready (DoR)

**A requirement is ready** when it has an ID, priority and source; at least one acceptance criterion; no unanswered open question that affects its behaviour; and an owning module.

**A module specification is ready for design** when every requirement it owns is ready; the shared contracts it depends on (SC-1 to SC-8 that apply) exist; its dependencies' specs are at least in review; and edge cases for its area are listed.

**A task is ready to start** when:

- it cites the requirement, rule or criterion IDs it implements;
- the module's `design.md` section it needs is approved;
- its dependencies (earlier tasks, earlier-wave modules) are done;
- its test scenarios exist in `tests.md`;
- it is small enough to finish and review in one to two days.

## 2. Definition of Done (DoD)

**A task is done** when:

1. The code does what the cited requirements and rules say, and follows the design and contracts.
2. Unit tests were written with the code and pass; tests exist for the cited acceptance criteria and edge cases.
3. Validation and error handling match the error format; no unhandled exceptions on bad input.
4. Static analysis and formatting are clean; no new warnings.
5. The change was reviewed (independent review where available; otherwise a documented self-review checklist, see OQ-41).
6. Every state-changing action writes its audit record; logs contain no personal data or secrets.
7. Spec, design and test documents were updated **in the same change** if behaviour or contracts changed.
8. Database changes have a migration; its rollback or recovery is documented.
9. Traceability is current: `python tools/check_docs.py` passes.

**A module is done** when: all its tasks are done; integration tests with its dependencies pass; its `review.md` has no open Critical or High findings; every edge case assigned to it has a passing test or a recorded decision not to test it; and the documents match the code.

**A release is done** (G7 and G8) when: all Must requirements are verified by tests or UAT; no Critical or High defects are open; security, performance and failure tests pass; notification delivery was validated independently of the application's own logs; release notes and the DevOps handoff are complete; rollback was rehearsed.
