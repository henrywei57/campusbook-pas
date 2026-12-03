-- CampusBook: cross-user checks for the LIVE Supabase project.
-- Paste into Supabase -> SQL Editor and run. Supabase warns about a table without RLS:
-- that is the temporary `results` table below, which disappears when the session ends.
-- Each check acts as a signed-out visitor, Student One, Student Two or the Reviewer by
-- setting the same role and user id the app's sign-in would. If you re-create the test
-- accounts, put their new user ids on the `do $t$ declare ...` line (s1, s2, rv).
-- Test requests use the purpose 'TEST request' and are deleted at the end (check 40).
-- Expected last line: "42 of 42 passed". Results: docs/test-log.md
create temp table results (n serial, test text, expected text, actual text, pass boolean);
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Taipei')::date $$;
create function pg_temp.wd(n int) returns date language sql stable as $$ select d::date from generate_series(pg_temp.today() + 1, pg_temp.today() + 40, interval '1 day') d where extract(isodow from d) < 6 order by d offset n limit 1 $$;
create function pg_temp.sat() returns date language sql stable as $$ select d::date from generate_series(pg_temp.today() + 1, pg_temp.today() + 8, interval '1 day') d where extract(isodow from d) = 6 order by d limit 1 $$;
create function pg_temp.ts(d date, t text) returns timestamptz language sql stable as $$ select (d + t::time) at time zone 'Asia/Taipei' $$;
create function pg_temp.sub(p_space text, p_d date, p_from text, p_to text, p_ref uuid) returns text language sql stable as $$ select format('select status || %L || id::text from public.submit_request(%L, %L, %L, %L, %L, 4)', ' ', p_ref, p_space, pg_temp.ts(p_d, p_from), pg_temp.ts(p_d, p_to), 'TEST request') $$;
create function pg_temp.rev(p_id uuid, p_dec text) returns text language sql stable as $$ select format('select (x ->> %L) || %L || (x ->> %L) from (select public.review_request(%L, %L, %L) as x) s', 'status', ' auto_declined=', 'auto_declined', p_id, p_dec, 'TEST note') $$;
create function pg_temp.run(p_test text, p_role text, p_uid uuid, p_sql text, p_expect text) returns text language plpgsql as $$ declare me text := current_user; v text; o text; begin begin perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true); perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true); if p_role <> 'owner' then execute format('set local role %I', p_role); end if; execute p_sql into v; o := 'OK ' || coalesce(v, ''); execute format('set local role %I', me); exception when others then o := 'ERR ' || sqlerrm; end; execute format('set local role %I', me); insert into pg_temp.results (test, expected, actual, pass) values (p_test, p_expect, o, o like p_expect || '%'); return o; end $$;
do $t$ declare s1 uuid := '47a8486c-ad47-4c18-bcf0-d8c5919637c2'; s2 uuid := '43863911-3eb8-4ad4-9bd3-7af6b48da51a'; rv uuid := 'd979567f-b729-4963-91d1-0b79f6c2da61'; d0 date := pg_temp.wd(0); d1 date := pg_temp.wd(1); ra uuid; rb uuid; rc uuid; r1 text; r2 text; k uuid := gen_random_uuid();
begin perform pg_temp.run('01 Signed-out visitor cannot send a request', 'anon', null, pg_temp.sub('F2-202S', d0, '10:00', '11:00', gen_random_uuid()), 'ERR permission denied');
perform pg_temp.run('02 Signed-out visitor cannot read the space list', 'anon', null, 'select count(*)::text from public.spaces', 'ERR permission denied');
perform pg_temp.run('03 Signed-in student can read all 83 spaces', 'authenticated', s1, 'select count(*)::text from public.spaces', 'OK 83');
r1 := pg_temp.run('04 Student One requests Computer Lab 202S 10:00-11:00: saved as pending, not confirmed', 'authenticated', s1, pg_temp.sub('F2-202S', d0, '10:00', '11:00', gen_random_uuid()), 'OK pending'); ra := split_part(r1, ' ', 3)::uuid;
r2 := pg_temp.run('05 Student Two requests an overlapping 10:30-11:30: also pending', 'authenticated', s2, pg_temp.sub('F2-202S', d0, '10:30', '11:30', gen_random_uuid()), 'OK pending'); rb := split_part(r2, ' ', 3)::uuid;
perform pg_temp.run('06 Student Two cannot see the request of Student One', 'authenticated', s2, format('select count(*)::text from public.requests where id = %L', ra), 'OK 0');
perform pg_temp.run('07 Student Two sees which times are busy but not who asked', 'authenticated', s2, format('select string_agg(status || %L || mine::text, %L order by starts_at) from public.busy_slots(%L, %L, %L)', ':', ',', 'F2-202S', pg_temp.ts(d0, '08:00'), pg_temp.ts(d0, '17:00')), 'OK pending:false,pending:true');
perform pg_temp.run('08 Student One cannot approve their own request', 'authenticated', s1, pg_temp.rev(ra, 'approved'), 'ERR CB_FORBIDDEN');
perform pg_temp.run('09 Student Two cannot approve the request of Student One', 'authenticated', s2, pg_temp.rev(ra, 'approved'), 'ERR CB_FORBIDDEN');
perform pg_temp.run('10 Student Two cannot cancel the request of Student One', 'authenticated', s2, format('select status from public.cancel_request(%L)', ra), 'ERR CB_NOT_FOUND');
perform pg_temp.run('11 Student Two cannot approve by writing to the table directly', 'authenticated', s2, format('update public.requests set status = %L where id = %L returning status', 'approved', ra), 'ERR permission denied');
perform pg_temp.run('12 Student Two cannot insert a confirmed booking directly', 'authenticated', s2, format('insert into public.requests (client_ref, requester, space_id, starts_at, ends_at, purpose, attendees, status) values (%L, %L, %L, %L, %L, %L, 4, %L) returning status', gen_random_uuid(), s2, 'F2-202S', pg_temp.ts(d0, '13:00'), pg_temp.ts(d0, '14:00'), 'TEST request', 'approved'), 'ERR permission denied');
perform pg_temp.run('13 Student Two cannot make themselves a reviewer', 'authenticated', s2, format('update public.profiles set role = %L where id = %L returning role', 'reviewer', s2), 'ERR permission denied');
perform pg_temp.run('14 Student Two only sees their own profile', 'authenticated', s2, 'select count(*)::text from public.profiles', 'OK 1');
perform pg_temp.run('15 Reviewer sees both pending requests', 'authenticated', rv, format('select count(*)::text from public.requests where id in (%L, %L) and status = %L', ra, rb, 'pending'), 'OK 2');
perform pg_temp.run('16 Reviewer approves Student One: confirmed, overlapping request declined automatically', 'authenticated', rv, pg_temp.rev(ra, 'approved'), 'OK approved auto_declined=1');
perform pg_temp.run('17 Student Two sees their request declined with the reason', 'authenticated', s2, format('select status || %L || decision_note from public.requests where id = %L', ': ', rb), 'OK declined: Another request was confirmed');
perform pg_temp.run('18 Student One sees the confirmed booking from the shared database', 'authenticated', s1, format('select status from public.requests where id = %L', ra), 'OK approved');
perform pg_temp.run('19 Approving the same request again is refused', 'authenticated', rv, pg_temp.rev(ra, 'approved'), 'ERR CB_ALREADY_DECIDED');
perform pg_temp.run('20 Student Two cannot request a time that is already confirmed', 'authenticated', s2, pg_temp.sub('F2-202S', d0, '10:45', '11:15', gen_random_uuid()), 'ERR CB_TAKEN');
perform pg_temp.run('21 The database refuses a second overlapping confirmed booking even when the app is bypassed', 'owner', null, format('insert into public.requests (client_ref, requester, space_id, starts_at, ends_at, purpose, attendees, status) values (%L, %L, %L, %L, %L, %L, 4, %L) returning status', gen_random_uuid(), s2, 'F2-202S', pg_temp.ts(d0, '10:30'), pg_temp.ts(d0, '11:30'), 'TEST request', 'approved'), 'ERR conflicting key value violates exclusion constraint');
perform pg_temp.run('22 Student One cancels their confirmed booking', 'authenticated', s1, format('select status from public.cancel_request(%L)', ra), 'OK cancelled');
perform pg_temp.run('23 After the cancellation Student Two can request that time', 'authenticated', s2, pg_temp.sub('F2-202S', d0, '10:45', '11:15', gen_random_uuid()), 'OK pending');
r1 := pg_temp.run('24a Student One sends a draft for Meeting Room 2', 'authenticated', s1, pg_temp.sub('F2-203M', d0, '09:00', '09:30', k), 'OK pending');
r2 := pg_temp.run('24b The same draft is sent again after a lost reply', 'authenticated', s1, pg_temp.sub('F2-203M', d0, '09:00', '09:30', k), 'OK pending');
insert into pg_temp.results (test, expected, actual, pass) values ('24c The retry returned the same saved request, no duplicate', 'same id', case when r1 = r2 then 'same id' else 'different' end, r1 = r2);
perform pg_temp.run('25 End before start is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', d0, '11:00', '10:00', gen_random_uuid()), 'ERR CB_TIME');
perform pg_temp.run('26 07:00-08:00 before school hours is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', d0, '07:00', '08:00', gen_random_uuid()), 'ERR CB_HOURS');
perform pg_temp.run('27 16:30-17:30 after school hours is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', d0, '16:30', '17:30', gen_random_uuid()), 'ERR CB_HOURS');
perform pg_temp.run('28 10:05 start, not on a 15-minute step, is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', d0, '10:05', '11:05', gen_random_uuid()), 'ERR CB_STEP');
perform pg_temp.run('29 15 minutes, too short, is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', d0, '10:00', '10:15', gen_random_uuid()), 'ERR CB_LENGTH');
perform pg_temp.run('30 3 hours, too long, is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', d0, '10:00', '13:00', gen_random_uuid()), 'ERR CB_LENGTH');
perform pg_temp.run('31 A Saturday is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', pg_temp.sat(), '10:00', '11:00', gen_random_uuid()), 'ERR CB_WEEKEND');
perform pg_temp.run('32 More than 14 days ahead is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', pg_temp.wd(15), '10:00', '11:00', gen_random_uuid()), 'ERR CB_TOO_FAR');
perform pg_temp.run('33 A time that has already passed is rejected', 'authenticated', s2, pg_temp.sub('F2-204M', pg_temp.today() - 1, '10:00', '11:00', gen_random_uuid()), 'ERR CB_PAST');
perform pg_temp.run('34 A classroom that is not requestable is rejected', 'authenticated', s2, pg_temp.sub('F1-120C', d0, '10:00', '11:00', gen_random_uuid()), 'ERR CB_SPACE');
r1 := pg_temp.run('35 Student Two requests Media Center 13:00-14:00', 'authenticated', s2, pg_temp.sub('F1-101M', d0, '13:00', '14:00', gen_random_uuid()), 'OK pending'); rc := split_part(r1, ' ', 3)::uuid;
perform pg_temp.run('36 Student Two cannot hold two overlapping requests for one space', 'authenticated', s2, pg_temp.sub('F1-101M', d0, '13:30', '14:30', gen_random_uuid()), 'ERR CB_DUPLICATE');
perform pg_temp.run('37 Student Two sends a third pending request', 'authenticated', s2, pg_temp.sub('F1-103A', d1, '08:00', '09:00', gen_random_uuid()), 'OK pending');
perform pg_temp.run('38 A fourth pending request is refused, limit is 3', 'authenticated', s2, pg_temp.sub('F1-105A', d1, '08:00', '09:00', gen_random_uuid()), 'ERR CB_LIMIT');
perform pg_temp.run('39 Reviewer declines a request with a note', 'authenticated', rv, pg_temp.rev(rc, 'declined'), 'OK declined auto_declined=0');
end $t$;
delete from public.requests where purpose = 'TEST request';
insert into pg_temp.results (test, expected, actual, pass) select '40 All test requests were removed afterwards', 'OK 0', 'OK ' || count(*), count(*) = 0 from public.requests;
select (select count(*) from pg_temp.results where pass)::text || ' of ' || (select count(*) from pg_temp.results)::text || ' passed' as summary, (select json_agg(json_build_array(n, pass, test, actual) order by n) from pg_temp.results)::text as details;
