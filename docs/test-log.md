# CampusBook test log

**Run by:** Claude (an AI assistant), at the student's request.
**Date:** Thursday 3 December 2026 (Taipei time).
**What was tested:**

- the shared Supabase project `campusbook-pas` (Tokyo, free tier),
- the app served locally at `http://localhost:5173` with the real keys (live mode),
- a copy of the app with empty keys at `http://localhost:5174` (demo mode).

The browser was the built-in Chromium browser of the Claude desktop app.

> These results are evidence from an AI-run test pass. They do not replace tests by real PAS users. Section 8 lists what still needs a person.

---

## 1. Summary

| Area | Checks | Passed | Notes |
|---|---|---|---|
| Database tests in memory (`npm test`) | 20 | 20 | PGlite, real SQL from `supabase/` |
| Live shared database, two students + reviewer (`tests/live-db-check.sql`) | 42 | 42 | Run in the Supabase SQL Editor. Test rows deleted afterwards |
| Live app screens (signed out) | 10 | 10 | |
| Demo-mode flows (two students + reviewer in separate tabs) | 14 | 14 | Same screens as live mode, browser-only data |
| Failures, offline and PWA | 9 | 9 | Offline was simulated, not a real device (see section 8) |
| **Issues found** | 3 fixed, 6 open | | Section 7 |

---

## 2. Database tests in memory

`npm test` runs `tests/db.test.mjs` in PGlite (an in-memory Postgres).

**Result:** 20 of 20 passed, before and after the fixes in section 7.

It covers:
- valid and invalid requests,
- duplicate drafts,
- automatic declines,
- the overlap guard,
- roles and privacy,
- blocked direct writes,
- profiles for accounts made before the schema ran.

---

## 3. Live shared database: cross-user tests

**How:** `tests/live-db-check.sql` was run in the Supabase SQL Editor. Each test switches to a real account's identity:

- `anon` is a signed-out visitor,
- `authenticated` is a signed-in user, with Student One's, Student Two's or the Reviewer's real user id.

Each test then calls the same functions the app calls (`submit_request`, `review_request`, `cancel_request`, `busy_slots`). Test requests use the purpose `TEST request`, and the script deletes them at the end (check 40).

**Result:** `42 of 42 passed`.

"Actual" below is what the database returned. A check passes only when the actual result starts with the expected text.

