-- CampusBook — shared reservation system (Supabase / Postgres)
--
-- Run this whole file once in Supabase → SQL Editor, then run 02_spaces_seed.sql.
-- Safe to re-run: it drops and recreates the CampusBook objects (and data).
-- Existing test accounts keep working, but their roles go back to 'student'.
--
-- What the database guarantees (not just the app):
--   • Two CONFIRMED bookings for the same space can never overlap.
--     An exclusion constraint enforces it, even if two reviewers press
--     Approve at the same instant.
--   • Invalid times are rejected (past, weekends, outside hours, wrong length).
--   • Only reviewers can approve/decline. Students can only see and cancel
--     their own requests. Nobody can write the tables directly — every change
--     goes through the functions below.
--   • Sending the same draft twice (e.g. after a lost reply) returns the same
--     request instead of creating a duplicate.
--
-- BOOKING RULES (prototype assumptions — keep in sync with js/config.js):
--   weekdays, 08:00–17:00 Asia/Taipei, 15-minute steps, 30–120 minutes,
--   up to 14 days ahead, max 3 pending per person, 1–40 people.

create extension if not exists btree_gist;

drop function if exists public.submit_request(uuid, text, timestamptz, timestamptz, text, int);
drop function if exists public.review_request(uuid, text, text);
drop function if exists public.cancel_request(uuid);
drop function if exists public.busy_slots(text, timestamptz, timestamptz);
drop table if exists public.requests;
drop table if exists public.spaces;
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
drop table if exists public.profiles cascade;
drop function if exists public.is_reviewer();

-- ───────────────────────── tables ─────────────────────────

create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  role         text not null default 'student' check (role in ('student', 'reviewer')),
  created_at   timestamptz not null default now()
);

create table public.spaces (
  id          text primary key,            -- e.g. 'F2-202M' (floor + plan code)
  label       text not null,               -- exactly as printed on the plan
  floor       smallint not null check (floor in (1, 2)),
  code        text not null,
  requestable boolean not null default false
);

create table public.requests (
  id            uuid primary key default gen_random_uuid(),
  client_ref    uuid not null,             -- id of the draft in the app (idempotency)
  requester     uuid not null references public.profiles(id) on delete cascade,
  space_id      text not null references public.spaces(id),
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  purpose       text not null check (char_length(purpose) between 3 and 200),
  attendees     int not null check (attendees between 1 and 40),
  status        text not null default 'pending'
                  check (status in ('pending', 'approved', 'declined', 'cancelled')),
  decision_note text check (char_length(decision_note) <= 200),
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint valid_range check (ends_at > starts_at),
  constraint one_request_per_draft unique (requester, client_ref),

  -- THE double-booking guard: no two approved rows for the same space may overlap.
  constraint no_overlapping_confirmed exclude using gist (
    space_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'approved'),

  -- A person can't have two live requests for the same space and overlapping time.
  constraint no_overlapping_own_requests exclude using gist (
    requester with =,
    space_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('pending', 'approved'))
);

create index requests_space_time on public.requests (space_id, starts_at);
create index requests_requester on public.requests (requester, starts_at);

-- ───────────────────────── helpers ─────────────────────────

create function public.is_reviewer()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'reviewer');
$$;

-- Every new auth user gets a 'student' profile. Reviewers are promoted by hand
-- in the SQL editor (see README) — the app can never change a role.
create function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1), 'Test user'), 60)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Accounts made before this file ran (or before a re-run) get a profile too.
-- Without one they cannot sign in to the app. Re-running resets every role
-- to 'student', so promote the reviewer again afterwards.
insert into public.profiles (id, display_name)
select u.id,
       left(coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), split_part(u.email, '@', 1), 'Test user'), 60)
from auth.users u
on conflict (id) do nothing;

-- ───────────────────────── functions the app calls ─────────────────────────
-- Errors are raised as 'CB_CODE|Message for the person'. The app shows the message.

create function public.submit_request(
  p_client_ref uuid,
  p_space_id   text,
  p_starts_at  timestamptz,
  p_ends_at    timestamptz,
  p_purpose    text,
  p_attendees  int
)
returns public.requests
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_row   public.requests;
  v_start timestamp;   -- school-local wall clock
  v_end   timestamp;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_mins  int;
