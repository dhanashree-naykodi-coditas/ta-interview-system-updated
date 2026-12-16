# Open Questions

| | |
|---|---|
| Phase | 2 — Requirement Analysis |
| Status | **45 questions: 36 answered, 2 partly answered, 2 undecided, 5 open.** Every G1 question is answered; the 15 not answered are G2 or later (updated 2026-12-15) |
| How to answer | Reply with the ID and your answer (e.g. "OQ-01: manual entry plus CSV import"). "Use your suggestion" is a valid answer; I treat a suggestion as unapproved until you say so. |

**Blocks column.** **G1** = must be answered before requirement approval. **G2** = can wait until architecture approval but is needed before Phase 5 decisions. The "Suggestion" column is my recommendation to speed you up. I have not built any requirement on it.

## Decision log — answers received 2026-12-15

| ID | Questions | Your answer | Effect on the specs |
|---|---|---|---|
| DEC-01 | OQ-01 | Manual entry only | Interviews are created through a form; import, ATS and calendar integration are out of scope. |
| DEC-02 | OQ-02, OQ-14 | TA creates candidates; no walk-ins | FR-CAND-05 withdrawn; check-in needs a scheduled interview (BR-C-09). |
| DEC-03 | OQ-03 | Managed interviewer list, one per interview; interviewers do not log in | FR-INT-09 added; panels out of scope. |
| DEC-04 | OQ-08, OQ-21, OQ-22 | Browser push only, accepting its limit (no email/chat backup). Recipient: assigned TA, else every subscribed TA user | FR-NOT-04 rewritten; FR-NOT-11 to 13 and BR-N-08 added. **Partly conflicts with the brief, see below.** |
| DEC-05 | OQ-09, OQ-10 | Photo capture; the human picks the candidate; no automatic matching | FR-CHK-04 rewritten; FR-SET-04 and the matching edge cases withdrawn; no biometric processing. |
| DEC-06 | OQ-06 | Local accounts | FR-AUTH-05/06 become Must; password policy, lockout and reset needed (OQ-39). |
| DEC-07 | OQ-07 | One role for all TA | Permission matrix collapsed (BR-R-01); raises OQ-38. |
| DEC-08 | OQ-15 | Clock runs from scheduled start + duration; no "interview started" marker | BR-T-03. |
| DEC-09 | OQ-16 (a), (b) | Extension allowed after the end; new end = max(current end, now) + 15 min | BR-T-03, BR-E-07, AC-FR-EXT-01-1. |
| DEC-10 | OQ-26 | Visit history 1 year, photos 7 days, audit 1 year | FR-PRIV-03, BR-P-03. |
| DEC-11 | OQ-11 | Photo stored with the visit; deleted after 7 days | FR-CHK-10, BR-P-02. |
| DEC-12 | OQ-20, OQ-05 (part) | Asia/Kolkata, single office | Multi-office out of scope; default phone country +91. |
| DEC-13 | OQ-36 | Full brief in one release | Nothing deferred except what is withdrawn above. |
| DEC-14 | OQ-18 | Reschedule = new linked record; cancel only before check-in; audited "delay" action | BR-I-01 to BR-I-03. |
| DEC-15 | OQ-04 | One check-in per interview | BR-C-02; raises OQ-37. |
| DEC-16 | OQ-17 | Warn, do not block overlaps | BR-I-04, BR-E-08. |
| DEC-17 | OQ-25 | "Not sure yet" | Not a decision about the law. I design to a conservative baseline (notice, minimisation, retention, erasure). Your legal/privacy team must review before gate G4. |
| DEC-18 | OQ-30 | Not decided | Host-neutral design (containers + one database). HTTPS is mandatory because the camera and Web Push need it. |
| DEC-19 | OQ-37 | Suggestion accepted: manual check-out then check-in; no one-click shortcut | BR-C-02. |
| DEC-20 | OQ-38 | Suggestion accepted: a named operator outside the app manages accounts, password resets and privacy erasures; every other action stays with all TA users | FR-AUTH-04, FR-AUTH-07 (operator tool), FR-PRIV-04, BR-R-01. |
| DEC-21 | OQ-12 | Suggestion accepted: on-screen notice plus a "notice shown" tick by the TA, stored with the visit | FR-PRIV-01, BR-P-01. |
| DEC-22 | OQ-13 | Suggestion accepted: early window 60 min, late flag after 5 min, no-show is a flag and not automatic. *My reading:* check-in earlier than 60 min before start gives a warning and needs confirmation, it is not blocked | FR-INT-07, FR-INT-08, FR-CHK-11, BR-C-04, BR-I-08. |
| DEC-23 | OQ-16 (c), (d) | Suggestion accepted: extensions cannot be reversed in the app; the reason is optional | BR-E-06. |
| DEC-24 | OQ-19 | Suggestion accepted: forgotten check-outs are flagged, never closed automatically. *My definition of "end of day":* an interview still `IN` on a later date appears in a banner | FR-OUT-05, BR-O-05. |
| DEC-25 | OQ-23 | Suggestion accepted: no pre-expiry reminder and no repeat alerts in the first release | FR-NOT-10 withdrawn from release 1; BR-N-07. |
| DEC-26 | OQ-26 (rest) | You gave no figures, so I derived them from DEC-10: notification log 1 year; a candidate record is purged or anonymised when it has no interview inside the 1-year window. **Please correct me if wrong** | FR-PRIV-03, BR-P-03. |
| DEC-27 | OQ-33 | Suggestion accepted: CSV export of visit history only | FR-HIST-04. |
| DEC-28 | OQ-35 | Backend in TypeScript on Node.js; web app as a React single-page app | [technology-stack.md](../technology-stack.md), ADR-0003. The framework, database and library choices inside that are my recommendations (Fastify, PostgreSQL, Kysely), proposed until G2. |
| DEC-29 | OQ-39 | No MFA in release 1; passwords of at least 12 characters, lockout after 5 failures for 15 minutes, 12-hour sessions (the figures from my suggestion). *My reading, please confirm:* an idle timeout of 60 minutes counted on user-initiated activity, so dashboard polling does not keep a session alive | FR-AUTH-03, FR-AUTH-05, FR-AUTH-06, ADR-0009, [security-design.md](../security-design.md) §3. |
| DEC-30 | OQ-40 (part) | Initialise Git locally now; no commit until you ask | Repository initialised on branch `main` with a `.gitignore`. Git host and CI are still open. |
| DEC-31 | OQ-43 | Suggestion accepted: the user who creates an interview is its default assigned TA; the form lets them change or clear it | DD-07, BR-N-09, ADR-0008. |
| DEC-32 | OQ-44 | Suggestion accepted: if the assigned TA has no active push subscription, the alert falls back to every subscribed TA user and is shown as "sent to all (assigned TA unreachable)" | BR-N-03 amended by CR-001; EC-NOT-20. |
| DEC-33 | OQ-45 | Suggestion accepted: a push alert is sent only if the candidate was checked in before the effective end. A late arrival keeps the late flag and the on-screen overrun highlight | BR-N-01 amended by CR-001; EC-NOT-19; RV-ARCH-04. |
| DEC-34 | RV-ARCH-03 | Suggestion accepted: idle timeout 60 minutes, counted on user-initiated activity; dashboard polling does not extend the session | Confirms my reading in DEC-29; security-design §3. |
| DEC-35 | OQ-31 | Desktop or laptop with a webcam, and phones. No tablets at reception | Camera check-in is designed for laptop webcams; phones use the dashboard, extend, check-out and alerts (phone camera works but is not the design target). Layout still adapts down to phone width and up to tablet width (FR-DASH-10). [ui-design.md](../ui-design.md). |
| DEC-36 | OQ-32 | WCAG 2.1 AA, English only | NFR-USE-02; no text externalisation or translation work in release 1. |
| DEC-37 | OQ-41 | You are the only human reviewer | Every review in this project is a self-review by me plus your approval. Recorded as a risk: no independent reader. |
| DEC-38 | OQ-42 | No one else signs off gates | You sign every gate. **Note:** the legal review of photo storage (OQ-25) was my recommendation before G4; with no other signer it is yours to accept or waive at G4. |
| DEC-39 | G3 | Module specifications approved with clarifications C-01 to C-09 | Approved 2026-12-16 as written in `spec-review.md` §5: similar-name duplicate warning (MS-CAND-04); edit-after-check-in limits (MS-INT-04); delay semantics (MS-INT-11); correction kinds (MS-VIS-07); CSV columns (MS-VIS-11); no reinstatement of cancelled interviews (MS-CHK-07); dashboard default filter Active (MS-DASH-03); Coditas colours and fonts, self-hosted; CR-002 refinements. Font and logo files are still to be supplied. |
| DEC-40 | OQ-25, G4 D-1 | Photo storage: risk accepted, legal check before go-live | Decided 2026-12-16. Photo capture stays in release 1 with the conservative design (optional, notice and tick, encrypted, 7-day expiry, no matching, audited views). **Release condition:** a legal or privacy check of the photo notice, the 7-day retention and the legal basis must be completed and recorded **before production go-live**; if it requires changes, they go through change control, and if it cannot be completed, photo capture is switched off for the release (the photo screens are isolated in CHK and check-in does not depend on them). |
| DEC-41 | OQ-05, OQ-24, OQ-29, OQ-34, G4 D-2 | Proposed numbers confirmed | Decided 2026-12-16: dashboard load ≤ 2 s and actions ≤ 1 s (p95); alert within 60 s of the effective end; up to 200 interviews a day and 20 simultaneous TA users; availability 99.5 % in office hours; backups daily with RPO ≤ 24 h and RTO ≤ 4 h. Tests marked ⚠ now use these as confirmed targets. The backup mechanism and retention period are still decided with hosting (DEC-46). |
| DEC-42 | OQ-27, OQ-28, G4 D-3 | Erasure and photo-access requests via the operator tool | Decided 2026-12-16: requests reach the operator outside the application; the operator verifies identity by the organisation's own procedure and runs `candidate erase` or `candidate export` (MS-PRIV-04). The organisation's written procedure is added to the Phase 10 runbook. |
| DEC-43 | G4 D-4 | Lockout abuse and no MFA accepted for release 1 | Decided 2026-12-16 (RV-G4-01, DEC-29). Controls: IP rate limit, `user reset-password` clears a lock, Phase 10 alert on any lockout. Authenticator-app MFA is first on the release 2 list. |
| DEC-44 | G4 D-6, D-7 | TypeScript 6.0.3 and the proposed test tools approved | Decided 2026-12-16: TypeScript pinned to 6.0.3 (RV-G4-12). ZAP baseline or equivalent, k6 or autocannon, and gitleaks or equivalent are approved as free tools; the CI host may change the exact choice. |
| DEC-45 | G4 D-8 | No iPhone or iPad users | Decided 2026-12-16: no TA member uses an iPhone or iPad. iOS is documented as unsupported for alerts; UAT does not include an iOS device. The web app manifest in T-NOT-09 stays (it is small and harmless) but is not a release requirement. |
| DEC-46 | OQ-30, OQ-34, OQ-40, G4 D-5 | Hosting, CI host and backup targets decided before milestone M3 | Decided 2026-12-16: you will answer before M3 starts; development and CI do not wait. Until then the design stays host-neutral and my suggestions (containers, GitHub Actions if the code is on GitHub) are proposals only. |
| DEC-47 | OQ-30 | Run locally only for now; hosting later | Decided 2026-12-16: the application runs only on your machine. No cloud hosting or production deployment yet. The design stays host-neutral (ADR-0014); hosting is decided before any deployment. |
| DEC-48 | OQ-40 | GitHub for version control; no CI/CD yet | Decided 2026-12-16: the code will be pushed to GitHub when you are ready; no CI host now. GitHub Actions can be added later; `npm run ci` stays the single entry point so a workflow is one step that runs it. |
| DEC-49 | OQ-34 | Local development; no production backup targets yet | Decided 2026-12-16: no production backup infrastructure and no formal RPO or RTO for now. A simple local backup is documented in [../devops/local-backup.md](../devops/local-backup.md). Production backup and recovery targets are finalised before deployment. DEC-41's RPO 24 h and RTO 4 h stay as proposals for then. Audit tamper evidence stays out of release 1. |