| # | As | Test | Expected | Actual | Result |
|---|---|---|---|---|---|
| 01 | signed out | Cannot send a request | refused | `permission denied` | Pass |
| 02 | signed out | Cannot read the space list | refused | `permission denied` | Pass |
| 03 | Student One | Reads all spaces | 83 | 83 | Pass |
| 04 | Student One | Requests Computer Lab 202S 10:00–11:00 | saved as pending, not confirmed | `pending` | Pass |
| 05 | Student Two | Requests an overlapping 10:30–11:30 | also pending | `pending` | Pass |
| 06 | Student Two | Tries to read Student One's request | sees nothing | 0 rows | Pass |
| 07 | Student Two | Asks which times are busy | times only, no names | `pending:false, pending:true` (own flag only) | Pass |
| 08 | Student One | Approves own request | refused | `CB_FORBIDDEN` | Pass |
| 09 | Student Two | Approves Student One's request | refused | `CB_FORBIDDEN` | Pass |
| 10 | Student Two | Cancels Student One's request | refused | `CB_NOT_FOUND` | Pass |
| 11 | Student Two | Approves by writing to the table directly | refused | `permission denied` | Pass |
| 12 | Student Two | Inserts a confirmed booking directly | refused | `permission denied` | Pass |
| 13 | Student Two | Makes themselves a reviewer | refused | `permission denied` | Pass |
| 14 | Student Two | Reads profiles | only their own | 1 row | Pass |
| 15 | Reviewer | Sees the pending requests | both | 2 rows | Pass |
| 16 | Reviewer | Approves Student One | confirmed; overlapping request declined automatically | `approved auto_declined=1` | Pass |
| 17 | Student Two | Opens their request | declined, with the reason | `declined: Another request was confirmed…` | Pass |
| 18 | Student One | Opens their request | confirmed, read from the shared database | `approved` | Pass |
| 19 | Reviewer | Approves the same request again | refused | `CB_ALREADY_DECIDED` | Pass |
| 20 | Student Two | Requests a time that is already confirmed | refused | `CB_TAKEN` | Pass |
| 21 | database owner (bypasses the app) | Inserts a second overlapping confirmed booking | refused by the database itself | `conflicting key value violates exclusion constraint` | Pass |
| 22 | Student One | Cancels the confirmed booking | cancelled | `cancelled` | Pass |
| 23 | Student Two | Requests the freed time | pending | `pending` | Pass |
| 24a | Student One | Sends a draft for Meeting Room 2 | pending | `pending` | Pass |
| 24b | Student One | Sends the same draft again (lost reply) | pending | `pending` | Pass |
| 24c | — | Compare 24a and 24b | same saved request, no duplicate | same id | Pass |
| 25 | Student Two | End before start | rejected | `CB_TIME` | Pass |
| 26 | Student Two | 07:00–08:00, before school hours | rejected | `CB_HOURS` | Pass |
| 27 | Student Two | 16:30–17:30, after school hours | rejected | `CB_HOURS` | Pass |
| 28 | Student Two | 10:05 start, not on a 15-minute step | rejected | `CB_STEP` | Pass |
| 29 | Student Two | 15 minutes, too short | rejected | `CB_LENGTH` | Pass |
| 30 | Student Two | 3 hours, too long | rejected | `CB_LENGTH` | Pass |
| 31 | Student Two | A Saturday | rejected | `CB_WEEKEND` | Pass |
| 32 | Student Two | More than 14 days ahead | rejected | `CB_TOO_FAR` | Pass |
| 33 | Student Two | A time that has already passed | rejected | `CB_PAST` | Pass |
| 34 | Student Two | A classroom that is not requestable | rejected | `CB_SPACE` | Pass |
| 35 | Student Two | Requests Media Center 13:00–14:00 | pending | `pending` | Pass |
| 36 | Student Two | A second overlapping request for the same space | refused | `CB_DUPLICATE` | Pass |
| 37 | Student Two | A third pending request | pending | `pending` | Pass |
| 38 | Student Two | A fourth pending request | refused (limit 3) | `CB_LIMIT` | Pass |
| 39 | Reviewer | Declines a request with a note | declined | `declined auto_declined=0` | Pass |
| 40 | — | Test requests left in the database | none | 0 | Pass |

Issue / revision / retest: none for these 42. All passed on the first full run, after the setup fix (issue I1, section 7).

---

## 4. Live app screens (signed out)

| # | Test | Expected | Actual & evidence | Issue | Revision | Retest |
|---|---|---|---|---|---|---|
| L1 | Open Find | Only requestable spaces by default | "8 spaces you can request" (3 on Floor 1, 5 on Floor 2) | None | — | — |
| L2 | Untick "Requestable only" | Every labelled space | 83 spaces (39 on Floor 1, 44 on Floor 2) | None | — | — |
| L3 | Filter Floor 2 | Floor 2 spaces only | 44 spaces | None | — | — |
| L4 | Search "202" | Matching room codes | 4 results | None | — | — |
| L5 | Search for a word that matches nothing | Clear empty state | "No spaces match …", with an "Include view-only spaces" button when the filter is on | See O2 | — | — |
| L6 | Map view while searching | Non-matching rooms dimmed | Rooms that don't match are dimmed on both floor maps | None | — | — |
| L7 | Open a space | Facts split into verified, assumed and unknown | Detail page shows Verified, Prototype assumption and Unknown sections; bookings say "Sign in to see when this space is already booked." | None | — | — |
| L8 | Open Request, My requests and Review while signed out | Sign-in required | Each page asks to sign in. No data shown | None | — | — |
| L9 | Press Sign in with empty fields | Blocked in the browser | Required-field message, no network request sent; email and password fields have autocomplete set | None | — | — |
| L10 | Phone (375 px) and desktop (1280 px) | No sideways scrolling; usable layout | 375 px: no horizontal overflow. 1280 px: list and map side by side | None | — | — |

Signed-in live screens were not tested through the UI (see section 8). The same screens were tested in demo mode (section 5). The live rules behind them were tested in section 3.

---

## 5. Demo-mode flows: two students and a reviewer

Each person was signed in in their own browser tab:

| Tab | Person |
|---|---|
| A | Student One (test) |
| B | Student Two (test) |
| C | Reviewer (test) |

The space was Meeting Room 1 (202M) on Monday 7 December.

