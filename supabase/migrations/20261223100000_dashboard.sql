-- ─────────────────────────────────────────────────────────────────────────────
--  Step 9: dashboard figures for /beheer.
--  Three read-only summary functions, so the dashboard receives totals
--  instead of every row. Each checks the administrator's rights itself:
--    dashboard_sales / dashboard_designs → orders.read
--    dashboard_traffic                   → analytics.view
--  Days are counted in Amsterdam time. Run after
--  20261222100000_analytics_daily_salt.sql. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- Orders that were paid (later steps and refunds included), by payment time.
create or replace function public.dashboard_sales(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  len interval := p_to - p_from;
  result jsonb;
begin
  if not public.has_permission('orders.read') then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_to <= p_from or len > interval '400 days' then
    raise exception 'invalid period' using errcode = 'invalid_parameter_value';
  end if;

  with paid as (
    select o.id, o.total_cents, o.paid_at
    from public.orders o
    where o.paid_at >= p_from and o.paid_at < p_to
  ),
  previous as (
    select count(*) as n, coalesce(sum(o.total_cents), 0) as revenue
    from public.orders o
    where o.paid_at >= p_from - len and o.paid_at < p_from
  ),
  refunds as (
    select coalesce(sum(p.amount_cents), 0) as cents
    from public.payments p
    where p.kind = 'refund' and p.status in ('pending', 'succeeded')
      and p.created_at >= p_from and p.created_at < p_to
  ),
  boxes as (
    select coalesce(sum(i.quantity), 0) as n
    from public.order_items i join paid on paid.id = i.order_id
  ),
  days as (
    select d::date as day
    from generate_series((p_from at time zone 'Europe/Amsterdam')::date,
                         ((p_to - interval '1 second') at time zone 'Europe/Amsterdam')::date,
                         interval '1 day') d
  ),
  by_day as (
    select days.day,
           count(paid.id) as orders,
           coalesce(sum(paid.total_cents), 0) as revenue_cents
    from days
    left join paid on (paid.paid_at at time zone 'Europe/Amsterdam')::date = days.day
    group by days.day
    order by days.day
  )
  select jsonb_build_object(
    'orders', (select count(*) from paid),
    'revenue_cents', (select coalesce(sum(total_cents), 0) from paid),
    'refunded_cents', (select cents from refunds),
    'boxes', (select n from boxes),
    'previous_orders', (select n from previous),
    'previous_revenue_cents', (select revenue from previous),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'orders', orders, 'revenue_cents', revenue_cents) order by day) from by_day), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- Visitors, pages, sources, devices, countries and the path to an order.
