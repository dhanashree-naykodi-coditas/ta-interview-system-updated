# CAND — Candidate Management: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-CAND-01 | Contact rules | AC-FR-CAND-01-1, EC-DUP-07 | integration + database | Save with name only; name + email; name + phone | Name only rejected (field error and database check); others stored |
| TC-CAND-02 | Search by name, email and phone | AC-FR-CAND-02-1 | integration | Candidate "Asha Rao, ASHA@x.com, +91 98765 43210"; search "asha", "asha@x.com", "9876543210" | Returned each time |
| TC-CAND-03 | Search edge input | EC-CHK-09, EC-CHK-10, EC-CHK-11 | unit + integration | Single character; trailing spaces; phone with brackets; mixed case; accents | Short input hint; trimmed; matches regardless of format and case |
| TC-CAND-04 | Duplicate by email case | AC-FR-CAND-03-1, EC-DUP-01 | integration | Create `A@X.com` then `a@x.COM` | 409 `confirmation_required` naming the first; resend with `confirm` saves |
| TC-CAND-05 | Duplicate by phone format | EC-DUP-02 | integration | Create `+91 98765 43210` then `098765-43210` | Warning (same phone after normalisation) |
| TC-CAND-06 | Similar name and shared contact | EC-DUP-03, EC-DUP-04 | integration | Similar name with different contacts; different people sharing one phone | Similar-name warning labelled lower confidence; shared phone warns but allows creation after confirmation |
| TC-CAND-07 | Merge preserves history | AC-FR-CAND-04-1 | integration | Duplicate with interviews and visits merged into survivor | All interviews and visits reference the survivor; duplicate marked merged, hidden from search, still resolvable; audited with reason and counts |
| TC-CAND-08 | Merge refused while IN | AC-FR-CAND-04-2, EC-DUP-06 | integration | Either candidate has an open visit | 409 `candidate_has_open_visit`; nothing changed |
| TC-CAND-09 | Anonymise and purge | FR-PRIV-03 | integration | Anonymise one; purge candidates with no recent interview | Placeholder name, contacts cleared, history intact; unreferenced old candidates removed |
| TC-CAND-10 | Unicode and long names | EC-DUP-08 | unit + integration | Devanagari, apostrophes, hyphens, 200 and 201 characters | Stored and searched; 201 rejected |
| TC-CAND-11 | API contract and auth | AC-FR-CAND-01-1 | API | Each endpoint with valid, invalid and no session | Correct codes (200/201/409/422/401); problem format |
| TC-CAND-12 | Candidate screens | AC-FR-CAND-03-1 | UI | Create with duplicate; open existing from panel; merge flow | Panel lists matches with reason; keyboard operable; labels and errors announced |
| TC-CAND-13 | Concurrent edit | EC-CON-01 | integration | Two edits with the same `version` | Second gets 409 `version_conflict` with the current record |

## Coverage check
All five criteria covered. Merge atomicity (a failing handler rolls back the whole merge) is part of TC-CAND-07 and is repeated in Phase 9 failure-recovery testing.
