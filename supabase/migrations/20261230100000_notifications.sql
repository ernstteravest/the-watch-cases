-- ─────────────────────────────────────────────────────────────────────────────
--  Step 15: notifications
--
--   • Every alert and summary e-mailed to the shop (problems, the daily check,
--     the weekly summary, test messages) is kept in `notifications`, also
--     when e-mail isn't set up yet, so it can be read on /beheer/meldingen.
--   • Only the server writes them (service role). Administrators with
--     notifications.read (owner and co-founder) may read them.
--   • record_notification() decides whether an alert is sent: one per kind
--     (and key) per period; repeats in between are counted.
--   • notification_weekly() gives the figures for the weekly summary.
--   • Settings (recipient, alerts switched off) are the site setting
--     "notifications", changed by the owner (settings.manage).
--  The e-mails contain order numbers and links, no customer details.
--  Run after 20261229100000_configurator_colors.sql. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in (
                  'payment_unprocessed', 'confirmation_failed', 'refund_problem', 'checkout_failed',
                  'daily_check', 'weekly_summary', 'test')),
  dedupe_key    text not null default '' check (char_length(dedupe_key) <= 200),
  subject       text not null check (char_length(subject) between 1 and 200),
  body          text not null check (char_length(body) <= 20000),
  -- pending: being sent · sent · skipped (e-mail not set up) · failed · off (switched off in the settings)
  status        text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'failed', 'off')),
  recipient     text check (char_length(recipient) <= 254),
  -- Times the same problem happened again within the period (no extra e-mail).
  repeat_count  integer not null default 0 check (repeat_count >= 0),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  sent_at       timestamptz
);
create index if not exists notifications_created_idx on public.notifications (created_at desc);
create index if not exists notifications_kind_idx on public.notifications (kind, dedupe_key, created_at desc);

-- Records an alert unless the same kind (and key) was recorded within p_window.
-- Returns the new row's id plus how often the previous alert repeated
-- (to mention in this e-mail), or null id when this one is a repeat.
create or replace function public.record_notification(
  p_kind text, p_key text, p_subject text, p_body text, p_window interval
)
returns table (id uuid, previous_repeats integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent public.notifications%rowtype;
  new_id uuid;
begin
  -- One at a time per kind, so two simultaneous errors give one e-mail.
  perform pg_advisory_xact_lock(hashtext('notification:' || p_kind || ':' || coalesce(p_key, '')));
  select n.* into recent
  from public.notifications n
  where n.kind = p_kind and n.dedupe_key = coalesce(p_key, '')
  order by n.created_at desc
  limit 1;

  if found and recent.created_at > now() - p_window then
    update public.notifications n
      set repeat_count = n.repeat_count + 1, last_seen_at = now()
      where n.id = recent.id;
    return query select null::uuid, 0;
    return;
  end if;

  insert into public.notifications (kind, dedupe_key, subject, body)
  values (p_kind, coalesce(p_key, ''), left(p_subject, 200), left(p_body, 20000))
  returning notifications.id into new_id;
  return query select new_id, coalesce(recent.repeat_count, 0);
end;
$$;
revoke all on function public.record_notification(text, text, text, text, interval) from public, anon, authenticated;
grant execute on function public.record_notification(text, text, text, text, interval) to service_role;

-- Figures for the weekly summary (server only). Days in Amsterdam time.
create or replace function public.notification_weekly(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with paid as (
    select o.id, o.total_cents, o.discount_code_id
    from public.orders o
    where o.paid_at >= p_from and o.paid_at < p_to
  ),
  previous as (
    select count(*) as n, coalesce(sum(o.total_cents), 0) as revenue
    from public.orders o
    where o.paid_at >= p_from - (p_to - p_from) and o.paid_at < p_from
  ),
  items as (
    select i.quantity, i.product_name,
           i.configuration ->> 'exterior' as exterior,
           i.configuration ->> 'interior' as interior
    from public.order_items i join paid on paid.id = i.order_id
  ),
  visits as (
    select count(distinct (e.visitor_hash, (e.created_at at time zone 'Europe/Amsterdam')::date)) as n
    from public.analytics_events e
    where e.type = 'page_view' and e.visitor_hash is not null and e.created_at >= p_from and e.created_at < p_to
  ),
  open_orders as (
    select o.status::text as status, count(*) as n
    from public.orders o
    where o.status in ('paid', 'in_production', 'shipped')
    group by o.status
  ),
  problems as (
    select n.kind, count(*) + coalesce(sum(n.repeat_count), 0) as n
    from public.notifications n
    where n.kind in ('payment_unprocessed', 'confirmation_failed', 'refund_problem', 'checkout_failed')
      and n.created_at >= p_from and n.created_at < p_to
    group by n.kind
  )
  select jsonb_build_object(
    'orders', (select count(*) from paid),
    'revenue_cents', (select coalesce(sum(total_cents), 0) from paid),
    'previous_orders', (select n from previous),
    'previous_revenue_cents', (select revenue from previous),
    'boxes', (select coalesce(sum(quantity), 0) from items),
    'refunded_cents', (
      select coalesce(sum(p.amount_cents), 0) from public.payments p
      where p.kind = 'refund' and p.status in ('pending', 'succeeded') and p.created_at >= p_from and p.created_at < p_to
    ),
    'discount_orders', (select count(*) from paid where discount_code_id is not null),
    'discount_cents', (
      select coalesce(sum(o.discount_cents), 0) from public.orders o join paid on paid.id = o.id
    ),
    'models', coalesce((
      select jsonb_agg(jsonb_build_object('label', product_name, 'n', n) order by n desc, product_name)
      from (select product_name, sum(quantity) as n from items group by product_name) t
    ), '[]'::jsonb),
    'exteriors', coalesce((
      select jsonb_agg(jsonb_build_object('label', exterior, 'n', n) order by n desc, exterior)
      from (select exterior, sum(quantity) as n from items where exterior is not null group by exterior order by 2 desc, 1 limit 3) t
    ), '[]'::jsonb),
    'interiors', coalesce((
      select jsonb_agg(jsonb_build_object('label', interior, 'n', n) order by n desc, interior)
      from (select interior, sum(quantity) as n from items where interior is not null group by interior order by 2 desc, 1 limit 3) t
    ), '[]'::jsonb),
    'visitors', (select n from visits),
    'open', coalesce((select jsonb_object_agg(status, n) from open_orders), '{}'::jsonb),
    'problems', coalesce((select jsonb_object_agg(kind, n) from problems), '{}'::jsonb)
  );
$$;
revoke all on function public.notification_weekly(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.notification_weekly(timestamptz, timestamptz) to service_role;

-- Who may read the notifications.
insert into public.permissions (key, description)
values ('notifications.read', 'See notifications sent to the shop')
on conflict (key) do nothing;
insert into public.role_permissions (role_id, permission)
select r.id, 'notifications.read' from public.roles r where r.id in ('owner', 'cofounder')
on conflict do nothing;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant select, insert, update on public.notifications to service_role;

drop policy if exists "Notification readers read notifications" on public.notifications;
create policy "Notification readers read notifications" on public.notifications
  for select to authenticated using (public.has_permission('notifications.read'));

-- Default settings: alerts to the shop's address, everything switched on.
insert into public.site_settings (key, value, is_public)
values ('notifications', '{"recipient": "thewatchcases@gmail.com", "off": []}'::jsonb, false)
on conflict (key) do nothing;
