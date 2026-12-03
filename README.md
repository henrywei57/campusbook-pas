# CampusBook for PAS

**PAS classroom prototype — bookings are for testing only.**

A Progressive Web App (PWA) that helps PAS members find a space across both floors and **request** it. A reviewer approves or declines each request. The app keeps three states apart: a request that is waiting, a confirmed reservation, and a declined one.

- Plain HTML, CSS and JavaScript modules. There is no build step.
- **Shared system:** Supabase (Postgres + Auth), free tier.
- **Demo mode:** if no Supabase keys are set, data is saved in this browser only. Use it to try the interface. It is *not* the shared system the brief requires.

---

## 1. Run it locally (demo mode)

```bash
node scripts/serve.mjs
```

Open http://localhost:5173. Go to **Account** and pick a test person. To act as two people at once, open a second tab and sign in as someone else.

Demo tools (Account page) can simulate a failed connection or a lost reply.

## 2. Connect the shared system (Supabase)

1. Create a free project at supabase.com using your course account.
2. Open **SQL Editor**. Run `supabase/01_schema.sql`, then run `supabase/02_spaces_seed.sql`.
   Check it worked: `select count(*) as total, count(*) filter (where requestable) as requestable from public.spaces;` should give 83 and 8.
   Re-running `01_schema.sql` deletes all requests and resets every role to student. Promote the reviewer again afterwards (step 5).
3. Go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up". Only accounts you create can sign in.
4. Go to **Authentication → Users → Add user**. Create fictional test accounts and tick **Auto Confirm User**. For example:
   - `student1@campusbook.test`
   - `student2@campusbook.test`
   - `reviewer@campusbook.test`

   Share their passwords with your teacher privately. Never put them in the repo, in screenshots or in AI chats.
5. Promote the reviewer and give everyone a display name (SQL Editor):
   ```sql
   update public.profiles p set role = 'reviewer'
   from auth.users u where u.id = p.id and u.email = 'reviewer@campusbook.test';

   update public.profiles p set display_name = 'Student One'
   from auth.users u where u.id = p.id and u.email = 'student1@campusbook.test';
   ```
6. Go to **Project Settings → API**. Copy the **Project URL** and the **anon / publishable** key into `js/config.js`.
   **Never** use the `service_role` / secret key. That file is public.

## 3. Deploy (HTTPS)

**Live site:** https://henrywei57.github.io/campusbook-pas/ (GitHub Pages, from the `main` branch).
**Code:** https://github.com/henrywei57/campusbook-pas

To publish a change, commit it and push to `main`. Pages rebuilds in about a minute. Open copies of the app pick up the new version on their next visit (the service worker fetches from the network first).

How it is set up:
1. The repo's **Settings → Pages** publishes from branch `main`, folder `/` (root).
2. `.nojekyll` tells Pages to serve the files as they are, with no build step.
3. All paths in the app are relative (`./`), so it works under `/campusbook-pas/`.

Alternative: Vercel. Choose **Add New → Project**, import the repo, and set Framework to **Other** with an empty build command. `vercel.json` sets the service-worker cache header there.

**Install test:**
- Chrome or Edge on a computer: use the install icon in the address bar, or **Account → Install CampusBook**.
- Android Chrome: open the menu and choose **Install app**.
- iPhone Safari: tap **Share**, then **Add to Home Screen**.

**Before you share the URL:** get your teacher's approval. The app contains a simplified map traced from the school floor plans, and the brief requires approval before diagrams are shared publicly.

## 4. What the system guarantees, and where

