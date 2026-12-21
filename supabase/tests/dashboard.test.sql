-- Checks for step 9: dashboard figures and who may see them.
-- Run on a TEST database after the other test files (reuses their accounts and orders).
\set ON_ERROR_STOP 1

-- Start from an empty statistics table (earlier test files add a few events).
delete from public.analytics_events;

-- Sample statistics: 2 visitors today (one from instagram), 1 yesterday.
insert into public.analytics_events (type, path, referrer_host, utm_source, device, country, visitor_hash, created_at) values
  ('page_view', '/', null, 'instagram', 'mobile', 'NL', 'v1', now()),
  ('page_view', '/ontwerp', null, null, 'mobile', 'NL', 'v1', now()),
  ('configurator_open', '/ontwerp', null, null, 'mobile', 'NL', 'v1', now()),
  ('add_to_cart', '/ontwerp', null, null, 'mobile', 'NL', 'v1', now()),
  ('page_view', '/', 'google.com', null, 'desktop', 'BE', 'v2', now()),
  ('page_view', '/', null, null, 'desktop', 'DE', 'v3', now() - interval '1 day');

-- Visitors and support staff can't read the figures they have no rights for.
set role anon;
do $$ begin
  begin perform public.dashboard_sales(now() - interval '7 days', now()); raise exception 'FAIL: anon saw sales';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Editor: statistics yes, sales no.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000c","aal":"aal2"}';
do $$
declare t jsonb;
begin
  t := public.dashboard_traffic(now() - interval '7 days', now() + interval '1 minute');
  if (t ->> 'visitors')::int <> 3 then raise exception 'expected 3 visitor-days, got %', t ->> 'visitors'; end if;
  if (t ->> 'page_views')::int <> 4 then raise exception 'expected 4 page views, got %', t ->> 'page_views'; end if;
  if (t -> 'funnel' ->> 'configurator')::int <> 1 or (t -> 'funnel' ->> 'cart')::int <> 1 then raise exception 'funnel wrong: %', t -> 'funnel'; end if;
  if (t -> 'top' -> 'sources' -> 0 ->> 'label') is null then raise exception 'no sources'; end if;
  if not (t -> 'top' -> 'sources') @> '[{"label":"google","n":1}]' then raise exception 'google source missing: %', t -> 'top' -> 'sources'; end if;
  if not (t -> 'top' -> 'sources') @> '[{"label":"instagram","n":1}]' then raise exception 'instagram source missing: %', t -> 'top' -> 'sources'; end if;
  if not (t -> 'top' -> 'pages') @> '[{"label":"/","n":3}]' then raise exception 'top page wrong: %', t -> 'top' -> 'pages'; end if;
  if jsonb_array_length(t -> 'by_day') < 7 then raise exception 'days missing'; end if;
  begin perform public.dashboard_sales(now() - interval '7 days', now()); raise exception 'FAIL: editor saw sales';
  exception when insufficient_privilege then null; end;
  begin perform public.dashboard_designs(now() - interval '7 days', now()); raise exception 'FAIL: editor saw designs';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Support: sales yes (orders.read), statistics no.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000d","aal":"aal2"}';
do $$
declare s jsonb; d jsonb;
begin
  s := public.dashboard_sales(now() - interval '30 days', now() + interval '1 minute');
  if (s ->> 'orders')::int < 1 then raise exception 'expected paid orders, got %', s; end if;
  if (s ->> 'revenue_cents')::int <= 0 then raise exception 'no revenue'; end if;
  if (s ->> 'refunded_cents')::int <> 30000 then raise exception 'expected 300.00 refunded, got %', s ->> 'refunded_cents'; end if;
  d := public.dashboard_designs(now() - interval '30 days', now() + interval '1 minute');
  if (d ->> 'boxes')::int < 1 then raise exception 'no boxes in designs: %', d; end if;
  if not (d -> 'top' ? 'models') then raise exception 'no models: %', d; end if;
  begin perform public.dashboard_traffic(now() - interval '7 days', now()); raise exception 'FAIL: support saw statistics';
  exception when insufficient_privilege then null; end;
  begin perform public.dashboard_sales(now(), now() - interval '1 day'); raise exception 'FAIL: reversed period accepted';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;

-- Without two-step login: nothing.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal1"}';
do $$ begin
  begin perform public.dashboard_sales(now() - interval '7 days', now()); raise exception 'FAIL: sales without MFA';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'ALL DASHBOARD TESTS PASSED' as result;