| # | Test | Expected | Actual & evidence | Issue | Revision | Retest |
|---|---|---|---|---|---|---|
| D1 | A requests 10:00–11:00 (purpose "Group project meeting", 4 people) | A request, not a booking | "Request sent — not confirmed yet … Don't use the space unless it shows Confirmed." Status: **Waiting for review · Not reserved yet** | None | — | — |
| D2 | B opens the same day | B sees the time is wanted, but not by whom | 09:15–10:45 starts are labelled "someone else has asked for an overlapping time". No name shown | None | — | — |
| D3 | B requests 10:30–11:30 | Allowed, still pending | "Request sent — not confirmed yet", Waiting for review | None | — | — |
| D4 | B opens `#/review` | Refused | "Only reviewer accounts can approve or decline requests." The Review tab is hidden for students | None | — | — |
| D5 | C opens Review | Both requests, overlap warned | "Waiting for review (2)". Each card says "1 other request overlaps. Approving this one declines it automatically." | None | — | — |
| D6 | C approves A | A confirmed; B declined automatically | Message: "Confirmed. 1 overlapping request was declined automatically." Confirmed list shows A | See O3 | — | — |
| D7 | A refreshes My requests | Confirmed | **Confirmed**, Mon 7 Dec 10:00–11:00, with "Cancel booking" | None | — | — |
| D8 | B refreshes My requests | Declined, with the reason | **Declined** — "Reviewer: Another request was confirmed for this time." plus "Request another time" | See O4 | — | — |
| D9 | A cancels the booking | Asks first, then cancels | Confirmation "Cancel this confirmed booking? This can't be undone." Then "Booking cancelled.", moved to "Past and cancelled (1)" | None | — | — |
| D10 | B reopens the same day | Time is free again | 10:00 and 10:30 starts show "available" | None | — | — |
| D11 | B requests Meeting Room 2, Fri 4 Dec 09:00–10:00; C types a note, then the list refreshes in the background | Note and cursor are kept | Note text and focus survived a refresh | None | — | — |
| D12 | C declines with a note | Asks first; student sees the note | Confirmation "Decline this request? The student will see your note." B sees "Reviewer: Room is used for an exam that morning" | See O5 | — | — |
| D13 | Today's past times | Can't be picked | Starts before the current time are labelled "already passed" and disabled | None | — | — |
| D14 | Starts that would end after 17:00 | Can't be picked | 16:15, 16:30 and 16:45 starts are labelled "too late to fit before closing" and disabled | None | — | — |

---

## 6. Failures, offline and PWA

| # | Test | Expected | Actual & evidence | Issue | Revision | Retest |
|---|---|---|---|---|---|---|
| F1 | Demo tools → "Requests fail". Open a request form | Says bookings couldn't be checked | "Couldn't check bookings. CampusBook still checks when you send." But every slot was announced as "available" | **I3** | Slots say "bookings not checked yet" when the check fails | Pass |
| F2 | Send while requests fail | No false confirmation; nothing saved | Alert: "We couldn't confirm whether your request reached CampusBook. Nothing is confirmed. Sending again is safe…" Storage still had only the 2 earlier requests | None | — | — |
| F3 | Demo tools → "Reply lost". Press Send again | Saved, but the screen doesn't claim success | Same "couldn't confirm" alert. The request was saved as pending. Slots then show "you already asked for this time" | None | — | — |
| F4 | Back to Normal. Press Send again | Same request returned, no duplicate | Went to the status page of the **same** request (id `ff2761ab…`). Storage still had 3 requests | None | — | — |
| F5 | Browser goes offline (offline event) | Clear offline message; sending disabled | Banner: "You're offline. You can browse spaces and see requests saved on this device, but you can't send or change anything." **Send request** disabled with "Nothing can be sent until you reconnect." | None | — | — |
| F6 | My requests while offline | Saved copy, clearly dated | "Showing what this device saved just now. A reviewer may have changed a status since." | None | — | — |
| F7 | Service worker | Registered, controls the page | Active at scope `/`, page controlled. Cache `campusbook-v2` holds 23 app files. Supabase is never cached (checked in `sw.js`) | None | — | — |
| F8 | Stop the web server, reload | App still opens from the cache | With the server down, Find loaded: 8 spaces, both floor maps (83 rooms), Student Two's saved requests | None | — | — |
| F9 | Manifest and icons | Installable metadata | Name "CampusBook for PAS", short name "CampusBook", `display: standalone`, start URL and scope `./`. Icons 192, 512 and maskable 512 all load as PNG | None | — | — |

