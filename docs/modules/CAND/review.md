# M2 review: Candidate Management and Interview Management (CAND, INT)

| | |
|---|---|
| Phase | 8 (implementation), self-review for gate G5 |
| Status | In review. Approval is yours; I am the only author and reviewer (DEC-37), so this is a first pass and not an independent review |
| Date | 2026-12-16 |
| Scope | T-CAND-01 to 09 and T-INT-01 to 11 (the delay dialog of T-INT-11 is deferred, CR-004) |
| Related | [tasks.md](tasks.md) · [tests.md](tests.md) · [../INT/tasks.md](../INT/tasks.md) · [../INT/tests.md](../INT/tests.md) · [../../process/change-control.md](../../process/change-control.md) (CR-004) |

## 1. Result

M2 is built and tested on the server and in the browser: candidate records with duplicate detection, search and merge; interviewers; interviews with overlap warnings, edit, cancel and reschedule; and the screens for all of it. `npm run ci` passes all 10 steps on the final run: 562 tests in 50 files (M1 ended at 406 in 41), 0 runtime vulnerabilities, secret scan clean, `check_docs.py --strict` with 0 errors.

There are no Critical or High findings. Three Medium findings need your attention (RV-M2-01 to 03). I fixed one real bug that the unit tests had missed and the browser check found (RV-M2-04).

## 2. What each task delivered

| Task | Delivered | Evidence |
|---|---|---|
| T-CAND-01 | Email, phone (E.164 with libphonenumber-js, default India) and name-key normalisation; masking | `cand/internal/normalise.test.ts` (24) |
| T-CAND-02 | Migration 0005: `candidate`, constraints, `pg_trgm`, indexes | `int/internal/schema.test.ts` (13) |
| T-CAND-03 | `create`, `update` (version lock, changed-field audit), `get`, `getMany` | `cand/cand.test.ts` (33) |
| T-CAND-04 | `search` by name, email or phone, masked, at most 20 results | `cand.test.ts` |
| T-CAND-05 | `findDuplicates` and the `confirmation_required` flow | `cand.test.ts` |
| T-CAND-06 | Candidate routes and contracts | `http/routes/candidates.test.ts` (9) |
| T-CAND-07 | `CandidateReferenceHandler` port and `merge` (race and rollback tested) | `cand.test.ts` |
| T-CAND-08 | `anonymise` and `purgeUnreferenced` for PRIV | `cand.test.ts` |
| T-CAND-09 | Search, create form with duplicate panel, detail, edit, merge | `CandidatePages.test.tsx` (10) |
| T-INT-01 | Migration 0006: `interviewer`, `interview`, all constraints and indexes | `schema.test.ts` |
| T-INT-02 | Interviewer list, create, rename, deactivate with future interviews | `int.test.ts`, `interviews.test.ts` |
| T-INT-03 | `createInterview`: default assigned TA, past-start reason, effective end, exact-duplicate replay | `int.test.ts` (21) |
| T-INT-04 | `findOverlaps`, confirmation flow, `POST /interviews/conflicts` | `int.test.ts` |
| T-INT-05 | `updateInterview` with the visit-aware field rules | `int.test.ts` |
| T-INT-06 | `cancelInterview` (only before check-in) | `int.test.ts` |
| T-INT-07 | `rescheduleInterview`: linked records, one transaction | `int.test.ts` |
| T-INT-08 | `delayInterview` and its route. Tested with a stand-in visit state; the real one arrives with VIS | `int.test.ts`, `interviews.test.ts` |
| T-INT-09 | `getForUpdate`, `setEffectiveEnd`, `getMany`, `listForDay` for other modules (concurrency tested) | `int-support.test.ts` (26) |
| T-INT-10 | Candidate repoint for merge, retention `listPurgeable` and `purge`, `scrubNotes` | `int-support.test.ts` |
| T-INT-11 | Interview form, detail page, cancel and reschedule dialogs, interviewer list | `InterviewPages.test.tsx` (14) with axe checks |

## 3. Self-review checklist

I worked through the ten items in implementation-plan section 5. Item 8 is only partly met (see below); the rest I believe are met. Notes on the ones that need more than a tick:

- **Tests first:** each task's tests were written and seen failing before the code, including the screens (13 red before any page existed, and the idempotency regression test below).
- **Mutation checks:** I broke five rules on purpose after the code passed, and each break was caught by a test: overlap boundary treated as inclusive, past start not needing a reason, delay allowed when not IN, cancel allowed with a visit, and the interview form sending a new idempotency key on every attempt.
- **Boundaries:** `npm run deps:check` reports no violations. CAND and INT call only the modules their allowed list names; neither imports `http/`.
- **Security:** every new route goes through `defineRoute`, so it needs a session and, for writes, the CSRF token and an Idempotency-Key. The protected-route inventory test now covers 22 routes. Search results and duplicate warnings show masked email and phone, and logs and audit rows carry ids, not contact values.
- **Privacy:** all test and browser data is synthetic (`@example.test`, invented names).
- **Migrations (item 8):** 0005 and 0006 only add tables, indexes and the `pg_trgm` extension, so they are additive. Neither has a recovery note, which the checklist asks for. That is the same gap as RV-PLAT-10 and goes into the Phase 10 runbook.

