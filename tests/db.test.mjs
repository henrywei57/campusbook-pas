// Database tests: run the real supabase/*.sql in an in-memory Postgres (PGlite)
// and check the rules the brief cares about.
//   npm install && npm test
//
// What this does NOT prove: true simultaneous requests from two connections
// (PGlite has one connection). The exclusion constraint is what guards that;
// test it for real with two browsers against your Supabase project.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// Minimal stand-ins for what Supabase provides.
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
`;

const A = '00000000-0000-4000-8000-00000000000a'; // student one
const B = '00000000-0000-4000-8000-00000000000b'; // student two
const R = '00000000-0000-4000-8000-00000000000c'; // reviewer
const ref = () => crypto.randomUUID();

let db;

/** Run fn as a signed-in user (or anon when uid is null), like PostgREST does. */
async function as(uid, fn) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

// A weekday at least `ahead` days from today (Asia/Taipei), as YYYY-MM-DD.
function weekday(ahead = 1) {
  for (let i = ahead; i < ahead + 7; i++) {
    const d = new Date(Date.now() + i * 864e5);
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const wd = new Date(`${local}T12:00:00+08:00`).getUTCDay();
    if (wd >= 1 && wd <= 5) return local;
  }
}
function saturday() {
  for (let i = 1; i < 9; i++) {
    const d = new Date(Date.now() + i * 864e5);
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    if (new Date(`${local}T12:00:00+08:00`).getUTCDay() === 6) return local;
  }
}
const at = (date, time) => `${date}T${time}:00+08:00`;

async function submit(uid, space, date, start, end, extra = {}) {
  return as(uid, async () => {
    const { rows } = await db.query(
      'select * from public.submit_request($1, $2, $3, $4, $5, $6)',
      [extra.ref ?? ref(), space, at(date, start), at(date, end), extra.purpose ?? 'Group project', extra.people ?? 4],
    );
    return rows[0];
  });
}
const review = (uid, id, decision, note = null) =>
  as(uid, async () => (await db.query('select public.review_request($1, $2, $3) as r', [id, decision, note])).rows[0].r);
const cancel = (uid, id) => as(uid, async () => (await db.query('select * from public.cancel_request($1)', [id])).rows[0]);

async function rejects(promise, code) {
  await assert.rejects(promise, (e) => {
    assert.match(e.message, new RegExp(code), `expected ${code}, got: ${e.message}`);
    return true;
  });
}

const D1 = weekday(1);
const D2 = weekday(2) === D1 ? weekday(3) : weekday(2);

before(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  await db.exec(SUPABASE_STUB);
  await db.exec(read('supabase/01_schema.sql'));
  await db.exec(read('supabase/02_spaces_seed.sql'));
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values
       ($1, 'student1@campusbook.test', '{"display_name":"Student One"}'),
       ($2, 'student2@campusbook.test', '{}'),
       ($3, 'reviewer@campusbook.test', '{"display_name":"Reviewer"}')`,
    [A, B, R],
  );
  await db.query(`update public.profiles set role = 'reviewer' where id = $1`, [R]);
});

test('accounts made before the schema ran still get a profile, also after a re-run', async () => {
  const fresh = new PGlite({ extensions: { btree_gist } });
  await fresh.exec(SUPABASE_STUB);
  await fresh.query(`insert into auth.users (id, email) values ($1, 'early@campusbook.test')`, [A]);
  await fresh.exec(read('supabase/01_schema.sql'));
  await fresh.exec(read('supabase/01_schema.sql'));
  const { rows } = await fresh.query('select display_name, role from public.profiles');
  assert.deepEqual(rows, [{ display_name: 'early', role: 'student' }]);
  await fresh.close();
});

test('new accounts get a student profile automatically', async () => {
  const { rows } = await db.query('select id, display_name, role from public.profiles order by display_name');
  assert.deepEqual(rows.map((r) => [r.display_name, r.role]), [
    ['Reviewer', 'reviewer'],
    ['Student One', 'student'],
    ['student2', 'student'],
  ]);
});

test('seed matches js/spaces.js', async () => {
  const { SPACES } = await import('../js/spaces.js');
  const { rows } = await db.query('select id, requestable from public.spaces');
  assert.equal(rows.length, SPACES.length);
  const req = rows.filter((r) => r.requestable).map((r) => r.id).sort();
  assert.deepEqual(req, SPACES.filter((s) => s.requestable).map((s) => s.id).sort());
});

