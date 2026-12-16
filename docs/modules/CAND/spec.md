# CAND — Candidate Management: Specification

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
| FR-CAND-01 | Must | MS-CAND-01: name 1–200 characters (any Unicode letters, spaces, hyphens, apostrophes); email at most 254 characters and syntactically valid; phone accepted in any common format, normalised to E.164, default country +91 (BR-D-01). MS-CAND-02: at least one of email or phone (BR-D-04). |
| FR-CAND-02 | Must | MS-CAND-03: one search box; the type of text decides what is searched (contains `@` → email; mostly digits → phone; otherwise name, partial and case-insensitive). At most 20 results, best match first. Merged and anonymised records are never returned. |
| FR-CAND-03 | Must | MS-CAND-04: duplicate confidence levels: **same contact** (normalised email or phone equal) and **similar name** (name similarity of at least 0.8 with no matching contact). Both produce the warning, labelled differently. This clarifies the wording of BR-D-02 and EC-DUP-03, which could be read as requiring a contact match together with a similar name. Confirm at G3. |
| FR-CAND-04 | Should | MS-CAND-05: merge keeps the survivor's own values; the screen lets the TA edit the survivor first. MS-CAND-06: the merged record stays, marked `merged_into_id`, hidden from search and listings, still resolvable by id so old links work. MS-CAND-07: a reason is required and audited. |

FR-CAND-05 is withdrawn (DEC-02).

## 2. Requirements supported
FR-INT-01, FR-CHK-02 (search), FR-HIST-01/02 (names in history), FR-PRIV-03/04 (anonymise and purge).

## 3. Business rules applied
BR-D-01 to BR-D-04, BR-P-03, BR-A-01, BR-R-01.

## 4. Acceptance criteria
AC-FR-CAND-01-1, AC-FR-CAND-02-1, AC-FR-CAND-03-1, AC-FR-CAND-04-1, AC-FR-CAND-04-2.

## 5. Workflows
1. **Create:** form → server normalises → duplicate check → if likely duplicates: 409 `confirmation_required` listing them → TA opens the existing record or resends with `confirm: ["possible_duplicate_candidate"]` → saved and audited.
2. **Search:** type in the search box → ranked results (name, masked contact snippet).
3. **Edit:** change fields with `version`; re-run the duplicate check on changed email or phone.
4. **Merge:** choose survivor and duplicate → review screen → reason → server locks both, refuses if either has an open visit, re-points interviews and visits through the port, marks the duplicate merged, audits.

## 6. Edge cases covered
EC-DUP-01, EC-DUP-02, EC-DUP-03, EC-DUP-04, EC-DUP-06, EC-DUP-07, EC-DUP-08, EC-CHK-09, EC-CHK-10, EC-CHK-11 (search behaviour used by check-in).

## 7. Out of scope
Photos, walk-ins, bulk import.

## 8. Open questions
None.