## 4. Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| RV-M2-01 | Medium | **Similar-name detection misses short names with one changed letter.** Similarity must be at least 0.8. "Rahul Verma" and "Rahul Varma" score 0.60 and "Asha Rao" and "Asha Rau" 0.64, so no warning appears. "Priyanka Sharma" and "Priyanka Sharmaa" score 0.83 and are flagged. A duplicate with the same email or phone is always caught. | Open. Accepted as a limit of the 0.8 rule in spec C-01; your call whether to lower it, which would add false warnings |
| RV-M2-02 | Medium | **The delay dialog is not built.** Delay is only allowed while the candidate is IN, and IN does not exist until M3. The service and route work and are tested against a stand-in visit state; TC-INT-12 passes at that level. TC-INT-20 covers the form, cancel, reschedule and interviewer list, not the delay dialog. | Open. Deferred to M3 (CR-004) |
| RV-M2-03 | Medium | **The VIS side of two ports does not exist yet.** `CandidateReferenceHandler` has one implementation (INT); VIS must add a second, and `REQUIRED_PORTS` must then ask for 2. Until then a merge cannot see an open visit, because there are no visits. `VisitStateReader` is registered with a stand-in only in tests. | Open. Already in the VIS design and T-VIS-03; the `REQUIRED_PORTS` bump to 2 is the one step to add when VIS registers its handler |
| RV-M2-04 | Low | **A second identical add reused the first request's Idempotency-Key.** Found in the browser: adding interviewer "Rina Das" twice showed no error and no new row, because the server replayed the first 201. The same cause would affect any form that stays on screen after success. Fixed: `useIntentKey().settle()` ends the intent after a success; the interviewer page calls it. A failing test came first. The candidate, interview, cancel and reschedule forms leave the page after success, so they start a new key anyway; merge cannot repeat once a record is merged. | Resolved |
| RV-M2-05 | Low | **An M1 test raced its first request.** `AuditPage.test.tsx` read the first audit call before it had been made and failed in one CI run. Fixed with a wait. | Resolved |
| RV-M2-06 | Low | **One CI run failed with an unlabelled "1 error" in the test step**, then two runs passed. I did not capture its message, so I can't say it was the known worker crash (RV-M1-03), though it looks like it. | Open, unconfirmed. Counted with RV-M1-03 |
| RV-M2-07 | Low | Candidate search with fewer than 2 characters returns 200 and a hint, not the 422 in the API spec, so the screen shows a hint instead of an error. | Documented in CR-004 |
| RV-M2-08 | Low | A merge is refused when it would leave two identical bookings (same interviewer and start) for the target candidate. The message says so; a person must cancel one first. | Accepted |
| RV-M2-09 | Low | Deactivating a user does not touch their assigned interviews (`assigned_ta_id` stays; the FK clears only if a user were deleted, and users are only deactivated). Such interviews keep a name that can no longer sign in, and alerts fall back to all subscribers (BR-N-03). | Accepted, noted for M4 |
| RV-M2-10 | Low | Vitest must be started from the repository root. Run from `apps/web` it misses the root config and leaks the DOM between tests. | Noted here and in the M1 notes |
| RV-M2-11 | Low | `name_in_use` is a new error code (21 in all). The contract test and the API specification are updated. | Resolved |

## 5. Differences from the approved design

All are recorded in CR-004: `name_in_use`; the 200 response and hint on short searches; 200 with the existing record for an exact duplicate booking; a shared `idempotently` helper for write routes; the deferred delay dialog; and `libphonenumber-js`, which `docs/technology-stack.md` already lists.

## 6. What I would like a human to read

I wrote the code and its tests, so a second reading matters most here:

- `apps/api/src/modules/cand/internal/candidate-service.ts`: duplicate rules and merge.
- `apps/api/src/modules/int/internal/interview-service.ts`: overlap rule, reschedule and the visit-aware edit rules.
- `apps/api/src/http/idempotent.ts`: the replay helper every write route now uses.
- `apps/web/src/hooks.ts` and `apps/web/src/pages/InterviewFormPage.tsx`: the intent key and the booking form.

## 7. Not done or not checked

- **Container image:** not rebuilt or rescanned for M2. The last scan (M0) found 0 findings; the new code adds one dependency, and `npm audit` for runtime packages is clean.
- **Browsers:** checked in the built-in browser only, at desktop and not phone width this time. The cancel, reschedule and edit dialogs were tested in jsdom with axe, but I did not click through them in a browser.
- **Performance:** no load test of search or the overlap query. The tests run on a handful of rows.
- **Photos, check-in and alerts:** not part of M2.

## 8. Checked in a real browser

I ran the built API serving the built web app against the dev database and used a throwaway account (now deactivated; its password files are deleted).

- Sign-in and the forced password change worked. The first change succeeded but the page did not move on because I navigated away early; the second attempt said "current password is not correct", which confirmed the first had worked.
- Adding an interviewer worked; adding the same name again found RV-M2-04, and after the fix showed "An active interviewer already has this name." beside the field.
- Creating a candidate opened their record, with the phone shown as entered.
- Scheduling from the candidate page pre-selected them and defaulted the assigned TA to the signed-in user. The booking showed Dec 18, 2026, 10:00 AM to 10:45 AM in the office zone.
- Booking the same candidate and interviewer at 10:15 showed the overlap panel, naming the 10:00 to 10:45 interview, with "Save anyway". I did not confirm it.
- The console showed only the expected 401, 422 and 409 responses and no content-security-policy violations.

The dev database still holds the synthetic interviewers (Dev Patel, Rina Das), candidate (Meera Nair) and one interview; they can be removed by recreating the dev database (`npm run db:down` and up).