### Consequences you should confirm

Approving G1 records items 1 and 2 as accepted; items 3 to 5 carry into later gates.

| # | Consequence | Why I am flagging it |
|---|---|---|
| 1 | **Push-only alerts versus the brief.** The brief says alerts must work even when the dashboard is closed. Web Push does reach a closed tab, but not a fully closed browser or an off device, and desktop users must grant permission per browser. | You accepted this. I record it as a known deviation: detection stays server-side, I add the missed-alert list and delivery states (FR-NOT-11 to 13), and UAT will test it as a documented limit. Please confirm G1 should record it that way. |
| 2 | **No face matching versus the brief.** "Identifying the candidate from existing records" by photo is now human-assisted selection with the photo on screen. | Please confirm this satisfies the brief's intent. |
| 3 | **One role plus local accounts.** Nobody separates routine work from merges, corrections, deletions or user management, and there is no email for password resets. | OQ-38 and OQ-39. |
| 4 | **Photos stored for 7 days with the legal basis unknown.** | DEC-17; legal review before G4. |
| 5 | **Hosting is open but HTTPS is a hard requirement.** | DEC-18. |

## Remaining questions

No G1 question is open. These are needed at later gates; none blocks requirement approval:

| Question | Needed by |
|---|---|
| OQ-25 legal review of photo storage | before G4 |
| OQ-05 expected volumes; OQ-29 performance/availability targets; OQ-34 backup and audit-integrity targets | deferred at G2: my proposals stand; confirm before G4 |
| OQ-24 alert latency (60 s proposal stands) | deferred at G2: confirm before G4 |
| OQ-30 hosting | **Deferred by DEC-47**: local only now; decide before any deployment (design is host-neutral, ADR-0014) |
| OQ-27 erasure request handling; OQ-28 who may see photos | G2 to G4 |
| OQ-40 Git host and CI | **Answered by DEC-48**: GitHub, no CI yet; add GitHub Actions when pushed |