-- A visitor code changes every day, so "visitors" = unique visitors per day, added up.
create or replace function public.dashboard_traffic(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  len interval := p_to - p_from;
  result jsonb;
begin
  if not public.has_permission('analytics.view') then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_to <= p_from or len > interval '400 days' then
    raise exception 'invalid period' using errcode = 'invalid_parameter_value';
  end if;

  with ev as (
    select e.*, (e.created_at at time zone 'Europe/Amsterdam')::date as day
    from public.analytics_events e
    where e.created_at >= p_from and e.created_at < p_to
  ),
  views as (select * from ev where type = 'page_view'),
  -- One row per visitor per day, with where they first came from that day.
  visits as (
    select distinct on (visitor_hash, day) visitor_hash, day, device, country,
           -- "instagram.com", "l.instagram.com" and utm_source=Instagram all count as "instagram".
           coalesce(
             nullif(lower(trim(utm_source)), ''),
             regexp_replace(regexp_replace(referrer_host, '^(www|m|l|lm)\.', ''), '\.(com|nl|be|de|net|org|co\.uk)$', '')
           ) as source, utm_campaign
    from views
    where visitor_hash is not null
    order by visitor_hash, day, (referrer_host is null and utm_source is null), created_at
  ),
  step as (
    select type, count(distinct (visitor_hash, day)) as n
    from ev
    where visitor_hash is not null
    group by type
  ),
  days as (
    select d::date as day
    from generate_series((p_from at time zone 'Europe/Amsterdam')::date,
                         ((p_to - interval '1 second') at time zone 'Europe/Amsterdam')::date,
                         interval '1 day') d
  ),
  by_day as (
    select days.day,
           (select count(*) from visits v where v.day = days.day) as visitors,
           (select count(*) from views w where w.day = days.day) as page_views
    from days
  ),
  previous as (
    select count(distinct (e.visitor_hash, (e.created_at at time zone 'Europe/Amsterdam')::date)) as visitors
    from public.analytics_events e
    where e.type = 'page_view' and e.created_at >= p_from - len and e.created_at < p_from
  ),
  top as (
    select 'pages' as kind, path as label, count(*) as n from views group by path
    union all
    select 'sources', coalesce(source, 'direct'), count(*) from visits group by 2
    union all
    select 'campaigns', utm_campaign, count(*) from visits where utm_campaign is not null group by 2
    union all
    select 'devices', coalesce(device, 'unknown'), count(*) from visits group by 2
    union all
    select 'countries', coalesce(country, 'unknown'), count(*) from visits group by 2
  ),
  ranked as (
    select kind, label, n, row_number() over (partition by kind order by n desc, label) as r from top
  )
  select jsonb_build_object(
    'visitors', (select count(*) from visits),
    'page_views', (select count(*) from views),
    'previous_visitors', (select visitors from previous),
    'funnel', jsonb_build_object(
      'visitors', (select count(*) from visits),
      'configurator', coalesce((select n from step where type = 'configurator_open'), 0),
      'cart', coalesce((select n from step where type = 'add_to_cart'), 0),
      'checkout', coalesce((select n from step where type = 'checkout_start'), 0),
      'paid', (select count(*) from ev where type = 'order_paid')
    ),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'visitors', visitors, 'page_views', page_views) order by day) from by_day), '[]'::jsonb),
    'top', coalesce((
      select jsonb_object_agg(kind, items) from (
        select kind, jsonb_agg(jsonb_build_object('label', label, 'n', n) order by r) as items
        from ranked where r <= 10 group by kind
      ) t
    ), '{}'::jsonb)
  ) into result;
  return result;
end;
$$;

-- What customers choose: models, colours, engraving and logo, from paid orders.
create or replace function public.dashboard_designs(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.has_permission('orders.read') then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then
    raise exception 'invalid period' using errcode = 'invalid_parameter_value';
  end if;

  with items as (
    select i.quantity, i.product_slug, i.product_name,
           i.configuration ->> 'exterior' as exterior,
           i.configuration ->> 'interior' as interior,
           i.configuration -> 'logo' ->> 'mode' as logo_mode,
           coalesce(nullif(trim(i.engraving_text), ''), nullif(trim(i.configuration -> 'personalization' ->> 'text'), '')) is not null as engraved
    from public.order_items i
    join public.orders o on o.id = i.order_id
    where o.paid_at >= p_from and o.paid_at < p_to
  ),
  top as (
    select 'models' as kind, product_name as label, sum(quantity) as n from items group by product_name
    union all
    select 'exteriors', exterior, sum(quantity) from items where exterior is not null group by exterior
    union all
    select 'interiors', interior, sum(quantity) from items where interior is not null group by interior
    union all
    select 'combinations', exterior || '|' || interior, sum(quantity) from items where exterior is not null and interior is not null group by 2
    union all
    select 'logos', logo_mode, sum(quantity) from items where logo_mode is not null group by logo_mode
  ),
  ranked as (
    select kind, label, n, row_number() over (partition by kind order by n desc, label) as r from top
  )
  select jsonb_build_object(
    'boxes', (select coalesce(sum(quantity), 0) from items),
    'engraved', (select coalesce(sum(quantity), 0) from items where engraved),
    'with_logo', (select coalesce(sum(quantity), 0) from items where logo_mode is not null),
    'top', coalesce((
      select jsonb_object_agg(kind, list) from (
        select kind, jsonb_agg(jsonb_build_object('label', label, 'n', n) order by r) as list
        from ranked where r <= 8 group by kind
      ) t
    ), '{}'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.dashboard_sales(timestamptz, timestamptz) from public, anon;
revoke all on function public.dashboard_traffic(timestamptz, timestamptz) from public, anon;
revoke all on function public.dashboard_designs(timestamptz, timestamptz) from public, anon;
grant execute on function public.dashboard_sales(timestamptz, timestamptz) to authenticated;
grant execute on function public.dashboard_traffic(timestamptz, timestamptz) to authenticated;
grant execute on function public.dashboard_designs(timestamptz, timestamptz) to authenticated;
