# PRIV — Privacy & Retention: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-PRIV-01 | Photos purged by age and visit state | AC-FR-PRIV-03-1, EC-PRV-02 | integration (fake clock) | Photo 8 days old on a closed visit; photo 8 days old on a visit still IN; run | First deleted and audited; second untouched |
| TC-PRIV-02 | Run schedule, lock and record | AC-FR-PRIV-03-2 | integration | Tick before and after the run hour; two workers at once; run twice in a day | One run per day; the second worker skips by lock; `retention_run` row with counts and `retention.run` audited |
| TC-PRIV-03 | History, audit and logs past the window | AC-FR-PRIV-03-2 | integration | Data older and newer than 365 days in every table; run | Older interviews with extensions, alerts, deliveries, corrections and visits removed; newer kept; audit older than a year removed; no foreign-key errors or orphans |
| TC-PRIV-04 | Candidate records | AC-FR-PRIV-03-2 | integration | Candidates with and without recent interviews and a never-scheduled recent candidate | Those with no interview left and created before the cutoff removed; others kept |
| TC-PRIV-05 | Batching and partial runs | AC-FR-PRIV-03-2 | integration | 5 000 old interviews with a small time budget | Processed in batches; run marked `partial`; next run continues; no long lock held |
| TC-PRIV-06 | Role boundaries | AC-FR-PRIV-03-2, FR-AUD-02 | database | Application role tries to delete audit rows; retention role tries to read candidate contact columns | Both denied; retention role can do only its grants |
| TC-PRIV-07 | Erasure | AC-FR-PRIV-04-1, EC-PRV-01 | integration | Erase a candidate with interviews, visits, a photo, notes, audit entries and a merged duplicate | Name, contacts, notes, photos and personal audit values gone; visit times and durations remain; duplicate anonymised too; `candidate.erased` audited without personal data |
| TC-PRIV-08 | Erasure refused or dry run | AC-FR-PRIV-04-1 | integration | Candidate with an open visit; `--dry-run` | Refused with a clear message; dry run prints counts and changes nothing |
| TC-PRIV-09 | Access export | AC-FR-PRIV-04-1 | integration | Export a candidate | JSON of the documented fields, no photo bytes, operator action audited |
| TC-PRIV-10 | Failure isolation and monitoring | FR-PRIV-03 | integration | Make the photo step fail | Later steps still run; run is `partial` with an error code; "last ok run" signal turns stale after 36 h |
| TC-PRIV-11 | Runbook review | AC-FR-PRIV-04-1, EC-PRV-03 | document review (G4) | Read the runbook against the commands and the backup policy | Steps match the tool; backup ageing stated; reviewer is the user (DEC-37, DEC-38) |

## Coverage check
All three acceptance criteria and EC-PRV-01 to 03 are covered. Legal sufficiency of the periods and the photo basis is a review item at G4 (OQ-25), not a test.
