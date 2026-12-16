# UI Design

| | |
|---|---|
| Phase | 6 — Module-wise Specification & Design |
| Status | **v0.1, approved at G3 and G4 on 2026-12-16 (UI, UX and accessibility reviews done at design level).** |
| Inputs | FR-DASH-01 to 11, FR-CHK-01 to 07, NFR-USE-01 to 03, DEC-35 (desktop/laptop with webcam, and phones), DEC-36 (WCAG 2.1 AA, English only), architecture §11 and §12 |
| Related | [architecture.md](architecture.md) · [api-specification.md](api-specification.md) · module `spec.md` files for DASH, CHK, INT, CAND, VIS, EXT, NOT |
| Not included | Pixel-level mock-ups. This document fixes layout, behaviour, states, copy rules and accessibility rules; mock-ups come with implementation and are reviewed in UAT. |

## 1. Users and devices

| User | Device | Main tasks |
|---|---|---|
| TA user at the front desk | Laptop or desktop with webcam; Chrome, Edge, Firefox or Safari (latest two versions) | Watch the day, check candidates in and out, extend, schedule |
| TA user on the move | Phone | See the day, extend, check out, receive and acknowledge alerts |

There are no tablets at reception (DEC-35). Layout still adapts continuously from phone width up, as FR-DASH-10 requires; phone camera capture works but is not the design target. Language is English only (DEC-36).

## 2. Principles

1. **The dashboard is the home screen.** Everything frequent is one or two interactions from it.
2. **Status is never colour alone.** Every status and flag has text and an icon as well as colour (NFR-USE-02).
3. **The server decides what is allowed.** The UI shows only actions the dashboard `actions` flags permit (api-specification §6) and never re-implements a rule.
4. **The camera is an aid, never a gate.** No screen depends on a photo; a camera failure leaves the manual flow in place with entered data kept (FR-CHK-05, FR-CHK-06).
5. **Never lose what the user typed.** Expired sessions, conflicts and network errors keep form content (FR-AUTH-03).
6. **Say what happened and what to do next,** in plain English, with no codes in the visible text.

## 3. Visual foundations

*Proposal:* use the Coditas web brand as the visual base, because this is an internal tool for the same organisation. **Please confirm at G3** that the brand applies; if not, the same token structure takes another palette.

| Token | Value | Use |
|---|---|---|
| text | `#171717` | Body text, headings |
| muted | `#5B5368` | Secondary text (brand grey `#736A85` is only 4.66:1 on the page background, so the darker value is used) |
| brand (violet) | `#9900E6` | Primary buttons, links, active navigation |
| brand-dark | `#7A00B8` | Hover and pressed state |
| surface / page | `#FFFFFF` / `#F5F5F5` | Cards and table / page background |
| border-input | `#8A8199` | Input and control borders (3.7:1; the brand grey-2 `#EBE9EF` is 1.2:1 and is used only for decorative dividers) |
| focus ring | `#5B0FFE`, 3 px, offset 2 px | Keyboard focus on every interactive element |
| status Expected | text `#1E3A8A` on `#DBEAFE` | Badge |
| status IN | text `#166534` on `#DCFCE7` | Badge |
| status OUT | text `#374151` on `#E5E7EB` | Badge |
| overrun / error | text `#991B1B` on `#FEE2E2` | Overrun highlight, errors (brand red `#FF174F` is only 3.83:1 and is not used for text) |
| warning | text `#92400E` on `#FEF3C7` | Warnings, no-check-in flag |
| info | text `#0E7490` on `#CFFAFE` | Information banners (brand turquoise `#11CAE6` is 1.98:1 on white and is never used for text) |

Contrast ratios (computed against WCAG 2.1): text 17.9, violet 6.0 (also white on violet), muted 7.3, IN 6.5, overrun 6.8, warning 6.4, Expected 8.5, OUT 8.3, info 4.8, focus ring 7.1, input border 3.7. All text pairs are at least 4.5:1 and all control borders and the focus ring at least 3:1.

