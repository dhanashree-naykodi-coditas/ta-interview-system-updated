# DASH — Dashboard: Design

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 and at G4 on 2026-12-16 (design, UX and accessibility review) |
| Version | v0.1 |
| Gate | G4 |
| Related | [spec.md](spec.md) · [../../ui-design.md](../../ui-design.md) §3 to §7 · [../../architecture.md](../../architecture.md) §11 · ADR-0005 · ADR-0011 |

> Single home for the dashboard read model and endpoint.

## 1. Overview and boundaries
DASH owns no table and changes nothing. It sits at the top of the dependency order and composes the public read functions of other modules in one endpoint. It contains no business rule: statuses and flags come from TIME and VIS, actions from the same checks the write endpoints run.

## 2. Endpoint
`GET /dashboard/day?date=YYYY-MM-DD&interviewerId=&status=active|expected|in|out|cancelled|rescheduled|all`

Response:

```json
{
  "date": "2026-12-15",
  "serverNow": "2026-12-15T10:42:08Z",
  "zone": "Asia/Kolkata",
  "summary": { "expected": 8, "in": 3, "out": 11, "overrun": 1, "cancelled": 1, "rescheduled": 0 },
  "rows": [ { "...row shape in api-specification §6 (DASH)..." } ],
  "truncated": false,
  "banners": {
    "openAlerts": [ { "alertId": "…", "interviewId": "…", "candidateName": "…", "interviewer": "…", "minutesOver": 7, "state": "sent", "recipientMode": "fallback", "acknowledged": false } ],
    "stillInEarlierDay": [ { "interviewId": "…", "candidateName": "…", "start": "…", "hoursOpen": 26 } ],
    "myPushActive": true
  }
}
```

`ETag` is a hash of the body without `serverNow`; `If-None-Match` returns 304. Minutes fields are rounded to the minute, so a body changes at most once a minute without real changes. The poll request carries `X-Background-Poll: 1` (it does not extend the session, DEC-34).

Row additions to the baseline shape: `statusLabel`, `lateMinutes`, `early` (arrival more than the early threshold before start), `link` for rescheduled rows (`rescheduledTo`), and `actions` with `checkIn`, `extend`, `checkOut`, `cancel`, `reschedule`, `delay`, `correct`.

## 3. Read model (one request, six reads)
1. `range = dayRange(date, zone)`.
2. `INT.listForDay(range, { interviewerId })` → interviews of the day (all stored statuses).
3. `CAND.getMany(candidateIds)` → name, email, phone.
4. `TIME.timeFacts(interviewIds)` → state, overrun, minutes, late, no-check-in, with the single `serverNow` (it reads VIS internally).
5. `EXT.usedFor(interviewIds)` → used and remaining.
6. `NOT.alertStatesFor(interviewIds)`, `NOT.listOpenAlerts()`, `TIME.staleOpenVisits(now)`, `NOT.listMine(user)` → alert states and banners.

Then in code: derive display status (cancelled, rescheduled from the stored status; Expected, IN, OUT from the facts), apply the status filter, compute `actions`, order by start then name, cap at 500 rows (`truncated: true`; the expected volume is at most 200 a day). Summary counts are computed before the status filter and after the interviewer filter.

`actions` rules (server-side, mirroring the write endpoints): `checkIn` = stored `scheduled` and Expected; `extend` = IN and extensions used < 2; `checkOut` = IN; `cancel` = stored `scheduled` and no visit; `reschedule` = same; `delay` = IN; `correct` = has a non-voided visit. A write endpoint still re-validates everything.

## 4. Browser design
- **Data layer:** TanStack Query with `refetchInterval` = `dashboard_poll_seconds` (from `/settings/public`) plus random jitter of up to 2 s, paused when `document.visibilityState` is hidden, immediate refetch on visible; ETag handled by the browser cache. Failure counter: three consecutive failures or any 5xx show the "Not updating since HH:MM. Retrying…" banner; the next success hides it. Previous data stays on screen (marked stale by the banner).
- **Change announcements:** the client diffs the previous and new rows by `interviewId` and writes short messages ("Priya checked in", "Over time: Ravi with Meera") into a polite live region; a new overrun also appears in an assertive alert region once per interview. No focus is moved.
- **Title badge:** `document.title` becomes "(2) Overrun – TA Interviews" while overruns exist.
- **Countdown:** computed from `effectiveEnd` and the server offset (TIME design §4); replaced at each poll.
- **URL state:** `?date=&interviewer=&status=`; changing a filter pushes history state; invalid values are ignored.
- **Layout:** table at ≥ 640 px, cards below; the filters collapse into a "Filters" disclosure on phones; sticky header row on desktop; actions are real buttons with text labels.
- **Alert banner:** lists open alerts; "Acknowledge" calls `POST /alerts/{id}/acknowledge`; "Open interview" scrolls to the row, or navigates to its day.
- **Push notice:** if `myPushActive` is false, an info banner links to Notification settings (dismissible per session).
- **Actions:** open the shared dialogs (check-in, extend, check-out). After success the query is invalidated and refetched at once. A 409 from any action refetches the day and shows the server's message.

## 5. Errors and states
As ui-design §7. A 401 opens the sign-in dialog and keeps filters; a 5xx shows the banner and keeps data; an empty day shows the empty message with a link to schedule an interview; the loading skeleton appears after 300 ms.

## 6. Security and privacy
Rows include email and phone because the brief requires them (FR-DASH-02); the response is `Cache-Control: private, no-cache`, session-only, never logged. Photos never appear on the dashboard (EC-PRV-05). Push notification text is separate and minimal (BR-N-06).

## 7. Performance
Six indexed reads for at most 200 interviews; target p95 ≤ 400 ms (NFR-PERF-01, proposed). The 10-second poll at 20 simultaneous users is about 2 requests a second; 304 responses skip body generation work only partly (the reads still run), which is acceptable at this volume. If profiling later shows a problem, a short server-side cache keyed by day (2 s) is the first remedy.

## 8. Alternatives considered
Server-sent events or WebSockets (ADR-0011: polling is simpler, proxy-safe and enough for a 15 s target); client-side status derivation (rejected: duplicates rules); computing actions in the browser (rejected for the same reason).