begin
  if v_uid is null then
    raise exception 'CB_AUTH|Please sign in again.';
  end if;

  -- Same draft sent again (e.g. the first reply was lost): return what we saved.
  select * into v_row from public.requests where requester = v_uid and client_ref = p_client_ref;
  if found then
    return v_row;
  end if;

  if not exists (select 1 from public.spaces where id = p_space_id and requestable) then
    raise exception 'CB_SPACE|This space cannot be requested in the prototype.';
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'CB_TIME|The end time must be after the start time.';
  end if;

  v_start := p_starts_at at time zone 'Asia/Taipei';
  v_end   := p_ends_at   at time zone 'Asia/Taipei';
  v_mins  := extract(epoch from (p_ends_at - p_starts_at))::int / 60;

  if p_starts_at < now() then
    raise exception 'CB_PAST|That start time has already passed.';
  end if;
  if v_start::date > v_today + 14 then
    raise exception 'CB_TOO_FAR|Requests can be made up to 14 days ahead.';
  end if;
  if extract(isodow from v_start) > 5 then
    raise exception 'CB_WEEKEND|Requests are for weekdays only.';
  end if;
  if v_end::date <> v_start::date or v_start::time < '08:00' or v_end::time > '17:00' then
    raise exception 'CB_HOURS|Requests must fit between 08:00 and 17:00 on one day.';
  end if;
  if extract(epoch from p_starts_at)::bigint % 900 <> 0 or extract(epoch from p_ends_at)::bigint % 900 <> 0 then
    raise exception 'CB_STEP|Times must be on 15-minute steps.';
  end if;
  if v_mins < 30 or v_mins > 120 then
    raise exception 'CB_LENGTH|Requests must be from 30 minutes to 2 hours long.';
  end if;
  if char_length(trim(coalesce(p_purpose, ''))) not between 3 and 200 then
    raise exception 'CB_PURPOSE|Say briefly what the space is for (3–200 characters).';
  end if;
  if p_attendees is null or p_attendees not between 1 and 40 then
    raise exception 'CB_ATTENDEES|Number of people must be from 1 to 40.';
  end if;

  -- One space at a time: serialise writers for this space so checks stay true.
  perform pg_advisory_xact_lock(hashtext('campusbook:' || p_space_id));

  if exists (select 1 from public.requests
             where space_id = p_space_id and status = 'approved'
               and tstzrange(starts_at, ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')) then
    raise exception 'CB_TAKEN|This time is already confirmed for someone else. Choose another time.';
  end if;

  if (select count(*) from public.requests
      where requester = v_uid and status = 'pending' and ends_at > now()) >= 3 then
    raise exception 'CB_LIMIT|You already have 3 requests waiting for review.';
  end if;

  begin
    insert into public.requests (client_ref, requester, space_id, starts_at, ends_at, purpose, attendees)
    values (p_client_ref, v_uid, p_space_id, p_starts_at, p_ends_at, trim(p_purpose), p_attendees)
    returning * into v_row;
  exception
    when unique_violation then
      -- The same draft arrived twice at the same moment: return the saved one.
      select * into v_row from public.requests where requester = v_uid and client_ref = p_client_ref;
    when exclusion_violation then
      raise exception 'CB_DUPLICATE|You already have a request for this space that overlaps this time.';
  end;
  return v_row;
end;
$$;

create function public.review_request(p_id uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_space text;
  v_row   public.requests;
  v_auto  int := 0;
begin
  if not public.is_reviewer() then
    raise exception 'CB_FORBIDDEN|Only reviewers can approve or decline requests.';
  end if;
  if p_decision not in ('approved', 'declined') then
    raise exception 'CB_INVALID|Unknown decision.';
  end if;

  select space_id into v_space from public.requests where id = p_id;
  if not found then
    raise exception 'CB_NOT_FOUND|That request no longer exists.';
  end if;

  -- Reviewers deciding on the same space wait for each other here, so the
  -- second one sees the first one's result instead of deadlocking.
  perform pg_advisory_xact_lock(hashtext('campusbook:' || v_space));

  select * into v_row from public.requests where id = p_id for update;
  if v_row.status <> 'pending' then
    raise exception 'CB_ALREADY_DECIDED|This request is already %.', v_row.status;
  end if;
  if p_decision = 'approved' and v_row.starts_at <= now() then
    raise exception 'CB_PAST|This request''s start time has passed, so it can only be declined.';
  end if;

  begin
    update public.requests
       set status = p_decision,
           decision_note = nullif(left(trim(coalesce(p_note, '')), 200), ''),
           decided_by = v_uid,
           decided_at = now(),
           updated_at = now()
     where id = p_id
     returning * into v_row;
  exception when exclusion_violation then
    raise exception 'CB_CONFLICT|This time overlaps a confirmed booking for the same space. Decline it instead.';
  end;

  if p_decision = 'approved' then
    update public.requests
       set status = 'declined',
           decision_note = 'Another request was confirmed for this time.',
           decided_by = v_uid,
           decided_at = now(),
           updated_at = now()
     where space_id = v_row.space_id
       and status = 'pending'
       and id <> v_row.id
       and tstzrange(starts_at, ends_at, '[)') && tstzrange(v_row.starts_at, v_row.ends_at, '[)');
    get diagnostics v_auto = row_count;
  end if;

  return to_jsonb(v_row) || jsonb_build_object('auto_declined', v_auto);
end;
$$;

create function public.cancel_request(p_id uuid)
returns public.requests
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.requests;
begin
  select * into v_row from public.requests where id = p_id for update;
  if not found or v_row.requester is distinct from v_uid then
    raise exception 'CB_NOT_FOUND|Request not found.';   -- same message: don't reveal others' requests
  end if;
  if v_row.status not in ('pending', 'approved') then
    raise exception 'CB_ALREADY_DECIDED|This request is already %.', v_row.status;
  end if;
  if v_row.ends_at <= now() then
    raise exception 'CB_PAST|This booking has already ended.';
  end if;
  update public.requests
     set status = 'cancelled', updated_at = now()
   where id = p_id
   returning * into v_row;
  return v_row;
end;
$$;

-- Who has a space when — without saying who or why.
create function public.busy_slots(p_space_id text, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz, status text, mine boolean)
language sql stable security definer set search_path = public, pg_temp
as $$
  select r.starts_at, r.ends_at, r.status, r.requester = auth.uid()
    from public.requests r
   where auth.uid() is not null
     and r.space_id = p_space_id
     and r.status in ('pending', 'approved')
     and r.starts_at < p_to
     and r.ends_at > p_from
     and p_to - p_from <= interval '31 days'
   order by r.starts_at;
$$;

-- ───────────────────────── permissions ─────────────────────────

alter table public.profiles enable row level security;
alter table public.spaces   enable row level security;
alter table public.requests enable row level security;

create policy "own profile, or reviewer sees all" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_reviewer());

create policy "signed-in users read spaces" on public.spaces
  for select to authenticated using (true);

create policy "own requests, or reviewer sees all" on public.requests
  for select to authenticated using (requester = auth.uid() or public.is_reviewer());

-- No insert/update/delete policies on purpose. Also remove the privileges, so
-- direct writes fail even if a policy is added by mistake later.
revoke all on public.profiles, public.spaces, public.requests from anon;
revoke insert, update, delete, truncate on public.profiles, public.spaces, public.requests from authenticated;
grant select on public.profiles, public.spaces, public.requests to authenticated;

revoke execute on function public.submit_request(uuid, text, timestamptz, timestamptz, text, int) from public, anon;
revoke execute on function public.review_request(uuid, text, text) from public, anon;
revoke execute on function public.cancel_request(uuid) from public, anon;
revoke execute on function public.busy_slots(text, timestamptz, timestamptz) from public, anon;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.submit_request(uuid, text, timestamptz, timestamptz, text, int) to authenticated;
grant execute on function public.review_request(uuid, text, text) to authenticated;
grant execute on function public.cancel_request(uuid) to authenticated;
grant execute on function public.busy_slots(text, timestamptz, timestamptz) to authenticated;
grant execute on function public.is_reviewer() to authenticated;