## A. Scope and data

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-01 | How do interviews get into the system: entered manually here, imported (CSV/Excel), pulled from an ATS or calendar, or a mix? Which system holds them today? | Without a source the dashboard is empty. Decides the data model, import design and integrations. | Manual entry + CSV import for the first release; integration later. | ✅ DEC-01 |
| OQ-02 | Where do candidate records come from? Does this system create them, or do they exist elsewhere? | Same as above; also duplicate handling and the "existing records" in the photo flow. | Create here; optionally import with interviews. | ✅ DEC-02 |
| OQ-03 | Is the interviewer a system user, a free-text name, or an entry from a directory? Can one interview have several interviewers (panel)? | Interviewer filter, overlap rules, permissions. | Interviewer as a managed list (not necessarily a login); single interviewer in the first release. | ✅ DEC-03 |
| OQ-04 | When a candidate has several rounds in one visit (back-to-back with different interviewers), is there one check-in/out per **visit** or per **interview**? | Defines the data model, extension counting and history. | One visit per day per candidate, containing several interviews, or one check-in per interview. I'd prefer per interview unless you say rounds are always continuous. | ✅ DEC-15 |
| OQ-05 | Scale and sites: how many interviews per day, TA users, offices/cities/time zones? Are rooms tracked? | Sizing, time-zone handling, overlap rules. | One office, ≤ 200 interviews/day, no rooms. | ◐ DEC-12 answers sites and time zone; volumes still open (G2) |

