# UAT scripts

| | |
|---|---|
| Phase | 9 (written), run in Phase 11 on staging with TA staff |
| Status | Draft v0.1: nothing here has been run by a TA user yet |
| Related | [manual-verification.md](manual-verification.md) · [../testing-strategy.md](../testing-strategy.md) · [../requirements/acceptance-criteria.md](../requirements/acceptance-criteria.md) |

Written for the TA people who will use the system. Each script is plain steps and what you should see. Use made-up candidates. Sign-off is by the named testers and the owner (DEC-38 allows one signature; at least two TA members running the scripts is recommended). Mark each step Pass or Fail; any Fail gets a note.

| Script | What it covers | Scenarios | Requirements |
|---|---|---|---|
| UAT-01 | A normal interview day | X-01 | FR-DASH-01 to 03, FR-CHK-01 to 05, FR-OUT-01, FR-HIST-01 |
| UAT-02 | Late, early and cancelled | X-03 | FR-INT-04, FR-INT-05, FR-INT-07, FR-CHK-11 |
| UAT-03 | An interview that runs long | X-01, X-04 | FR-EXT-01 to 03, FR-NOT-01, FR-DASH-05 |
| UAT-04 | Two TAs, one candidate | X-02 | FR-EXT-04, FR-CHK-09 |
| UAT-05 | Photo check-in and its problems | | FR-CHK-03 to 07, FR-PRIV-01 |
| UAT-06 | Alerts with the dashboard closed | X-05 | FR-NOT-02, FR-NOT-04, FR-NOT-12 |
| UAT-07 | Mistakes and corrections | X-06 | FR-OUT-04, FR-CAND-04 |
| UAT-08 | History and export | | FR-HIST-02, FR-HIST-04 |
| UAT-09 | Accounts and sign-in | X-08 | FR-AUTH-01 to 05 |

## UAT-01 A normal interview day
1. Sign in. Add an interviewer, a candidate and an interview for today starting in 10 minutes. *The interview appears as Expected with name, email, phone, interviewer, time and duration.*
2. When the candidate arrives, search their name in Check-in and pick them. *Status becomes IN with the arrival time. No photo was asked for.*
3. After the interview, press Check out. *Status becomes OUT with both times.*
4. Open the candidate's history. *The visit shows scheduled and actual duration.*

## UAT-02 Late, early and cancelled
1. Book an interview 3 hours from now and try to check the candidate in. *A warning says it is early; you can confirm or stop.*
2. Cancel it with a reason. *It leaves the active list; "All" still shows it as Cancelled.*
3. Book another, then reschedule it. *The old one shows Rescheduled and links to the new one.*
4. Check in a candidate 10 minutes after their start. *They are marked late; the end time does not move.*

## UAT-03 An interview that runs long
1. Check in a candidate for a 5-minute interview and wait past the end. *Row is highlighted with minutes over; an alert reaches your browser.*
2. Press Extend. *End moves 15 minutes; the highlight clears.*
3. Extend again, then try a third time. *The second works; the third is refused with a clear message.*

## UAT-04 Two TAs, one candidate
1. On two computers, both TAs open the same IN interview and press Extend at the same moment. *Exactly the allowed extensions happen; nothing is counted twice.*
2. Both press Check in on an Expected candidate together. *One visit is created.*

## UAT-05 Photo check-in and its problems
1. Choose Take a photo, read the notice, capture, pick the candidate. *Photo is beside the search results; check-in succeeds.*
2. Block the camera and try again. *A clear message; manual search still works.*
3. Capture a photo and search a name that is not on the list. *You can retake, search again or check in without a photo.*

## UAT-06 Alerts with the dashboard closed
1. Turn alerts on and send yourself a test. *You receive it.*
2. Leave a candidate IN past the end, close the dashboard tab (browser stays open). *You still receive the alert; clicking it opens the interview.*
3. Close the browser completely and wait for an overrun. *Note what happens. Expected limit: no push; the next time you sign in, the missed-alert banner shows it.*

## UAT-07 Mistakes and corrections
1. Check in the wrong candidate; void it with a reason. *The interview is Expected again.*
2. Create the same candidate twice and merge them. *History from both is on one record.*

## UAT-08 History and export
1. Filter history by date and interviewer. *Only matching visits.*
2. Export CSV. *Opens in a spreadsheet; has times and durations; no email or phone.*

## UAT-09 Accounts and sign-in
1. First sign-in with a one-time password. *You must choose your own password.*
2. Enter a wrong password six times. *The account locks for a while; the right password is refused until it passes.*
3. Ask the operator to deactivate an account. *That person is signed out at once.*

| Sign-off | Name | Role | Date | Result |
|---|---|---|---|---|
| Tester 1 | | TA member | | |
| Tester 2 | | TA member | | |
| Owner | | | | |
