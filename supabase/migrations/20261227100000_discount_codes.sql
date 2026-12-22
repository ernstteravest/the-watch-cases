-- ─────────────────────────────────────────────────────────────────────────────
--  Step 13: discount codes
--
--   • A code gives a percentage off the products, a fixed amount off the
--     products, or free shipping. One code per order.
--   • Optional limits: start and end date, total number of uses, once per
--     customer, minimum order amount.
--   • A code counts as used once the order is paid. An unpaid order holds its
--     use for 1 hour, so a code limited to 50 uses can't be used 60 times.
--   • The database checks every order with a code as it is created (row lock
--     on the code, so two customers can't take the last use at once) and
--     verifies the discount amount itself.
--  Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

-- ─────────────────────────── Permission ─────────────────────────
insert into public.permissions (key, description)
values ('discounts.manage', 'Create, change and pause discount codes')
on conflict (key) do nothing;
-- Only roles that still exist (the later roles migration replaces 'manager').
insert into public.role_permissions (role_id, permission)
select r.id, 'discounts.manage' from public.roles r where r.id in ('owner', 'manager', 'cofounder')
on conflict do nothing;

-- ─────────────────────────── Codes ──────────────────────────────
create table if not exists public.discount_codes (
  id                  uuid primary key default gen_random_uuid(),
  -- Stored in capitals; customers may type it in any case.
  code                text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{1,28}[A-Z0-9]$'),
  kind                text not null check (kind in ('percent', 'amount', 'free_shipping')),
  -- percent: 1–100; amount: cents; free_shipping: 0.
  value               integer not null,
  min_subtotal_cents  integer not null default 0 check (min_subtotal_cents between 0 and 10000000),
  starts_at           timestamptz,
  ends_at             timestamptz,
  max_uses            integer check (max_uses between 1 and 100000),
  once_per_customer   boolean not null default false,
  active              boolean not null default true,
  note                text check (char_length(note) <= 300),
  created_at          timestamptz not null default now(),
  created_by          uuid references public.profiles (id) on delete set null,
  updated_at          timestamptz not null default now(),
  constraint discount_codes_value check (
    (kind = 'percent' and value between 1 and 100)
    or (kind = 'amount' and value between 1 and 10000000)
    or (kind = 'free_shipping' and value = 0)
  ),
  constraint discount_codes_period check (starts_at is null or ends_at is null or ends_at > starts_at)
);

drop trigger if exists discount_codes_touch on public.discount_codes;
create or replace function public.discount_codes_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Code, kind and value are fixed once created (orders refer to them): make a new code instead.
  if new.code <> old.code or new.kind <> old.kind or new.value <> old.value then
    raise exception 'Code, kind and value cannot be changed' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger discount_codes_touch before update on public.discount_codes
  for each row execute function public.discount_codes_touch();
revoke all on function public.discount_codes_touch() from public, anon, authenticated;

alter table public.orders add column if not exists discount_code_id uuid references public.discount_codes (id) on delete restrict;
alter table public.orders add column if not exists discount_code text;
create index if not exists orders_discount_code_idx on public.orders (discount_code_id) where discount_code_id is not null;

-- ─────────────────────────── Rules ──────────────────────────────
-- The discount in cents for an order with this subtotal and shipping.
create or replace function public.discount_amount(p_kind text, p_value integer, p_subtotal integer, p_shipping integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'percent' then least(p_subtotal, round(p_subtotal * p_value / 100.0)::integer)
    when 'amount' then least(p_subtotal, p_value)
    when 'free_shipping' then p_shipping
    else 0
  end;
$$;

-- Why this code can't be used right now, or null when it can.
-- Orders count when paid, or unpaid and less than 1 hour old.
create or replace function public.discount_problem(p_code public.discount_codes, p_customer uuid, p_subtotal integer, p_exclude_order uuid default null)
returns text
language sql
volatile -- fresh snapshot after the code row is locked
security definer
set search_path = ''
as $$
  select case
    when not p_code.active then 'invalid'
    when p_code.starts_at is not null and now() < p_code.starts_at then 'invalid'
    when p_code.ends_at is not null and now() >= p_code.ends_at then 'invalid'
    when p_code.max_uses is not null and (
      select count(*) from public.orders o
      where o.discount_code_id = p_code.id and o.id is distinct from p_exclude_order
        and (o.paid_at is not null or (o.status = 'pending_payment' and o.created_at > now() - interval '1 hour'))
    ) >= p_code.max_uses then 'used_up'
    when p_subtotal < p_code.min_subtotal_cents then 'min_order'
    when p_code.once_per_customer and p_customer is not null and exists (
      select 1 from public.orders o
      where o.discount_code_id = p_code.id and o.customer_id = p_customer and o.id is distinct from p_exclude_order
        and (o.paid_at is not null or (o.status = 'pending_payment' and o.created_at > now() - interval '1 hour'))
    ) then 'already_used'
    else null
  end;
$$;
revoke all on function public.discount_problem(public.discount_codes, uuid, integer, uuid) from public, anon, authenticated;

-- For the website server (secret key only): checks a code typed at checkout.
create or replace function public.check_discount(p_code text, p_email text, p_subtotal integer, p_shipping integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.discount_codes;
  customer uuid;
  problem text;
begin
  select * into c from public.discount_codes where code = upper(trim(coalesce(p_code, '')));
  if not found then return jsonb_build_object('problem', 'invalid'); end if;
  if p_email is not null and p_email <> '' then
    select id into customer from public.customers where email = lower(trim(p_email));
  end if;
  problem := public.discount_problem(c, customer, p_subtotal);
  return jsonb_build_object(
    'id', c.id, 'code', c.code, 'kind', c.kind, 'value', c.value,
    'min_subtotal_cents', c.min_subtotal_cents,
    'amount_cents', public.discount_amount(c.kind, c.value, p_subtotal, p_shipping),
    'problem', problem);
end;
$$;
revoke all on function public.check_discount(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_discount(text, text, integer, integer) to service_role;

-- Every new order: a discount only with a valid code, and exactly the right amount.
create or replace function public.orders_check_discount()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.discount_codes;
  problem text;
begin
  if new.discount_code_id is null then
    if new.discount_cents <> 0 then
      raise exception 'A discount needs a discount code' using errcode = 'check_violation';
    end if;
    new.discount_code := null;
    return new;
  end if;
  -- Lock the code: orders using it are checked one at a time.
  select * into c from public.discount_codes where id = new.discount_code_id for update;
  if not found then raise exception 'discount_invalid' using errcode = 'check_violation'; end if;
  problem := public.discount_problem(c, new.customer_id, new.subtotal_cents, new.id);
  if problem is not null then
    raise exception 'discount_%', problem using errcode = 'check_violation';
  end if;
  if new.discount_cents <> public.discount_amount(c.kind, c.value, new.subtotal_cents, new.shipping_cents) then
    raise exception 'Discount amount does not match the code' using errcode = 'check_violation';
  end if;
  new.discount_code := c.code;
  return new;
end;
$$;
revoke all on function public.orders_check_discount() from public, anon, authenticated;
drop trigger if exists orders_check_discount on public.orders;
create trigger orders_check_discount before insert on public.orders
  for each row execute function public.orders_check_discount();

-- The code and discount of an order never change afterwards.
create or replace function public.orders_discount_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.discount_code_id is distinct from old.discount_code_id
     or new.discount_code is distinct from old.discount_code
     or new.discount_cents <> old.discount_cents then
    raise exception 'The discount of an order cannot be changed' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.orders_discount_fixed() from public, anon, authenticated;
drop trigger if exists orders_discount_fixed on public.orders;
create trigger orders_discount_fixed before update on public.orders
  for each row execute function public.orders_discount_fixed();

-- ─────────────────────────── Admin ──────────────────────────────
alter table public.discount_codes enable row level security;
revoke all on public.discount_codes from anon, authenticated;
grant select, insert on public.discount_codes to authenticated;
grant update (active, starts_at, ends_at, max_uses, once_per_customer, min_subtotal_cents, note) on public.discount_codes to authenticated;

drop policy if exists "Discount managers read codes" on public.discount_codes;
create policy "Discount managers read codes" on public.discount_codes
  for select to authenticated using (public.has_permission('discounts.manage') or public.has_permission('orders.read'));
drop policy if exists "Discount managers create codes" on public.discount_codes;
create policy "Discount managers create codes" on public.discount_codes
  for insert to authenticated with check (public.has_permission('discounts.manage') and created_by = auth.uid());
drop policy if exists "Discount managers change codes" on public.discount_codes;
create policy "Discount managers change codes" on public.discount_codes
  for update to authenticated using (public.has_permission('discounts.manage')) with check (public.has_permission('discounts.manage'));

-- Use per code for the admin page (discounts.manage): paid uses, unpaid
-- orders holding a use, discount given and revenue of the paid orders.
create or replace function public.discount_code_stats()
returns table (code_id uuid, uses integer, holding integer, discount_cents bigint, revenue_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('discounts.manage') then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  return query
    select o.discount_code_id,
           (count(*) filter (where o.paid_at is not null))::integer,
           (count(*) filter (where o.paid_at is null and o.status = 'pending_payment' and o.created_at > now() - interval '1 hour'))::integer,
           coalesce(sum(o.discount_cents) filter (where o.paid_at is not null), 0)::bigint,
           coalesce(sum(o.total_cents) filter (where o.paid_at is not null), 0)::bigint
    from public.orders o
    where o.discount_code_id is not null
    group by o.discount_code_id;
end;
$$;
revoke all on function public.discount_code_stats() from public, anon;
grant execute on function public.discount_code_stats() to authenticated;