## B. Users and access

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-06 | How should people sign in: company SSO (which provider — e.g. Google Workspace, Microsoft Entra), or accounts managed in this system? | Security design, user management, effort. | SSO if available. | ✅ DEC-06 |
| OQ-07 | Which roles are needed? Is TA Member vs TA Admin right? Do interviewers, reception or security staff need access? Who may cancel, reschedule, correct mistakes, view photos, export data? | Permission matrix (BR-R-01). | The two roles in `business-rules.md`. | ✅ DEC-07 |
| OQ-08 | When there are several TA members, is each interview assigned to one TA owner? Or does everyone see everything and the alert goes to the whole TA group? | "Notify the TA member" needs a recipient. | An optional owner per interview, falling back to a shared TA channel. | ✅ DEC-04 |

## C. Check-in and identification

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-09 | What should "identifying the candidate from a photo" mean? (a) automatic face matching against stored photos, (b) the photo is simply attached to the record and a human picks the candidate, (c) a lookup that suggests candidates from the day's list using something other than the face (e.g. a QR code/appointment code)? | Automatic matching is biometric processing with legal and accuracy risks and a heavy dependency. | If matching is wanted: suggestions only, a human confirms, switchable off. Otherwise (b). | ✅ DEC-05 |
| OQ-10 | If matching is wanted, where do **reference photos** come from? A first-time candidate has none. Do you have photos already (ATS profile, previous visits, ID)? Must they be stored from the first visit onward? | Matching only works for people with a reference photo; this may limit the feature to repeat visitors. | If no source exists, the feature benefits only repeat visitors — consider dropping it from the first release. | ✅ DEC-05 |
| OQ-11 | Is the captured photo stored after check-in? Attached to the candidate record, or kept only for the visit? For how long? | Storage, privacy, retention. | Don't store unless a clear purpose exists. | ✅ DEC-11 |
| OQ-12 | How is the candidate informed and how is their consent recorded (printed notice at desk, on-screen acknowledgement, signed form)? | Legal basis for photos/biometrics. | On-screen notice and a "notice given" tick by the TA. | ✅ DEC-21 |
| OQ-13 | How early may a candidate check in? What lateness threshold is flagged? When does an unarrived interview become a no-show — automatically after a timeout, or manually? | Check-in window, flags, no-show status. | Early window 60 min; lateness flag after 5 min; no-show flagged, not automatic. | ✅ DEC-22 |
| OQ-14 | Can a candidate who has no scheduled interview be checked in (walk-in/unscheduled)? Who may create that record? | Walk-in flow and data quality. | No: create/schedule first, then check in. | ✅ DEC-02 |

