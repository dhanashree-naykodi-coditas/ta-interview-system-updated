# Project Overview — TA Interview Management System

> **Superseded in parts (2026-12-15).** Section 7 ("Gaps carried into Phase 2") is answered in `docs/requirements/open-questions.md` (decision log DEC-01 to DEC-27). This file is kept as the Phase 1 snapshot.

| | |
|---|---|
| Phase | 1 — Project Discovery & Codebase Analysis |
| Status | Draft for review (Gate G1 is not yet open; it opens after Phase 2) |
| Related | [codebase-analysis.md](codebase-analysis.md), [technical-constraints.md](technical-constraints.md) |

## 1. Purpose

Talent Acquisition (TA) team members need one place to manage candidates who physically visit the office for interviews: who is expected today, who has arrived, who is still in an interview, who has left, and whether an interview has overrun its slot. Today this is presumably handled informally (spreadsheet, chat, memory). *That is an assumption, not confirmed* — see Open Items.

The system replaces that with a small internal web application that gives TA a live day-wise view and a reliable, auditable record of every visit.

## 2. Users

| Role (from brief) | Needs |
|---|---|
| TA member | Sees the day's interviews, checks candidates in/out, extends interviews, receives overrun alerts. The only user type named in the brief. |
| Interviewer | Named on each interview record. Whether they use the system at all is **not stated**. |
| Candidate | Visits the office; photographed optionally. Does not use the system directly (assumed). |
| Admin / Reception / Security | **Not mentioned.** Roles and permissions are a Phase 2 question. |

## 3. Core capabilities (from the brief)

1. **Day-wise dashboard** — scheduled interviews with candidate name, email, phone, interviewer, date, time, duration, status (`Expected`, `IN`, `OUT`). Filters: date, interviewer, status. Interviews past their scheduled end but still `IN` are highlighted.
2. **Candidate check-in** — by manual search (name / email / phone) or optional camera photo with identification against existing records. Photo is **never mandatory**.
3. **Time tracking & notifications** — when the scheduled time ends and the candidate is still `IN`, notify the TA member. Must work with the dashboard closed, so it cannot depend on frontend timers.
4. **Time extension** — 15 minutes per extension, **maximum two** per candidate per interview, only while the interview is ongoing.
5. **Check-out & visit history** — manual check-out; actual check-in/out timestamps retained as visit history.

Cross-cutting: responsive UI; handling delayed / cancelled / rescheduled / overlapping interviews; edge cases (camera failure, unidentified candidate, duplicate records, network failure); application logs and audit history; security, privacy, performance, scalability, maintainability.

## 4. Non-negotiables stated by the brief

- Follow SDD; no code until the relevant specs and plan are approved by the user.
- Photo capture is never mandatory.
- Notifications must not rely solely on frontend timers.
- Extension cap of two × 15 minutes is enforced (server-side, concurrency-safe).
- No unnecessary services, dependencies or infrastructure; prefer simple, maintainable solutions.
- No subagents; work directly.
- Ask rather than assume on unclear business requirements; explain reasoning and alternatives for major technical decisions (ADRs).

## 5. Delivery approach

Thirteen phases, eight approval gates (G1–G8), as defined in the brief:

| Phases | Gate |
|---|---|
| 1–2 Discovery, Requirements | G1 Requirement approval |
| 3–5 Scope, doc structure, stack & architecture | G2 Architecture & technology approval |
| 6 Module specs | G3 Module specification approval |
| 6–7 Design & reviews | G4 Design & security review approval |
| 8 Implementation | G5 Code review & test completion |
| 9 Testing & integration | G6 Integration & QA approval |
| 10–11 DevOps, UAT | G7 UAT & release approval |
| 12–13 Production, maintenance | G8 Production deployment verification |

The mapping of phases to gates above is my reading of the brief; confirm or correct it.

## 6. Current state

The repository is **empty** (greenfield). There is no existing code, schema, convention or infrastructure to build on. Details in [codebase-analysis.md](codebase-analysis.md).

## 7. Gaps carried into Phase 2

These are things the brief does not answer and that materially affect requirements. They will be formalised in `open-questions.md`.

1. **Source of interview schedules** — manual entry in this system, import (CSV/ATS), or calendar integration? Without a source, the dashboard has nothing to show.
2. **Who are the users and how do they sign in** — company SSO or local accounts? Roles beyond TA?
3. **Notification channel(s)** — email, chat (Teams/Slack/Google Chat), browser push, SMS? Who receives them: the assigned TA member, all TA, the interviewer?
4. **"Identify candidate from photo"** — what does identification mean in practice (automated face matching vs. showing the photo next to candidate records for a human to confirm)? This is biometric processing with legal consequences.
5. **Candidate records** — do they already exist somewhere (ATS/HRMS), or does this system create them?
6. **Hosting and environment** — cloud provider, on-prem, or internal server; expected scale (interviews/day, number of TA users, offices).
7. **Retention and privacy** — how long to keep candidate data and photos; applicable regulation.
8. **Business-rule definitions** — time zone, working hours, what "overlapping" means, who may cancel/reschedule, whether extensions require reasons.

## 8. Glossary

| Term | Meaning (working definition) |
|---|---|
| Interview | A scheduled slot: candidate + interviewer + date + start time + duration. |
| Visit | A candidate's physical presence: actual check-in to check-out. One interview normally maps to one visit; the exact relationship is an open question. |
| Status `Expected` | Scheduled, not yet checked in. |
| Status `IN` | Checked in, not yet checked out. |
| Status `OUT` | Checked out. |
| Overrun | Current time is past scheduled end (including granted extensions) and status is still `IN`. |
| Extension | A 15-minute increase of the scheduled end; max 2 per candidate per interview. |