- **Typography:** Inter (body) and Urbanist (headings) per the brand. Font files are **self-hosted** in the build, not loaded from Google (the content-security policy only allows our own origin, and external font requests would disclose users' IP addresses). If a font fails to load, system sans-serif is used. Base size 16 px, line height 1.5 or more; user zoom and larger text sizes must not break layout.
- **Logo and favicon** come from the brand asset set, bundled with the build, not hot-linked. The files must be supplied or approved (not downloaded by me).
- **Icons** are inline SVG with text labels or accessible names; no icon font.
- **Motion:** none essential; respects `prefers-reduced-motion`.

**Status presentation (FR-DASH-03, FR-DASH-05).**

| State | Badge text and icon | Row treatment |
|---|---|---|
| Expected | "Expected", clock | Normal |
| IN | "IN", person-in | Normal |
| IN, within the scheduled time | "IN" plus "12 min left" | Normal |
| IN, overrun | "IN" plus "Over by 7 min", warning triangle | Whole row has a red left border, tinted background and the word "Overrun"; sorted visually first among IN rows is **not** done (order stays chronological) |
| OUT | "OUT", person-out | Muted |
| Cancelled | "Cancelled", cross | Struck-through name, muted |
| Rescheduled | "Rescheduled", arrow, link to the new slot | Muted |
| Flags | "Late 12 min", "No check-in", "Alert sent", "Alert failed", "No one subscribed" | Small tagged chips under the status |

## 4. Screens

| Route | Screen | Module(s) | Purpose |
|---|---|---|---|
| `/sign-in` | Sign in | AUTH | Username and password; generic error text |
| `/change-password` | Change password | AUTH | Forced at first sign-in and after reset; optional later |
| `/` | **Dashboard** (day view) | DASH | Filters, summary, banners, rows with quick actions |
| `/check-in` | Check-in | CHK | Search box, results with today's interviews, optional photo |
| `/interviews/new`, `/interviews/:id` | Interview form and detail | INT | Create, edit, cancel, reschedule, delay; shows extensions and the visit |
| `/candidates`, `/candidates/:id` | Candidate search and detail | CAND | Create, edit, merge, visit history |
| `/interviewers` | Interviewer list | INT | Add, edit, deactivate |
| `/history` | Visit history | VIS | Filters, scheduled vs actual, extensions, CSV export |
| `/audit` | Audit log | AUD | Filters, read-only |
| `/settings/notifications` | My notifications | NOT | Enable on this browser, subscription status, test button |

**Navigation.** Desktop and tablet: a top bar with Dashboard, Check-in, Interviews (new), Candidates, History, and a menu with Interviewers, Audit and Notifications. Phone: a compact top bar with a menu button; Dashboard and Check-in remain one tap away. The current page is marked with `aria-current="page"` and a visible indicator that is not colour alone.

## 5. Dashboard

```
┌ top bar ─────────────────────────────────────────────────────────────┐
│ Date [◀ Tue 15 Dec 2026 ▶ Today]  Interviewer [All ▾]  Status [Active ▾]   Last updated 10:42:08 │
├ banners (only when needed) ──────────────────────────────────────────┤
│ ⚠ 2 alerts need attention [View]     ⓘ Still IN from an earlier day: 1 [View]    │
├ summary ─────────────────────────────────────────────────────────────┤
│ Expected 8   IN 3   OUT 11   Overrun 1                                │
├ rows (table on desktop, cards on phone) ─────────────────────────────┤
│ Time  Candidate (email, phone)  Interviewer  Duration  Status  Actions│
└──────────────────────────────────────────────────────────────────────┘
```

- **Desktop and tablet (≥ 640 px):** a data table with one row per interview; columns as FR-DASH-02 (candidate name, email, phone, interviewer, date, time start–end, duration, status). Date is shown in the page header, and repeated in each row's accessible text.
- **Phone (< 640 px):** each interview is a card: time and status first, candidate name, interviewer, then contact links (`tel:` and `mailto:`), then the action buttons.
- **Filters** (date, interviewer, status; the status default is *Active* = Expected, IN, OUT, with All, Cancelled and Rescheduled as options) are combinable and kept in the URL (`/?date=2026-12-15&interviewer=…&status=IN`), so reload and bookmarks work (FR-DASH-04).
- **Quick actions per row** (only if the server's `actions` flag allows): **Check in**, **Extend (+15 min)** with "1 of 2 left", **Check out**. Extension shows a count and disables itself with a visible reason at the limit.
- **Summary** counts are for the selected day and double as status filters.
- **Refresh:** automatic every 10 s while the tab is visible; "Last updated" always shown; after three failed polls an info banner says "Not updating since 10:41. Retrying…" (FR-DASH-08). Live changes to the table are announced politely to screen readers ("Priya checked in") through an `aria-live="polite"` region, without moving focus.
- **Banners:** open alerts (FR-NOT-12), still IN from an earlier day (FR-OUT-05), push not enabled in this browser (links to the notification settings).

## 6. Flows

Number of interactions counts clicks or taps after the row is found (NFR-USE-01).

**F1 Manual check-in (W1)** — from a dashboard row: **Check in** (1) → a dialog states candidate, interviewer, time → **Confirm** (2). The dialog contains an optional "Take a photo" button. Early arrival (more than 60 min before start) adds a warning in the dialog and a required "Check in anyway" (3) (BR-C-04). From the check-in screen: type name, email or phone → pick the interview in the results → the same dialog.

**F2 Check-in with a photo (W2)** — in the dialog: **Take a photo** → the notice screen shows the candidate-facing text (draft below) and the checkbox "I showed the candidate this notice" → **Open camera** → live preview → **Capture** → the picture appears **in the browser only**, beside the day's expected candidates (or the search results) → the TA selects the candidate and **Confirm**. Checking in happens first; the photo uploads afterwards with a progress indicator, "Retry" and "Skip" (architecture §12). Retake and Discard are available until confirm. If nothing matches the TA can retake, search by text, or the screen says the candidate must be scheduled first (FR-CHK-07).

Notice copy (draft, subject to the legal review in OQ-25): *"With your agreement we will take a photo to help our front desk. It is optional and you can still check in without it. We keep it for 7 days and then delete it."*

**F3 Extend (W4)** — **Extend (+15 min)** (1) → a small dialog: new end time, "Extension 1 of 2", optional reason → **Extend** (2). A warning about an overlapping next interview for the interviewer appears in the dialog with "Extend anyway". On success the row updates at once.

**F4 Check out (W5)** — **Check out** (1) → confirm (2). Available while overrun.

**F5 Create an interview** — form: candidate (search with "New candidate" inline), interviewer, assigned TA (defaults to me, DEC-31), date, start, duration, optional round/location/notes. Warnings (overlap, possible duplicate candidate, past date needing a reason) appear in a confirmation step that names each one (api-specification §4).

**F6 Cancel, reschedule, delay** — buttons on the interview page, each with a mandatory reason field; cancel is hidden once a visit exists; delay is shown only while the candidate is IN.

**F7 Candidate duplicates and merge** — when creating a candidate with a likely duplicate, a panel lists the matches ("Open existing" or "Create anyway"). Merge is a two-step screen showing both records and what moves; blocked with a message while either is IN.

**F8 Corrections** — on a visit in history: **Correct** → choose what (check-in time, check-out time, void the check-in) → reason required → confirm. The original values stay visible in the visit's correction list.

**F9 History and export** — filters for date range, candidate and interviewer; scheduled vs actual duration and extensions per row; **Export CSV** applies the current filters.

**F10 Notifications** — **Enable alerts on this browser** (asks for browser permission only on this click), list of this user's browsers with status, **Send test notification**. Clear text for each outcome: "Blocked in browser settings", "Expired — enable again", "Active".

**F11 Sign in, session expiry** — generic failure text; after expiry any request that returns 401 opens a sign-in dialog over the current page with entered data intact; after sign-in the user resubmits with one click. First sign-in after account creation or reset goes to Change password.

## 7. States every screen must define (FR-DASH-11)

| State | Behaviour |
|---|---|
| Loading | Skeleton rows after 300 ms, not before; `aria-busy` on the region |
| Empty day | "No interviews on Tue 15 Dec." with a link to schedule one |
| Empty search | "No candidate matches 'xyz'. Check the spelling or schedule an interview first." |
| Error loading | Message, **Retry** button, request id in small text for support |
| Network offline | Banner; actions disabled with a reason; data on screen stays |
| Stale data | "Not updating since 10:41" banner (above) |
| Conflict (409 version) | "This record was changed by someone else. [Show the latest]"; user's input kept |
| Action rejected | The server's message in plain text, for example "This interview has already been extended twice." |
| Session expired | Sign-in dialog, input kept |
| Success | Short confirmation near the action, announced with `aria-live` |

## 8. Camera behaviour (FR-CHK-06)

| Situation | What the user sees | Next step offered |
|---|---|---|
| Permission denied | "The camera is blocked for this site. You can check in without a photo." plus how to allow it | Continue without photo |
| No camera found | "No camera was found on this device." | Continue without photo |
| Camera in use | "Another application is using the camera." | Retry, or continue |
| Not supported or not secure (HTTP) | "This browser or connection does not allow the camera." | Continue |
| Lost during capture | "The camera stopped." | Retry, or continue |
| Upload failed after check-in | "Checked in. The photo could not be saved." | Retry, or skip |

Every message keeps the candidate selection and any typed search intact.

## 9. Accessibility (WCAG 2.1 AA, DEC-36)

| Area | Rule |
|---|---|
| Structure | One `h1` per page, ordered headings, landmarks (`header`, `nav`, `main`), skip-to-content link; the table uses real `table`, `th scope`, `caption` |
| Keyboard | Everything operable by keyboard in a logical order; no keyboard traps; dialogs trap focus while open, close on Escape, return focus to the trigger; visible focus ring (§3) |
| Names and labels | Every control has a visible label or accessible name, and row actions name their candidate ("Check in Priya Shah", not just "Check in") because the same button repeats on every row; icon-only buttons have `aria-label`; form errors are tied to fields with `aria-describedby` and summarised at the top, focus moved to the summary on submit |
| Colour and contrast | Ratios in §3; status never by colour alone; links distinguishable without colour |
| Zoom and reflow | Works at 200 % zoom and 320 px width without horizontal scrolling for content (the table becomes cards) |
| Touch | Targets at least 44 × 44 px on phones (2.2's 24 px minimum is exceeded; 2.1 requires no minimum but this is the design target) |
| Live updates | Polite live region for data changes; alerts that need action use a role of `alert` sparingly (only for overrun banners and errors) |
| Time and sessions | Idle sign-out warns 2 minutes before it happens where the user is active in the page, with a button to stay signed in (WCAG 2.2.1) |
| Camera | Camera preview has a text alternative and the whole flow has a non-camera route |
| Language | `lang="en"`; plain-language copy |

**Verification:** automated checks (axe in Playwright) on every screen in CI; a manual keyboard-only pass and a screen-reader pass (NVDA with Firefox, VoiceOver with Safari) per release; contrast checked against the tokens at build time. Results go into the DASH and CHK `review.md` files.

## 10. Content rules

- Plain, specific, short sentences; the verb on the button ("Check in", "Extend by 15 minutes", "Check out").
- Times are shown in the office zone as 24-hour or 12-hour **per the user's browser locale** with the zone abbreviation shown on the dashboard header.
- Names are shown as given; never truncated without a tooltip or an accessible full name.
- Error text never shows codes or stack traces; it may show the request id at the bottom for support.
- Push notification text is defined in BR-N-06; the click opens the dashboard on the interview.

## 11. Open design items

| Item | Needed by |
|---|---|
| Confirm that the Coditas brand and tokens apply (§3) and supply the logo and font files | G3 |
| Legal wording of the photo notice (§6, F2) | G4 (OQ-25) |
| Whether phones should also be able to check candidates in with the phone camera (allowed by design, not tested as a primary path) | G3 |
| Idle sign-out warning dialog wording | G4 UX review |
