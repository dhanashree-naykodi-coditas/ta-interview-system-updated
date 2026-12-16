# Privacy requests: operator runbook

| | |
|---|---|
| Phase | 8 (T-PRIV-07); to be finished with the organisation's own procedure in Phase 10 |
| Status | Draft v0.1 |
| Related | [../modules/PRIV/design.md](../modules/PRIV/design.md) · [../requirements/open-questions.md](../requirements/open-questions.md) (OQ-27, OQ-28, DEC-42) |

Erasure and access requests are handled by the named operator with the command-line tool. They are not available in the web app or the API (DEC-42). The commands run on a machine that has `DATABASE_URL` and `DATABASE_URL_RETENTION` set. Each run asks for your name and is recorded in the audit log.

## 1. Before you act (organisation to fill in)
- **Who may ask:** the candidate, or someone they authorised. How identity is checked: _to be set by the organisation_.
- **How long you have to act:** _to be set by the organisation (OQ-27)_.
- **Keep the request reference.** It goes in `--reason`. Do not put the candidate's name, email or phone in the reason: it is stored in the audit log and is not scrubbed.

## 2. Find the candidate id
Open the candidate's page in the web app. The id is the last part of the address (`/candidates/<id>`).

## 3. Access request: what is held
```powershell
node dist/cli.js candidate export --id <id>
```
Prints JSON to the terminal: the candidate, each interview (times, interviewer, status, round, location, notes), each visit (check-in, check-out, late minutes) and whether a photo exists. **It prints personal data on purpose.** Send it to the requester by the channel the organisation approves, then clear the terminal history. Photo bytes are never printed (see section 5 for photo access).

## 4. Erasure request
1. Check the candidate is not IN. The command refuses while they are (`candidate_has_open_visit`).
2. Preview, which changes nothing:
   ```powershell
   node dist/cli.js candidate erase --id <id> --reason "Request <reference>" --dry-run yes
   ```
3. Run it:
   ```powershell
   node dist/cli.js candidate erase --id <id> --reason "Request <reference>"
   ```
It clears the name, email and phone (the record stays so history keeps its shape), clears interview notes, deletes photos, replaces personal values in the audit trail with a marker, and does the same for any record merged into this candidate. It writes one `candidate.erased` entry naming you and the reason, with counts only. If it stops half way, run it again: the audit scrub is repeatable.

## 5. Photo access
There is no command to print a photo. A photo exists only for 7 days after check-in (default). If a request needs it inside that time, ask the application owner; otherwise it has already been deleted.

## 6. What this does not reach
- **Backups:** old backups still hold the data until they age out under the backup policy (EC-PRV-03). Production backup and retention are not decided yet (DEC-49); record the policy here before go-live.
- **Logs:** application logs hold ids and counts, not names or contacts.
- **Copies outside the system:** exports you sent, screenshots, email.

## 7. Retention job
Runs daily after `retention_run_hour` (default 02:00 office time). Preview or run it by hand:
```powershell
node dist/cli.js retention run --dry-run yes
node dist/cli.js retention run
```
If `DATABASE_URL_RETENTION` is not set, the worker logs `retention.disabled` and nothing is removed.
