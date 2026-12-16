# CAND — Candidate Management: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../database-design.md](../../database-design.md) · [../../api-specification.md](../../api-specification.md) · ADR-0002 |

> Single home for CAND's tables, operations and endpoints.

## 1. Overview and boundaries
CAND owns `candidate`. No other module writes to it. CAND never calls INT, VIS or CHK; for the two things it needs from them during a merge it defines a **port** (§6).

## 2. Data
`candidate`: `id uuid`, `full_name text` (1–200), `email text null`, `email_norm text null` (lower-case, trimmed), `phone text null` (as entered, trimmed), `phone_e164 text null`, `merged_into_id uuid null`, `anonymised_at timestamptz null`, `created_by uuid`, `created_at`, `updated_at`, `version int`.

Constraints and indexes as database-design §3 and §4: check for at least one contact (unless anonymised), indexes on `email_norm`, `phone_e164`, and a GIN trigram index on `lower(full_name)`. Added: `CHECK (merged_into_id IS NULL OR merged_into_id <> id)`.

## 3. Normalisation (pure functions)
- `normaliseEmail(s)`: trim, lower-case; must match a conservative email pattern (one `@`, a dot in the domain, no spaces).
- `normalisePhone(s, defaultCountry)`: strip spaces, dashes, brackets; parse with libphonenumber-js using default country from SET (India); must be a possible number; result E.164, e.g. `+919876543210`. Unparseable input → field error `phone_invalid`.
- `nameKey(s)`: Unicode NFKC, lower-case, collapse whitespace, for similarity.

## 4. Operations
| Operation | Behaviour |
|---|---|
| `create(tx, input, confirm)` | Validate and normalise; `findDuplicates`; if any and `possible_duplicate_candidate` not in `confirm` → `confirmation_required`; insert; audit `candidate.created`. |
| `update(tx, id, patch, version)` | Optimistic lock on `version`; re-check duplicates only if email or phone changed; audit with changed fields only. Merged and anonymised records are read-only. |
| `get(id)` / `getMany(ids)` | Returns records including merged ones (so old references resolve), with `mergedInto` and `anonymised` flags; for anonymised records the name is "Erased candidate". |
| `search(text, limit=20)` | See §5. |
| `findDuplicates(input, excludeId?)` | Returns `{ record, reason }` where reason is `same_email`, `same_phone` or `similar_name` (similarity ≥ 0.8, only when neither contact matched). Excludes merged and anonymised. |
| `merge(tx, fromId, intoId, reason)` | See §6. |
| `anonymise(tx, id)` | Sets `full_name` to a placeholder, clears email and phone fields, sets `anonymised_at`; audits `candidate.erased` (operator erasure, PRIV). |
| `purgeUnreferenced(cutoff)` | Called by PRIV after INT has purged old interviews: deletes (or anonymises when still referenced) candidates with no interview newer than the cutoff (BR-P-03). |

## 5. Search
- Input trimmed; empty or under 2 characters returns an empty result with a hint.
- Contains `@` → `email_norm LIKE lower(text) || '%'` or contains match when 4 or more characters.
- Digits make up at least 4 characters and ≥ 60 % of the text → compare with the digits of `phone_e164` (suffix or contains), so "9876543210" finds `+919876543210`.
- Otherwise name: trigram similarity and `ILIKE '%text%'`, ordered by (starts-with first, then similarity, then name).
- Result item: `{ id, name, emailMasked, phoneMasked }` for lists; full contact fields only from `get` (reduces what the check-in screen shows when the TA does not need it). Masking shows the first character of the local part and the last 3 digits.

## 6. Merge and the reference port
`CandidateReferenceHandler` is an interface defined in `modules/cand/index.ts`:

```ts
interface CandidateReferenceHandler {
  hasOpenVisit(tx, candidateId): Promise<boolean>;      // VIS
  repoint(tx, fromId, intoId): Promise<{ moved: number }>; // INT (interviews), VIS (visits)
}
```

INT and VIS implement it and register themselves in the composition root at start-up. CAND calls all registered handlers; it never imports INT or VIS. This keeps the dependency direction (architecture §3) while allowing the one upward question merge needs.

`merge`: lock both candidate rows in id order → reject if equal, if either is already merged or anonymised, or if any handler reports an open visit (`candidate_has_open_visit`, EC-DUP-06) → each handler re-points its rows → set `merged_into_id` on the duplicate → audit `candidate.merged` with both ids, counts and the reason → commit. Interviews and visits keep their ids; only the candidate reference changes. Audit rows are not rewritten (they stay attached to the old id, and the history screen follows `merged_into_id`).

## 7. API
As api-specification §6 (CAND). Details:

| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `GET /candidates?q=` | `q` ≥ 2 characters | `items[]` (masked), at most 20 | 422 for short `q` |
| `POST /candidates` | `fullName`, `email?`, `phone?`, `confirm?` | 201 candidate; or 409 `confirmation_required` with `warnings[{code:"possible_duplicate_candidate", matches:[{id,name,reason}]}]` | 422 `validation_failed` (field errors incl. `phone_invalid`, `contact_required`) |
| `GET /candidates/{id}` | | full record, `mergedInto?`, upcoming and past interviews summary through INT | 404 |
| `PATCH /candidates/{id}` | fields + `version` | updated record | 409 `version_conflict`, 422 |
| `POST /candidates/{id}/merge` | `intoId`, `reason` | survivor record, counts moved | 409 `candidate_has_open_visit`, 422 |

## 8. Events
`candidate.merged { fromId, intoId }` (wake-up for DASH only). No other module depends on it for correctness.

## 9. Errors, security, performance
Validation errors name the field. Contact details are returned only to signed-in users and never logged. Search uses the indexes in §2; at about 75 000 candidates it is an index scan returning at most 20 rows (target ≤ 200 ms). The duplicate check on create is three indexed lookups.

## 10. Alternatives considered
Merge by SQL across tables (rejected: breaks ownership); one combined "first name / last name" model (rejected: names vary too much; a single name field is validated by length only, EC-DUP-08); storing phones only as typed (rejected: cannot match across formats).