test('a valid request is saved as pending, not confirmed', async () => {
  const r = await submit(A, 'F2-202M', D1, '10:00', '11:00');
  assert.equal(r.status, 'pending');
  assert.equal(r.requester, A);
});

test('sending the same draft twice returns the same request (lost reply)', async () => {
  const draft = ref();
  const first = await submit(A, 'F2-203M', D1, '09:00', '09:30', { ref: draft });
  const again = await submit(A, 'F2-203M', D1, '09:00', '09:30', { ref: draft });
  assert.equal(again.id, first.id);
  const { rows } = await db.query('select count(*)::int n from public.requests where client_ref = $1', [draft]);
  assert.equal(rows[0].n, 1);
});

test('invalid times are rejected by the server', async () => {
  await rejects(submit(B, 'F2-204M', D1, '11:00', '10:00'), 'CB_TIME');
  await rejects(submit(B, 'F2-204M', D1, '07:00', '08:00'), 'CB_HOURS');
  await rejects(submit(B, 'F2-204M', D1, '16:30', '17:30'), 'CB_HOURS');
  await rejects(submit(B, 'F2-204M', D1, '10:05', '11:05'), 'CB_STEP');
  await rejects(submit(B, 'F2-204M', D1, '10:00', '10:15'), 'CB_LENGTH');
  await rejects(submit(B, 'F2-204M', D1, '10:00', '13:00'), 'CB_LENGTH');
  await rejects(submit(B, 'F2-204M', saturday(), '10:00', '11:00'), 'CB_WEEKEND');
  await rejects(submit(B, 'F2-204M', weekday(20), '10:00', '11:00'), 'CB_TOO_FAR');
  const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date(Date.now() - 864e5));
  await rejects(submit(B, 'F2-204M', yesterday, '10:00', '11:00'), 'CB_PAST');
});

test('only requestable spaces can be requested', async () => {
  await rejects(submit(B, 'F1-120C', D1, '10:00', '11:00'), 'CB_SPACE'); // a classroom, view-only
  await rejects(submit(B, 'F9-999X', D1, '10:00', '11:00'), 'CB_SPACE'); // does not exist
});

test('a person cannot hold two overlapping requests for one space', async () => {
  await submit(B, 'F1-101M', D1, '13:00', '14:00');
  await rejects(submit(B, 'F1-101M', D1, '13:30', '14:30'), 'CB_DUPLICATE');
});

test('at most 3 pending requests per person', async () => {
  await submit(B, 'F1-103A', D2, '08:00', '09:00');
  await submit(B, 'F1-105A', D2, '08:00', '09:00');
  await rejects(submit(B, 'F2-202S', D2, '08:00', '09:00'), 'CB_LIMIT'); // B already has 3 (incl. 101M)
});

test('students cannot approve requests', async () => {
  const r = await submit(A, 'F2-241C', D1, '14:00', '15:00');
  await rejects(review(A, r.id, 'approved'), 'CB_FORBIDDEN');
  await rejects(review(B, r.id, 'approved'), 'CB_FORBIDDEN');
  const d = await review(R, r.id, 'declined', 'Room needed for an exam');
  assert.equal(d.status, 'declined');
  assert.equal(d.decision_note, 'Room needed for an exam');
});

test('approving one request declines overlapping pending ones automatically', async () => {
  const a = await submit(A, 'F2-202S', D2, '10:00', '11:00');
  const b = await submit(R, 'F2-202S', D2, '10:30', '11:30'); // reviewers may request too
  const res = await review(R, a.id, 'approved', 'Enjoy');
  assert.equal(res.status, 'approved');
  assert.equal(res.auto_declined, 1);
  const { rows } = await db.query('select status, decision_note from public.requests where id = $1', [b.id]);
  assert.equal(rows[0].status, 'declined');
  assert.match(rows[0].decision_note, /Another request was confirmed/);
  await rejects(review(R, a.id, 'declined'), 'CB_ALREADY_DECIDED');
});

test('a new request for a confirmed time is refused', async () => {
  await rejects(submit(R, 'F2-202S', D2, '10:45', '11:15'), 'CB_TAKEN');
});

