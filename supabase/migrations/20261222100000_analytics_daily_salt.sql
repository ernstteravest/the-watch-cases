-- ─────────────────────────────────────────────────────────────────────────────
--  Step 8: own visitor statistics.
--  A random secret per day for the anonymous visitor code. Yesterday's secret
--  is deleted as soon as a new day starts, so a visitor code can never be
--  recomputed or linked to the next day: visitors are counted per day, never
--  followed. Run after 20261221100000_order_management.sql. Safe to run once.
-- ─────────────────────────────────────────────────────────────────────────────

create table public.analytics_salts (
  day         date primary key,
  salt        text not null,
  created_at  timestamptz not null default now()
);

alter table public.analytics_salts enable row level security;
revoke all on public.analytics_salts from anon, authenticated;

-- Today's secret (Amsterdam time); creates it on first use and removes older ones.
create or replace function public.analytics_salt_for_today()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/Amsterdam')::date;
  result text;
begin
  delete from public.analytics_salts where day < today;
  insert into public.analytics_salts (day, salt)
  values (today, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (day) do nothing;
  select salt into result from public.analytics_salts where day = today;
  return result;
end;
$$;

revoke all on function public.analytics_salt_for_today() from public, anon, authenticated;
grant execute on function public.analytics_salt_for_today() to service_role;
