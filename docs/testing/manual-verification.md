# Manual verification checklist

| | |
|---|---|
| Phase | 9 (written), run before G6 and again on staging before G7 |
| Status | Draft v0.1: **no check below has been run yet** |
| Related | [../testing-strategy.md](../testing-strategy.md) · [phase9-review.md](phase9-review.md) · [uat-scripts.md](uat-scripts.md) |

These are the checks automation cannot do: real browsers, a real camera, real push delivery, and processes being stopped. Fill in **Result** (Pass, Fail, or the defect reference), **Who**, **Browser and version** and **Date** as you go. A Fail becomes a defect with a severity from [testing-strategy.md §5](../testing-strategy.md).

## Setup (once)

```powershell
npm run db:up
npm run build
npm run cli --workspace apps/api -- vapid generate
```
Put the printed `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and a `VAPID_SUBJECT=mailto:...` line in your own untracked `.env` (never in `.env.example` or the repository). Then, in two terminals from the repository root:
```powershell
npm run start --workspace apps/api
npm run start:worker --workspace apps/api
```
Create two TA accounts (the tool shows each one-time password once):
```powershell
npm run cli --workspace apps/api -- user create --username ta.one --name "TA One"
npm run cli --workspace apps/api -- user create --username ta.two --name "TA Two"
```
Open `http://localhost:3000` (localhost counts as a secure origin, so camera and push work without HTTPS). Use made-up candidate names and `@example.test` addresses only.

> Partly covered by the Chromium specs in `e2e/day.spec.ts` (fake camera, no real hardware): MV-10, MV-11 and the screen checks in section C for Chromium only. Run them by hand on the browsers the TA team actually uses.

## A. Push alerts (the key requirement: alerts with the dashboard closed)

| ID | Check | Steps | Expected | Req. | Result | Who | Browser | Date |
|---|---|---|---|---|---|---|---|---|
| MV-01 | Turn alerts on | Sign in as ta.one, open Alerts, press enable, allow the prompt, press "Send a test notification" | A system notification appears; the screen lists this browser | FR-NOT-11, FR-NOT-13 | | | | |
| MV-02 | Overrun alert, dashboard open | Book a 5-minute interview for ta.one, check in, wait past the end | Banner on the dashboard and a system notification within 60 s of the end | FR-NOT-01, NFR-REL-01 | | | | |
| MV-03 | **Overrun alert, dashboard tab closed** | As MV-02, but close the tab (leave the browser running) before the end | System notification arrives; clicking it opens the app on the interview | FR-NOT-02, FR-NOT-04, X-05 | | | | |
| MV-04 | Browser fully closed | As MV-03, but quit the browser entirely | Record what happens. **Expected limit (RV-01):** no push arrives; the missed-alert banner shows it on the next sign-in | FR-NOT-12 | | | | |
| MV-05 | Extension moves the alert | Check in a 5-minute interview, extend once, wait past the original end | No alert at the original end; one alert 15 minutes later (shorten by using a fresh interview if needed) | FR-EXT-06, FR-NOT-08 | | | | |
| MV-06 | Fallback recipient | Book an interview assigned to ta.two, who has not turned alerts on, with ta.one subscribed | ta.one receives the alert | BR-N-03, X-04 | | | | |
| MV-07 | Chrome, Edge, Firefox | Repeat MV-01 to MV-03 in each browser the TA team actually uses | Same result in each | NFR-USE-03 | | | | |
| MV-08 | Acknowledge | Press the acknowledge link in the notification or the banner | Alert disappears for everyone | FR-NOT-12 | | | | |

## B. Check-in and the camera

