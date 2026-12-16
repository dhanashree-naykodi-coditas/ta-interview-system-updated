# DASH — Dashboard: Specification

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
| FR-DASH-01 | Must | MS-DASH-01: default date is today in the office zone; a day runs from midnight to midnight office time (BR-T-06); an interview is listed on the day of its scheduled start. |
| FR-DASH-02 | Must | MS-DASH-02: columns and card fields as ui-design §5; rows are ordered by scheduled start, then candidate name. |
| FR-DASH-03 | Must | MS-DASH-03: derived status is `Expected`, `IN` or `OUT`; cancelled and rescheduled interviews are separate states shown in muted style with their reason or a link to the new slot, never counted as Expected (ADR-0005). The default status filter is **Active** (Expected, IN, OUT), so cancelled and rescheduled rows are hidden until the filter is set to All, Cancelled or Rescheduled (EC-SCH-02). Confirm the default at G3. |
| FR-DASH-04 | Must | MS-DASH-04: filters date, interviewer, status; state in the URL query; invalid values fall back to defaults with no error. |
| FR-DASH-05 | Must | MS-DASH-05: highlight = icon, the word "Overrun", a left border and a tint (ui-design §3); disappears when an extension moves the end into the future. |
| FR-DASH-06 | Should | MS-DASH-06: shows "12 min left" or "Over by 7 min", from server-computed minutes and the server-time offset (TIME design §4). |
| FR-DASH-07 | Should | MS-DASH-07: summary counts for the selected day and interviewer filter, independent of the status filter, so the numbers do not collapse when a status is chosen; clicking a count sets the status filter. Counts: Expected, IN, OUT, Overrun (a subset of IN). |
| FR-DASH-08 | Must | MS-DASH-08: polls every 10 s (SET) while the tab is visible, immediately on becoming visible again; "Last updated" always shown; banner after three failed polls (about 30 s) or any 5xx run; recovers by itself. Meets the proposed 15 s refresh target (AC-FR-DASH-08-1). |
| FR-DASH-09 | Must | MS-DASH-09: buttons come from the server's `actions` flags only: Expected shows Check in; IN shows Extend (if remaining) and Check out; OUT none. Interview-level actions (edit, cancel, reschedule, delay) are reached from the interview page. |
| FR-DASH-10 | Must | MS-DASH-10: table at 640 px and wider, cards below; no horizontal page scroll from 320 px; touch targets at least 44 px on phones. |
| FR-DASH-11 | Must | MS-DASH-11: states as ui-design §7; on a failed refresh the previous data stays but is marked as not current by the banner. |
| FR-NOT-09 | Should | MS-DASH-12: when a new overrun appears during polling, an in-app notice is shown (polite live region plus an assertive alert region only for overrun), the tab title gets a "(n) Overrun" prefix, and the row is highlighted. It supplements the push. |
| FR-NOT-12 | Must | MS-DASH-13: open (unacknowledged, unresolved) alerts are listed in a banner with the candidate, interviewer, time over and delivery state; "Acknowledge" and "Open interview" buttons; each row shows its own alert state: *Sent*, *Delivery failed*, *No one subscribed*, *Sent to all (assigned TA unreachable)*, *Acknowledged*. |

## 2. Requirements supported
FR-OUT-05 (stale-IN banner, computed by TIME), FR-CHK-01 (row action), FR-EXT-03 (remaining count display), FR-NOT-11 (a notice when this user has no active push subscription).

## 3. Business rules applied
BR-T-04, BR-T-06, BR-N-08 (alert state and missed-alert list), BR-C-04 (early and late indicators), BR-I-08.

## 4. Acceptance criteria
AC-FR-DASH-01-1, -02-1, -03-1, -04-1, -05-1, -05-2, -06-1, -07-1, -08-1, -08-2, -09-1, -10-1, -11-1, AC-FR-NOT-09-1, AC-FR-NOT-12-1.

## 5. Workflows
1. Open dashboard → one `GET /dashboard/day` → render rows, banners, summary.
2. Every 10 s → conditional GET → on 304 only "last updated" changes; on 200 rows update, changes are announced.
3. Row action → dialog (CHK, EXT, VIS) → success → immediate refresh.
4. Overrun appears → highlight, in-app notice, title badge; open alerts banner shows its state until acknowledged.
5. Poll failures → banner; recovery clears it.

## 6. Edge cases covered
EC-TIME-01, EC-TIME-03, EC-CON-03, EC-NET-01, EC-NET-03, EC-NET-06, EC-SCH-02, EC-SCH-04, EC-SCH-08, EC-CHK-06, EC-OUT-01, EC-NOT-13, EC-NOT-09.

## 7. Out of scope
Charts, reports, exports (VIS has history and CSV), push-style updates (polling chosen, ADR-0011).

## 8. Open questions
None. The default status filter (MS-DASH-03) is listed for confirmation at G3.