## D. Time and scheduling rules

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-15 | `IN` means "arrived at the office". The overrun alert uses the *scheduled* end, as the brief says. If a candidate arrives late or waits, should the interview time still run from the scheduled start (so a late arrival is overrun earlier) or from check-in? Do you also need a separate "interview started" marker? | Defines overrun and what "ongoing" means for extensions. | Keep the brief's behaviour: scheduled start + duration; no separate marker. | ✅ DEC-08 |
| OQ-16 | Extension details: (a) allowed after the scheduled end while still `IN`? (b) new end = previous end + 15 min, or now + 15 min when already overrun? (c) can an extension be reversed? (d) is a reason required? | Without (b), an interview 20 min over could be "extended" into the past. | (a) yes; (b) later of the two; (c) admin only; (d) optional. | ✅ DEC-09, DEC-23 |
| OQ-17 | What counts as an overlap (same interviewer / same candidate / same room)? Should the system warn or block? Are panels or parallel interviews legitimate? | Validation rules. | Interviewer and candidate overlaps are warned, not blocked. | ✅ DEC-16 |
| OQ-18 | Cancel and reschedule rules: who may do them? After check-in? Is a reschedule a new linked record (my proposal) or an edit? How should the dashboard show cancelled and rescheduled interviews? How do you handle an interviewer running late while the candidate waits `IN`? Do candidates or interviewers get notified of changes by this system? | Status model and audit. | New linked record for reschedules; cancel only before check-in; "delay" as an audited time shift; no candidate-facing messages. | ✅ DEC-14 |
| OQ-19 | Candidates who are never checked out: only flag them, or auto-check-out at a set time? Who can correct a mistaken check-in/out? | Brief says manual check-out only, but stale `IN` records are likely. | Flag; no auto check-out; admin correction. | ✅ DEC-24 |
| OQ-20 | Office time zone, working hours (for availability and "end of day"), and how the date rolls over (midnight or cut-off hour). | Default day, day-end flagging, availability target. | A single zone, e.g. Asia/Kolkata, if that is your location — please confirm. | ✅ DEC-12 |

