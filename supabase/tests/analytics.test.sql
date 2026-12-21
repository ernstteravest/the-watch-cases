-- Checks for step 8: the daily secret for visitor statistics.
-- Run on a TEST database after the other test files.
\set ON_ERROR_STOP 1

-- Visitors and administrators can't read or create the secret.
set role anon;
do $$ begin
  begin perform public.analytics_salt_for_today(); raise exception 'FAIL: anon got the daily secret';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.analytics_salts; raise exception 'FAIL: anon read secrets';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}';
do $$ begin
  begin perform public.analytics_salt_for_today(); raise exception 'FAIL: owner got the daily secret';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- The website server gets one stable secret per day; older days are deleted.
set role service_role;
do $$
declare a text; b text;
begin
  a := public.analytics_salt_for_today();
  b := public.analytics_salt_for_today();
  if a is null or length(a) < 60 then raise exception 'secret too short'; end if;
  if a <> b then raise exception 'secret changed within the day'; end if;
end $$;
reset role;
insert into public.analytics_salts (day, salt) values (current_date - 2, 'old');
set role service_role;
do $$ begin
  perform public.analytics_salt_for_today();
end $$;
reset role;
do $$ begin
  if exists (select 1 from public.analytics_salts where salt = 'old') then raise exception 'FAIL: old secret kept'; end if;
end $$;

-- Events: only the server writes them.
set role anon;
do $$ begin
  begin insert into public.analytics_events (type, path) values ('page_view', '/nl'); raise exception 'FAIL: anon wrote an event';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role service_role;
insert into public.analytics_events (type, path, locale, device, country, visitor_hash) values ('page_view', '/nl', 'nl', 'mobile', 'NL', repeat('a', 64));
reset role;

select 'ALL ANALYTICS TESTS PASSED' as result;
