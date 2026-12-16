# Review — Requirement Completeness and Consistency (Gate G1)

| | |
|---|---|
| Phase | 2 — Requirement Analysis |
| Reviewed | `requirements.md`, `business-rules.md`, `edge-cases.md`, `acceptance-criteria.md`, `open-questions.md` at v0.3 |
| Reviewer | Claude (self-review; no independent reviewer was involved) |
| Method | Read-through against the brief and the decision log; scripted checks of IDs and coverage; search for stale text |
| Outcome | **No critical findings open.** Two high findings are resolved or explicitly accepted by you. Gate G1 awaits your approval. |

## 1. Scripted checks

| Check | Result |
|---|---|
| Every requirement, rule, edge case, question, decision ID that is referenced is defined | Pass (0 dangling references) |
| Every active functional requirement has at least one acceptance criterion | Pass (87 FR; of the 3 withdrawn, FR-NOT-10 has none and the other two keep a struck-through criterion) |
| Every non-functional requirement has an acceptance criterion | Pass (20 of 20) |
| Every acceptance criterion points at a real requirement | Pass |
| Leftover references to a removed "admin" role, face matching, import or walk-ins | None outside the struck-through, withdrawn rows |
| Encoding problems in the files | None |

## 2. Size of the specification

| Item | Count |
|---|---|
| Functional requirements | 87 (68 Must, 16 Should, 3 withdrawn) |
| By source | 38 from the brief, 20 decided by you, 29 derived by me and awaiting your approval |
| Non-functional requirements | 20 |
| Business rules | 57 (one withdrawn) |
| Edge cases | 106 (7 struck through as withdrawn, 99 live) |
| Acceptance criteria | 127; 12 still marked ⚠ because they depend on a G2 question |
| Questions | 39: 27 answered, 1 partly, 2 undecided, 9 open (all G2 or later) |
| Decisions | 27 (DEC-01 to DEC-27) |
## 3. Findings

Severity: **Critical** blocks the gate. **High** must be resolved or explicitly accepted. **Medium** should be resolved or carried to a named phase. **Low** is noted.

| ID | Sev | Finding | Required change | Status |
|---|---|---|---|---|
| RV-01 | High | **Push-only alerts deviate from brief item 3.** The brief wants alerts to work with the dashboard closed. Web Push reaches a closed tab but not a fully closed browser or an off device, and has no backup channel. | You decide whether to accept the deviation. If yes, record it and add mitigations. | **Accepted by you (DEC-04).** Mitigations added: FR-NOT-11 to 13, BR-N-08, EC-NOT-13. Needs your explicit acknowledgement at G1. UAT will test it as a documented limit. |
| RV-02 | High | **Phase 1 documents were stale** after the decisions (they still discussed SSO, email, face matching, and imports as possibilities). | Mark them superseded. | **Resolved.** Notes added to the top of `project-overview.md` and `technical-constraints.md`. |
| RV-03 | Medium | **One role plus local accounts** left nobody to manage users and no separation for sensitive actions. | Decide how accounts and erasures are handled. | **Resolved (DEC-20).** An operator uses a command-line tool (FR-AUTH-07). **Residual risk accepted:** every TA user can merge, correct, view photos and read the audit log. Re-examine in the Phase 7 security review. |
| RV-04 | Medium | **The operator tool was missing from the requirements**, and it creates a DevOps need (server access, a secure way to run it). | Add a requirement; carry to DevOps planning. | **Resolved** (FR-AUTH-07). Carried to Phase 10. |
| RV-05 | Medium | **"End of day" was undefined** for forgotten check-outs. | Define it without inventing working hours. | **Resolved** (DEC-24): an interview still `IN` on a later date appears in a banner. |
| RV-06 | Medium | **Status diagram showed a no-show state** that contradicted the decision to treat no-show as a flag. | Fix diagram and rules. | **Resolved** (BR-I-08, diagram). |
| RV-07 | Medium | **Candidate names could appear on lock screens** through push text. | Minimise text. | **Resolved** (BR-N-06: first name, interviewer, minutes over). |
| RV-08 | Medium | **Three entries are my interpretations, not your words**: 60-minute early check-in gives a warning and is not blocked (DEC-22); "end of day" means a later date (DEC-24); candidate-record and notification-log retention follow the 1-year figure (DEC-26). | You confirm or correct them. | **Open — confirm at G1.** |
| RV-09 | Medium | **Web Push subscriptions belong to a browser profile.** If TA members share one reception PC and browser profile, alerts go to whoever subscribed there, not to the assigned TA. | Decide in design how subscriptions are tied to the signed-in user (for example removed at sign-out), and document the shared-device setup. | **Carried** to Phase 5 and the Notifications module design (Phase 6). |
| RV-10 | Low | **"Assigned TA" has no default.** If TA users rarely set it, every alert goes to every subscriber, which will be noisy. | Decide a default (for example the creating user) during design. | **Carried** to the Interview module spec (Phase 6). |
| RV-11 | Low | **NFR targets are my proposals** (latency, availability, performance, recovery). | Confirm or correct. | **Carried** to G2 (OQ-29, OQ-34). |
| RV-12 | Low | **Photos now have limited value.** With no reference photos and deletion after 7 days, a photo mostly serves as a visual aid while the TA picks a name. | None; this is your product decision. It can be reconsidered if the camera adds little in use. | **Noted.** |
| RV-13 | Low | The "Depends" columns still cite answered questions (kept for traceability). | None. | **Accepted.** |
| RV-14 | Info | Requirement → acceptance criterion traceability is complete. The criterion → task → test links are created in Phase 6. | None. | **Carried** to Phase 6. |