test('the database itself refuses overlapping confirmed bookings', async () => {
  // Bypass the functions entirely (as the table owner) to prove the constraint holds on its own.
  await assert.rejects(
    db.query(
      `insert into public.requests (client_ref, requester, space_id, starts_at, ends_at, purpose, attendees, status)
       values ($1, $2, 'F2-202S', $3, $4, 'direct insert', 2, 'approved')`,
      [ref(), B, at(D2, '10:15'), at(D2, '10:45')],
    ),
    /no_overlapping_confirmed/,
  );
});

test('approving into an already-confirmed time fails cleanly (race loser)', async () => {
  const c = await submit(A, 'F2-204M', D2, '15:00', '16:00');
  // Simulate another reviewer's approval landing first.
  await db.query(
    `insert into public.requests (client_ref, requester, space_id, starts_at, ends_at, purpose, attendees, status)
     values ($1, $2, 'F2-204M', $3, $4, 'other approval', 2, 'approved')`,
    [ref(), R, at(D2, '15:30'), at(D2, '16:30')],
  );
  await rejects(review(R, c.id, 'approved'), 'CB_CONFLICT');
  const { rows } = await db.query('select status from public.requests where id = $1', [c.id]);
  assert.equal(rows[0].status, 'pending'); // unchanged, so the reviewer can decline it
  await review(R, c.id, 'declined');
});

test('a request whose start has passed cannot be approved', async () => {
  const { rows } = await db.query(
    `insert into public.requests (client_ref, requester, space_id, starts_at, ends_at, purpose, attendees)
     values ($1, $2, 'F2-203M', now() - interval '1 hour', now() + interval '1 hour', 'late', 2) returning id`,
    [ref(), R],
  );
  await rejects(review(R, rows[0].id, 'approved'), 'CB_PAST');
});

test("users cannot cancel someone else's request", async () => {
  const r = await submit(A, 'F1-101M', D2, '16:00', '17:00');
  await rejects(cancel(B, r.id), 'CB_NOT_FOUND');
  const done = await cancel(A, r.id);
  assert.equal(done.status, 'cancelled');
  await rejects(cancel(A, r.id), 'CB_ALREADY_DECIDED');
});

test('students only see their own requests; reviewers see all', async () => {
  const mine = await as(B, async () => (await db.query('select requester from public.requests')).rows);
  assert.ok(mine.length > 0);
  assert.ok(mine.every((r) => r.requester === B));
  const all = await as(R, async () => (await db.query('select distinct requester from public.requests')).rows);
  assert.ok(all.length >= 3);
});

test('nobody can write the tables directly', async () => {
  await as(A, () =>
    rejects(
      db.query(`update public.requests set status = 'approved' where requester = $1`, [A]),
      'permission denied',
    ),
  );
  await as(A, () =>
    rejects(
      db.query(
        `insert into public.requests (client_ref, requester, space_id, starts_at, ends_at, purpose, attendees)
         values ($1, $2, 'F2-202M', $3, $4, 'sneaky', 2)`,
        [ref(), A, at(D1, '12:00'), at(D1, '13:00')],
      ),
      'permission denied',
    ),
  );
  await as(A, () => rejects(db.query(`update public.profiles set role = 'reviewer' where id = $1`, [A]), 'permission denied'));
});

test('busy_slots shows when a space is taken, not who took it', async () => {
  const rows = await as(B, async () =>
    (await db.query('select * from public.busy_slots($1, $2, $3)', ['F2-202S', at(D2, '00:00'), at(D2, '23:59')])).rows,
  );
  const confirmed = rows.find((r) => r.status === 'approved');
  assert.ok(confirmed);
  assert.equal(confirmed.mine, false);
  assert.deepEqual(Object.keys(confirmed).sort(), ['ends_at', 'mine', 'starts_at', 'status']);
});

test('signed-out visitors cannot call the booking functions', async () => {
  await as(null, () => rejects(db.query('select * from public.busy_slots($1, now(), now() + interval \'1 day\')', ['F2-202S']), 'permission denied'));
  await as(null, () =>
    rejects(
      db.query('select * from public.submit_request($1, $2, $3, $4, $5, $6)', [ref(), 'F2-202M', at(D1, '12:00'), at(D1, '13:00'), 'x', 1]),
      'permission denied',
    ),
  );
});