| ID | Check | Steps | Expected | Req. | Result | Who | Browser | Date |
|---|---|---|---|---|---|---|---|---|
| MV-10 | Check in with no photo | Check in an Expected candidate from the dashboard; never touch the camera | Visit starts; nothing asks for a photo | FR-CHK-05 | | | | |
| MV-11 | Camera capture | Choose "Take a photo", allow the camera, capture, pick the candidate from search, confirm | Photo shown beside the candidate while choosing; check-in recorded; photo kept with the visit | FR-CHK-03, FR-CHK-04 | | | | |
| MV-12 | Camera denied | Block camera permission, then try to take a photo | Clear message; manual search still works; check-in succeeds | FR-CHK-06 | | | | |
| MV-13 | No camera / camera in use | Unplug the webcam, or open it in another app | Same as MV-12 | FR-CHK-06 | | | | |
| MV-14 | Nobody matches | Capture a photo, then search a name that does not exist | Retake, search again, or check in without a photo | FR-CHK-07 | | | | |
| MV-15 | Photo upload fails | Capture a photo, then stop the API before confirming; restart; confirm again | The check-in is not lost or duplicated | FR-CHK-08, X-09 | | | | |
| MV-16 | Photo is private | Open `/api/v1/visits/<id>/photo` while signed out | 401, no image | FR-PRIV-02 | | | | |

## C. Dashboard in a real browser

| ID | Check | Steps | Expected | Req. | Result | Who | Browser | Date |
|---|---|---|---|---|---|---|---|---|
| MV-20 | Day view | Open today with a mix of Expected, IN, OUT | Columns as FR-DASH-02; counts match the rows | FR-DASH-01 to 03, 07 | | | | |
| MV-21 | Overrun highlight | Leave a candidate IN past the end | Row is clearly marked by more than colour; minutes over shown | FR-DASH-05, FR-DASH-06 | | | | |
| MV-22 | Filters | Change date, interviewer, status; reload the page | Filters combine and survive the reload | FR-DASH-04 | | | | |
| MV-23 | Auto refresh | In a second browser, check someone in | First dashboard updates without a reload and shows "last updated" | FR-DASH-08 | | | | |
| MV-24 | Phone and tablet widths | Resize to 375 and 768 px, or use a phone | No sideways scrolling; actions reachable | FR-DASH-10 | | | | |
| MV-25 | Keyboard only | Do a check-in, an extension and a check-out without the mouse | Every control reachable; focus visible; dialogs trap and return focus | NFR-USE-02 | | | | |
| MV-26 | Screen reader | NVDA with Firefox: dashboard, check-in dialog, alert banner | Status, errors and alerts are announced | NFR-USE-02 | | | | |
| MV-27 | Idle sign-out | Sit idle 55 minutes | Warning appears, "stay signed in" works; ignoring it signs out and keeps unsent form text | FR-AUTH-03, X-09 | | | | |

## D. Failure and recovery (staging; local is fine for a first pass)

| ID | Check | Steps | Expected | Req. | Result | Who | Date |
|---|---|---|---|---|---|---|---|
| MV-30 | Database stops | `npm run db:down` while the dashboard is open, then `npm run db:up` | Banner says the connection is lost; no half-saved actions; recovers without reloading the page; `/readyz` is 503 then 200 | X-10, NFR-REL-02 | | | |
| MV-31 | Worker killed | Stop the worker while an interview is IN and past its end; restart it | The alert is sent once after restart, not twice | X-04, FR-NOT-03 | | | |
| MV-32 | Two workers | Start a second worker | Still exactly one alert per interview end | FR-NOT-03 | | | |
| MV-33 | Network cut during an action | In browser dev tools set "Offline", press Extend, restore the network | Message says it did not go through; pressing again creates one extension | FR-EXT-04, X-09 | | | |
| MV-34 | Restore from backup | Follow [local-backup.md](../devops/local-backup.md): back up, delete a candidate row in a scratch copy, restore | Data back; app starts | NFR-REC-01 | | | |

## E. Privacy tools

| ID | Check | Steps | Expected | Req. | Result | Who | Date |
|---|---|---|---|---|---|---|---|
| MV-40 | Export and erase from the real CLI | Follow [privacy-runbook.md](../devops/privacy-runbook.md) on a made-up candidate: export, dry run, erase, export again | Export shows data; erase counts match the dry run; second export shows no name, email, phone or notes; the audit log shows one `candidate.erased` entry with no personal values | FR-PRIV-04, X-07 | | | |
| MV-41 | Retention by hand | `retention run --dry-run yes`, then run it, with `DATABASE_URL_RETENTION` set | Counts printed; open visits and recent data untouched | FR-PRIV-03 | | | |