## 4. Coverage against the brief

| Brief item | Covered by | Note |
|---|---|---|
| Day-wise dashboard, statuses, filters | FR-DASH-01 to 11 | |
| Check-in: manual search; optional photo; photo never mandatory | FR-CHK-01 to 11, BR-C-05 | Photo flow is human-assisted (DEC-05) |
| Time tracking and notification, works with dashboard closed | FR-TIME, FR-NOT, NFR-REL | Partial by decision (RV-01) |
| Extension: 15 min, max 2 | FR-EXT-01 to 06, BR-E, EC-EXT | Enforced on the server; atomic and idempotent |
| Check-out, timestamps, visit history | FR-OUT, FR-HIST | |
| Responsive UI, filters, overrun highlight | FR-DASH-04, 05, 10 | |
| Delayed, cancelled, rescheduled, overlapping | FR-INT-04 to 08, BR-I, EC-SCH | |
| Camera failure, unidentified, duplicates, network | EC-CAM, EC-ID, EC-DUP, EC-NET | |
| Logs and audit history | FR-AUD, BR-A | |
| Security, privacy, performance, scalability, maintainability | NFR-*, FR-PRIV | |

## 5. Gate G1 checklist

| Condition | State |
|---|---|
| All G1 questions answered | Done (DEC-01 to DEC-27) |
| No critical review finding open | Done |
| High findings resolved or accepted | RV-01 accepted by you, RV-02 resolved |
| Your confirmation of interpretations (RV-08) | Given with the G1 approval (see below) |
| Your acknowledgement of the push-only deviation (RV-01) and of the no-automatic-matching reading (decision log, consequences 1 and 2) | Given with the G1 approval (see below) |
| Your approval of requirements v0.3 | **Approved 2026-12-15** |

**Approval record.** On 2026-12-15 you replied "Approve G1, start Phase 3" to a request that asked you to approve requirements v0.3 together with three confirmations: my interpretations in DEC-22, DEC-24 and DEC-26, the push-only deviation, and the human-assisted reading of photo identification. I treated that reply as approval of all of them. If you meant to approve only part, tell me and I will reopen the item.