| Rule from the brief | Where it is enforced |
|---|---|
| Request ≠ pending ≠ confirmed | Separate `status` values. "Confirmed" is only shown when the server returns `approved`. |
| No overlapping confirmed bookings, even when requests arrive close together | Postgres exclusion constraint `no_overlapping_confirmed`, plus a per-space lock in the functions |
| Invalid times rejected | `submit_request()` checks: past, weekend, outside 08:00–17:00, 15-min steps, 30–120 min, ≤14 days ahead |
| Confirmation reflects a saved result | The app only moves to the status page after the database returns the saved row |
| Users can't change others' requests or exceed their role | RLS policies; no direct table writes; `review_request()` checks the reviewer role; `cancel_request()` checks ownership |
| Retrying after a lost reply doesn't duplicate | The `client_ref` draft id is unique per user |
| Offline / failed requests | Browsing works offline via the service worker. Sending is disabled offline. A lost reply is shown as "couldn't confirm". Saved requests are labelled with the time they were last updated. |

## 5. Tests

```bash
npm install
npm test
```

`tests/db.test.mjs` runs the real SQL in an in-memory Postgres (PGlite). It checks valid and invalid requests, duplicate drafts, automatic declines, the database-level overlap guard, roles, privacy (`busy_slots` doesn't reveal who booked) and blocked direct writes.

**What these tests do not prove:**
- Two truly simultaneous connections. PGlite has only one connection.
- Anything about real people using the app.

`tests/live-db-check.sql` runs 42 cross-user checks against the **live** Supabase project, as two students and the reviewer. Paste it into the SQL Editor and run it. It deletes its own test requests at the end. Results so far: `docs/test-log.md`.

Run those tests yourself and record what actually happened. Suggested manual tests:

1. Two student accounts request overlapping times for the same space. The reviewer approves one. Check what the other student sees after a refresh.
2. Two reviewers, in two browsers, press Approve on overlapping requests at the same moment. Exactly one should succeed.
3. Sign in as a student and open `#/review`. Approving must be impossible.
4. Turn off Wi-Fi (or use DevTools → Network → Offline). Browse, open My requests, then try to send.
5. Try the 07:30, 17:30 and weekend cases. Also try a time that has already passed today.

Record results in the brief's table (expected / actual / issue / revision / retest).

## 6. Space information: verified, assumed, unknown

All of it lives in `js/spaces.js`. After editing that file, run `node scripts/build-seed.mjs` and re-run `02_spaces_seed.sql`.

- **Verified (PAS floor plans `04112018_L10.pdf`, `04112018_L20.pdf`):** labels, room codes and floors for 83 non-utility spaces, kept in the plans' spelling.
- **Prototype assumptions (need teacher approval):**
  - 8 requestable spaces: Media Center 101M, Muti-Interactive Rm. 103A, Practice Rm. 105A, Meeting Rooms 1–3 (202M/203M/204M), Computer Lab 202S, Floating Box I 241C.
  - The booking rules in `js/config.js`.
  - A single reviewer role.

  When your teacher approves them, set `ASSUMPTIONS_APPROVED = true`.
- **Unknown:**
  - Capacities (all `null`)
  - Furniture and equipment
  - Lifts and step-free routes (the plans don't label lifts)
  - Real booking eligibility
  - Whether door signs match the plan's spelling
- **Plan inconsistencies to check on site:**
  - On the Floor 2 plan, the outer classroom row is numbered 120C–112C. Those codes duplicate Floor 1.
  - Floating Box II is labelled 342C on Floor 2.

## 7. Files

```
index.html             app shell (prototype notice, nav)
manifest.webmanifest   install metadata
sw.js                  offline cache for the app's own files (never caches Supabase)
css/app.css            styles (clean white theme, phone → desktop)
js/app.js              screens, routing, actions
js/spaces.js           PAS space inventory + map geometry
js/config.js           Supabase keys + booking rules
js/api-supabase.js     shared backend
js/api-demo.js         browser-only demo backend
js/map.js              simplified floor maps
supabase/01_schema.sql tables, constraints, functions, permissions
supabase/02_spaces_seed.sql   generated from js/spaces.js
tests/db.test.mjs      database tests
tests/live-db-check.sql  cross-user checks for the live project (SQL Editor)
docs/test-log.md       test results, issues, revisions, retests
scripts/               local server, seed + icon generators
vendor/supabase.js     supabase-js browser build (MIT)
```