---

## 7. Issues and revisions

### Fixed

| ID | Issue | Revision | Retest |
|---|---|---|---|
| I1 | Accounts created before `01_schema.sql` ran (or before it was re-run) had no profile, so they could not sign in to the app. Found while setting up the live project | `01_schema.sql` now adds a profile for every existing account. New test: "accounts made before the schema ran still get a profile, also after a re-run". README step 2 warns that a re-run resets roles | `npm test` 20/20. All 3 live accounts have profiles with the right names and roles |
| I2 | The floor headings on Find were read by screen readers as "Floor 13 spaces" (the floor number ran into the count "3 spaces") | `js/app.js`: hidden separator, so the heading reads "Floor 1, 3 spaces". It looks the same on screen | Accessibility tree shows "Floor 1, 3 spaces" and "Floor 2, 5 spaces" (live and demo) |
| I3 | When availability couldn't be checked, every start time was still announced as "available". That contradicted the warning and could mislead a screen-reader user | `js/app.js`: a new "unchecked" slot state, announced as "bookings not checked yet". Times can still be picked, because the server checks on send | With requests failing: slots read "08:00 to 09:00, bookings not checked yet". Back to normal: "available" again. No console errors |

### Open: for the student to decide

| ID | Observation | Suggestion |
|---|---|---|
| O1 | Search text stays in the box after visiting another page and coming back | Fine if intended; otherwise clear it on return |
| O2 | With "Requestable only" unticked, the no-results message has no button to clear the search | Add a "Clear search" button |
| O3 | **Approve** acts immediately, even though it auto-declines other students. **Decline** and **Cancel** ask first. The warning is shown on the card beforehand | Consider a confirm step when approving would decline others |
| O4 | A declined request is listed under the heading "Upcoming" | Consider "Declined" or "Not going ahead" |
| O5 | Right after Decline, the card shows "Waiting for review" for about a second while the list refreshes | Remove the card at once |
| O6 | Location notes such as "Enter from the lobby side" were inferred from the floor plans | Check them on site, or label them as assumptions |

---

## 8. Not tested, or not by a real person

1. **Signing in to the live app with a password.** The AI did not type passwords. The live request form, My requests and Review screens were not used with real accounts. The same screens were tested in demo mode, and the live rules were tested directly in the database (section 3). **To do:** sign in as each test account and repeat D1–D12 against the live system.
2. **Two reviewers pressing Approve at the same moment** (README manual test 2). The SQL tests ran in one session. The guards are the database exclusion constraint (check 21 proves it refuses a second overlapping confirmed booking) and a per-space lock in the functions. **To do:** two browsers, two reviewer accounts, press Approve together, and confirm exactly one succeeds.
3. **A real device offline, and installing the app.** Offline was simulated (an offline event, and stopping the server). The install prompt was not used. **To do:** after deploying, install on a phone and a laptop, turn Wi-Fi off, browse, and try to send.
4. **The deployed HTTPS site.** Deployed on 3 Dec 2026 to https://henrywei57.github.io/campusbook-pas/ (GitHub Pages). Checked while signed out:
   - it opens in live mode over HTTPS,
   - the service worker controls the page,
   - the install manifest's start URL and scope match the site,
   - Supabase answers from this address,
   - the sign-in form shows,
   - there are no console errors.

   Signed-in use and installing it on a device are still to do (items 1 and 3).
5. **Real users.** No PAS student or staff member has used it. Their feedback is still needed.
6. **A real screen reader.** Only the browser's accessibility tree was checked.
7. **Teacher approvals.** The 8 requestable spaces, the booking rules and the single reviewer role are still prototype assumptions (`ASSUMPTIONS_APPROVED = false`). Sharing the map publicly needs approval.

---

## 9. How to repeat these tests

- In-memory tests: `npm install`, then `npm test`.
- Live database tests:
  1. Open the Supabase SQL Editor and paste `tests/live-db-check.sql`.
  2. If you re-created the test accounts, put their user ids on the `do $t$ declare …` line.
  3. Run it. Supabase warns that the script makes a table without RLS. That is the script's temporary results table, which disappears when the session ends.
  4. The last row should say `42 of 42 passed`.
- Demo flows:
  1. Empty the two keys in `js/config.js` (in a copy) and run `node scripts/serve.mjs`.
  2. Sign in as a different test person in each tab.
  3. Use Account → Demo tools for the failure cases.
