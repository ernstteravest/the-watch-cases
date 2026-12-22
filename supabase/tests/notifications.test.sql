-- Checks for step 15: notifications.
-- Run on a TEST database after the other test files (reuses their accounts).
\set ON_ERROR_STOP 1

-- Only the server records alerts; repeats within the period are counted.
set role service_role;
do $$
declare r record;
begin
  select * into r from public.record_notification('checkout_failed', '', 'Afrekenen mislukt', 'details', interval '1 hour');
  if r.id is null or r.previous_repeats <> 0 then raise exception 'first alert not recorded'; end if;
  select * into r from public.record_notification('checkout_failed', '', 'Afrekenen mislukt', 'details', interval '1 hour');
  if r.id is not null then raise exception 'FAIL: repeat recorded as new alert'; end if;
  perform public.record_notification('checkout_failed', '', 'Afrekenen mislukt', 'details', interval '1 hour');
  if (select repeat_count from public.notifications where kind = 'checkout_failed') <> 2 then raise exception 'repeats not counted'; end if;
  -- Another key (e.g. another order) is its own alert.
  select * into r from public.record_notification('payment_unprocessed', 'cs_1', 'Betaling', 'x', interval '1 hour');
  if r.id is null then raise exception 'payment alert not recorded'; end if;
  select * into r from public.record_notification('payment_unprocessed', 'cs_2', 'Betaling', 'x', interval '1 hour');
  if r.id is null then raise exception 'other key treated as repeat'; end if;
  -- After the period: a new alert that mentions the repeats.
  update public.notifications set created_at = now() - interval '2 hours' where kind = 'checkout_failed';
  select * into r from public.record_notification('checkout_failed', '', 'Afrekenen mislukt', 'details', interval '1 hour');
  if r.id is null or r.previous_repeats <> 2 then raise exception 'repeats not reported in next alert'; end if;
  update public.notifications set status = 'skipped' where id = r.id;
  begin perform public.record_notification('unknown', '', 'x', 'x', interval '1 hour'); raise exception 'FAIL: unknown kind';
  exception when check_violation then null; end;
  if (select public.notification_weekly(now() - interval '7 days', now()) ->> 'problems') is null then raise exception 'weekly figures missing'; end if;
  if ((public.notification_weekly(now() - interval '7 days', now() + interval '1 minute') -> 'problems' ->> 'checkout_failed')::int) <> 4 then raise exception 'weekly problem count wrong'; end if;
end $$;
reset role;

-- Default settings exist.
do $$ begin
  if (select value ->> 'recipient' from public.site_settings where key = 'notifications') <> 'thewatchcases@gmail.com' then raise exception 'default settings missing'; end if;
end $$;

-- Visitors and administrators can't record alerts or read the figures.
set role anon;
set request.jwt.claims to '';
do $$ begin
  begin perform public.record_notification('test', '', 'x', 'x', interval '1 hour'); raise exception 'FAIL: visitor recorded alert';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.notifications; raise exception 'FAIL: visitor reads notifications';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000011","aal":"aal2"}';
do $$ begin
  -- A co-founder reads them...
  if (select count(*) from public.notifications) < 3 then raise exception 'co-founder cannot read notifications'; end if;
  -- ...but can't write them or use the server functions.
  begin insert into public.notifications (kind, subject, body) values ('test', 'x', 'x'); raise exception 'FAIL: co-founder inserted';
  exception when insufficient_privilege then null; end;
  begin update public.notifications set status = 'sent'; raise exception 'FAIL: co-founder updated';
  exception when insufficient_privilege then null; end;
  begin perform public.notification_weekly(now() - interval '7 days', now()); raise exception 'FAIL: co-founder read weekly figures';
  exception when insufficient_privilege then null; end;
  -- Settings: readable, but only the owner changes them.
  if not exists (select 1 from public.site_settings where key = 'notifications') then raise exception 'co-founder cannot read settings'; end if;
  update public.site_settings set value = '{"recipient":"x@example.com","off":[]}' where key = 'notifications';
  if (select value ->> 'recipient' from public.site_settings where key = 'notifications') = 'x@example.com' then raise exception 'FAIL: co-founder changed settings'; end if;
end $$;
reset role;

-- Without two-step login nothing can be read.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000011","aal":"aal1"}';
do $$ begin
  if exists (select 1 from public.notifications) then raise exception 'FAIL: read without 2FA'; end if;
end $$;
reset role;

-- The owner changes the settings.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}';
update public.site_settings set value = '{"recipient":"winkel@example.com","off":["weekly_summary"]}' where key = 'notifications';
do $$ begin
  if (select value ->> 'recipient' from public.site_settings where key = 'notifications') <> 'winkel@example.com' then raise exception 'owner could not change settings'; end if;
end $$;
reset role;

select 'ALL NOTIFICATION TESTS PASSED';
