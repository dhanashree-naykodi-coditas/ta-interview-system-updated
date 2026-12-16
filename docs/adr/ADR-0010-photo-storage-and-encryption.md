# ADR-0010: Encrypted photos stored in PostgreSQL for seven days

| | |
|---|---|
| Status | Accepted (gate G2, 2026-12-15) |
| Date | 2026-12-15 |
| Gate | G2 |
| Related | DD-05, DEC-05, DEC-10, DEC-11, DEC-17, DEC-21, FR-CHK-10, FR-PRIV-02, BR-P-01, BR-P-02, OQ-25, OQ-28, [security-design.md](../security-design.md) §6 |

## Context

A photo is optional, taken only after a notice, kept 7 days, and used only to help the TA pick the candidate. There is no automatic matching. Hosting is undecided, so storage must work anywhere. Photos must not be reachable by guessable or shareable URLs and must be encrypted at rest. Volume is at most about 200 photos a day.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **Application-encrypted bytes in a dedicated PostgreSQL table, with `expires_at`** | No extra infrastructure; transactional with the visit; backed up and restored with the data; purge is a delete; works on any host | Larger database and backups (about 140 MB at most); backups hold photos until they age out |
| S3-compatible object store | Scales, lifecycle rules, signed URLs | A new service and credentials on an undecided platform; deletion not transactional with the database |
| Local file system volume | Simple | Tied to one host; not shared between instances; separate backup path |
| Do not store (show once, discard) | Least privacy risk | You chose 7-day storage (DEC-11); no later review |

## Decision

- Photos live in table `photo` (one per visit): `ciphertext`, `nonce`, `key_id`, `size_bytes`, `expires_at`.
- Encrypted in the application with **AES-256-GCM** (fresh 96-bit nonce per photo; the visit id as authenticated data), key from the secret store, identified by `key_id`.
- Uploaded as a separate request after check-in; accepted only when the visit has `notice_shown`; JPEG only, ≤ 1 MB, resized in the browser (long side 640 px).
- Served by an authenticated endpoint with `Cache-Control: no-store`; every view is audited. No public, signed or guessable URL exists.
- Deleted by the worker at `expires_at`; the operator can delete earlier. Audit of the capture and deletion is kept (without the image).

## Consequences

- A database dump or backup does not expose images without the key.
- Key rotation is cheap: new photos use the new key id; old ones age out within 7 days.
- Any move to object storage later changes only the CHK module's photo store.
- Legal sufficiency of notice-plus-tick and of 7-day retention is not settled (DEC-17); gate G4 cannot pass without that review.

## Review trigger

A change of retention period, a decision for object storage on the chosen host, or the legal review outcome.