## E. Notifications

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-21 | Which channel(s) should the alert use: email, Microsoft Teams / Slack / Google Chat, browser push, SMS/WhatsApp? Which do you already have (SMTP server, webhook, bot)? | Drives infrastructure and cost; browser push alone fails when no browser is running. | One reliable server-sent channel (email or chat webhook) in the first release; push as an addition. | ✅ DEC-04 |
| OQ-22 | Who receives the alert: the assigned TA member, the whole TA group, the interviewer too? Escalation if nobody reacts? | Recipient logic. | Assigned TA + shared TA channel as fallback. | ✅ DEC-04 |
| OQ-23 | Do you want a pre-expiry reminder (e.g. 5 min before) and repeat alerts while overrun (e.g. every 10 min)? | Alert volume and complexity. | Not in the first release. | ✅ DEC-25 |
| OQ-24 | How fast must the alert arrive (seconds, 1 minute, 5 minutes)? | Worker polling interval and cost. | Within 1 minute. | G2 |

## F. Privacy and compliance

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-25 | Which jurisdiction(s) and regulations apply (e.g. India's DPDP Act, GDPR if candidates are in the EU)? Has legal or a DPO reviewed photo/biometric use? Is there a company privacy policy to follow? | Biometric data has strict rules. | Please engage your legal/privacy team before Phase 5 if photo matching is included. | ⏳ DEC-17: baseline now, legal review before G4 |
| OQ-26 | Retention periods for: visit history, candidate records, photos, audit logs, notification logs. | Purge jobs, storage, backups. | Visit history 2 years, photos 0–30 days, audit 3 years — placeholders only; I need your policy. | ✅ DEC-10, DEC-26 |
| OQ-27 | How are candidate access/erasure requests received and handled? | Anonymisation design. | Admin-run procedure. | G2 |
| OQ-28 | Who may see photos (all TA, admins only, nobody after check-in)? | Access control. | TA at check-in; admins after. | G2 |

## G. Non-functional, operations and delivery

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-29 | Do the proposed performance, availability and reliability targets in `requirements.md` (NFR section) fit? | Verification targets. | Accept as proposed or correct them. | G2 |
| OQ-30 | Where will this run (your cloud account — which provider, on-premises, a VM)? Is HTTPS/TLS available for an internal URL? | Camera needs HTTPS; hosting choice drives Phases 5 and 10. | HTTPS is required for the camera. | ⏳ DEC-18: undecided (G2) |
| OQ-31 | Devices and browsers: what do TA members use at the desk and at reception (desktop with webcam, tablet, phone)? | Responsive design, camera support. | Latest Chrome/Edge/Safari/Firefox. ✅ DEC-35 |
| OQ-32 | Accessibility standard and language(s)? | UI requirements and testing. | WCAG 2.1 AA; English only. ✅ DEC-36 |
| OQ-33 | Do you need reports or exports (CSV, per-interviewer statistics, overrun reports)? | Scope. | CSV export of history only. | ✅ DEC-27 |
| OQ-34 | Backup targets (how much data loss and downtime is acceptable) and any tamper-evidence requirement for the audit log? | DevOps and audit design. | RPO 24 h, RTO 4 h; append-only table. | G2 |
| OQ-35 | Do you have technology constraints or preferences: team skills (languages/frameworks), approved cloud services, database standard? | Phase 5 recommendation should fit your team. | I will propose options with trade-offs in Phase 5. | ✅ DEC-28 |
| OQ-36 | What must be in the first release (MVP) and what can follow — e.g. photo identification, integrations, exports? Is there a target date? | Keeps scope realistic; photo matching is the largest risk. | Core flow first: dashboard, manual check-in, extend, check-out, server-side alerts, history, audit; photo features after. | ✅ DEC-13 |

## H. Raised by your answers

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-37 | With one check-in per interview (DEC-15), a candidate on back-to-back rounds must be checked out of round 1 before round 2. Do you want a one-click "move to next interview" (checks out round 1 and checks in round 2 at the same moment), or is manual check-out then check-in fine? | Avoids stale `IN` records and extra clicks between rounds. | Manual check-out then check-in, plus a one-click shortcut only if you ask for it. | ✅ DEC-19 |
| OQ-38 | With one role (DEC-07) and local accounts (DEC-06): who creates and deactivates accounts and resets passwords? Do you accept that every TA user can merge duplicates, correct check-in/out, delete photos, erase candidate data and view the audit log? | No separation of duties. There is no admin, and no email to reset passwords. | (a) any TA user manages accounts; (b) a named operator (outside the app, by command line) manages accounts and privacy deletions, other actions stay with all TA users; (c) reconsider a second "admin" role. I suggest (b). | ✅ DEC-20 |
| OQ-39 | Password rules and extra protection for local accounts: minimum length, lockout threshold, MFA (e.g. authenticator app) or not, session length. | Sign-in is the only control in front of candidate data. | At least 12 characters, lockout after 5 failures for 15 minutes, 12-hour session, authenticator-app MFA considered for the first release. | ✅ DEC-29 |

## I. Raised in Phase 4 (process)

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-40 | Where will the code live: which Git host (GitHub, GitLab, Azure DevOps, other) and which CI service? Should I run `git init` in this folder now? | Branch protection, pull requests and automated checks in `process/git-workflow.md` depend on it. | Use whatever your organisation already uses; initialise Git locally now so the documents are versioned. | ◐ DEC-30: local Git done; host and CI open (G2) |
| OQ-41 | Who reviews code and documents besides me? Can a second person do the G5 code reviews? | The brief asks for code reviews; a review by the same author is weaker. | A named human reviewer for G4 and G5; my self-review only as a first pass. ✅ DEC-37 |
| OQ-42 | Besides you, who must sign off specific gates: legal or privacy (G4), security, DevOps (G7), business UAT users? | Avoids surprises at later gates. | Legal at G4 for photo storage; DevOps at G2 and G7; two TA members for UAT. ✅ DEC-38 |

## J. Raised in Phase 5 (design)

| ID | Question | Why it matters | Options / suggestion | Blocks |
|---|---|---|---|---|
| OQ-43 | Who should be the default "assigned TA" on a new interview (RV-10, DD-07)? | Alerts go to the assigned TA, or to every subscriber when nobody is assigned; with no default most alerts would go to everyone. | The user who creates the interview, pre-filled and changeable or clearable in the form. | ✅ DEC-31 |
| OQ-44 | If the assigned TA has no active push subscription (never enabled, expired, signed out), should the alert fall back to every subscribed TA user? | BR-N-03 says only "assigned TA"; without a fallback that alert is recorded as "no subscribers" and is seen only when someone opens the dashboard. | Yes, fall back to everyone, and show the alert as "sent to all (assigned TA unreachable)". | ✅ DEC-32 |
| OQ-45 | A candidate arrives after the scheduled end (flagged late) and is checked in. By BR-N-01 they are overrun at once and an alert fires within seconds. Keep that, or alert only when the candidate was already IN when the end passed (RV-ARCH-04)? | The literal rule sends an alert saying "20 minutes over" about someone who has just arrived. | Alert only if the candidate was checked in before the effective end; late arrivals still show the late flag and the on-screen highlight. | ✅ DEC-33 |

## Decisions already made

| Decision | Source |
|---|---|
| Treat the project as greenfield. | You, Phase 1 |
| Phase-by-phase execution with approval gates; no code until approval. | Brief |
| No subagents. | Brief |
