-- ─────────────────────────────────────────────────────────────────────────────
--  Step 6: order management in /beheer.
--  Shipping details (carrier, track & trace), the allowed status steps,
--  the logo check, and refund bookkeeping.
--  Run after 20261123100200_analytics_privacy.sql. Safe to run once.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.orders
  add column carrier               text check (carrier in ('postnl', 'dhl', 'dpd', 'ups', 'gls', 'other')),
  add column tracking_code         text check (char_length(tracking_code) between 3 and 60),
  add column tracking_url          text check (tracking_url ~ '^https://' and char_length(tracking_url) <= 500),
  add column shipped_at            timestamptz,
  add column delivered_at          timestamptz,
  add column cancelled_at          timestamptz,
  add column cancel_reason         text check (char_length(cancel_reason) <= 500),
  add column shipped_email_sent_at timestamptz,
  add column logo_approved_by      uuid references public.profiles (id) on delete set null;

alter table public.orders
  add constraint orders_notes_length check (char_length(notes) <= 5000),
  add constraint orders_logo_note_length check (char_length(logo_review_note) <= 1000);

-- Line number within the order (1, 2, …), so lines always show in the order
-- the customer placed them and match the logo files (line-1-original.png).
-- Orders placed before this migration keep NULL and are sorted by time.
alter table public.order_items
  add column line_number smallint check (line_number between 1 and 50);

create index if not exists orders_shipped_at_idx on public.orders (shipped_at desc) where shipped_at is not null;

-- ── Which status steps are allowed ──
-- Administrators (in /beheer) may only take the normal production steps and
-- undo the last one. Becoming "paid" happens only through the verified
-- payment webhook; cancelling a paid order and refunding happen only through
-- the website server, after the money has been returned through Stripe.
create or replace function public.order_step_allowed(p_from public.order_status, p_to public.order_status, p_staff boolean)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_from = p_to then true
    -- Steps an administrator may take
    when (p_from, p_to) in (
      ('paid'::public.order_status,          'in_production'::public.order_status),
      ('in_production'::public.order_status, 'paid'::public.order_status),
      ('in_production'::public.order_status, 'shipped'::public.order_status),
      ('shipped'::public.order_status,       'in_production'::public.order_status),
      ('shipped'::public.order_status,       'delivered'::public.order_status),
      ('delivered'::public.order_status,     'shipped'::public.order_status),
      ('pending_payment'::public.order_status, 'cancelled'::public.order_status)
    ) then true
    when p_staff then false
    -- Extra steps for the website server only
    when p_from = 'pending_payment' and p_to = 'paid' then true
    when p_from in ('paid', 'in_production') and p_to = 'cancelled' then true
    when p_from in ('paid', 'in_production', 'shipped', 'delivered') and p_to = 'refunded' then true
    else false
  end;
$$;

create or replace function public.check_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Requests from /beheer run as "authenticated"; the website server
  -- (secret key) runs as service_role and migrations as the owner.
  staff boolean := current_user in ('authenticated', 'anon');
begin
  if new.status is distinct from old.status then
    if not public.order_step_allowed(old.status, new.status, staff) then
      raise exception 'order_step_not_allowed: % -> %', old.status, new.status using errcode = 'check_violation';
    end if;

    -- Production starts only after the logo is approved.
    if new.status = 'in_production' and old.status = 'paid'
       and new.requires_logo_review and new.logo_approved_at is null then
      raise exception 'logo_not_approved' using errcode = 'check_violation';
    end if;

    -- Shipping needs a carrier, and a track & trace code unless "other" (e.g. delivered by hand).
    if new.status = 'shipped' and old.status = 'in_production' then
      if new.carrier is null or (new.carrier <> 'other' and new.tracking_code is null) then
        raise exception 'shipping_details_missing' using errcode = 'check_violation';
      end if;
    end if;

    -- Times of each step, kept on the order for lists and exports.
    if new.status = 'shipped' and old.status = 'in_production' then new.shipped_at := now(); end if;
    if new.status = 'in_production' and old.status = 'shipped' then new.shipped_at := null; end if;
    if new.status = 'delivered' then new.delivered_at := now(); end if;
    if new.status = 'shipped' and old.status = 'delivered' then new.delivered_at := null; end if;
    if new.status = 'cancelled' then new.cancelled_at := now(); end if;
  end if;

  -- Logo check: who approved and when is always set here, never by the browser.
  if new.logo_approved_at is distinct from old.logo_approved_at then
    if not old.requires_logo_review then
      raise exception 'no_logo_to_review' using errcode = 'check_violation';
    end if;
    if new.logo_approved_at is null then
      -- Withdrawing an approval is only possible before production starts.
      if new.status not in ('pending_payment', 'paid') then
        raise exception 'logo_already_in_production' using errcode = 'check_violation';
      end if;
      new.logo_approved_by := null;
    else
      new.logo_approved_at := now();
      new.logo_approved_by := auth.uid();
    end if;
  end if;

  -- Track & trace can be corrected, but only once the order is in or past production.
  if (new.carrier, new.tracking_code, new.tracking_url) is distinct from (old.carrier, old.tracking_code, old.tracking_url)
     and new.status not in ('in_production', 'shipped', 'delivered') then
    raise exception 'shipping_details_not_editable' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

-- Fires before orders_status_on_update (triggers run in name order), so the
-- status history only records steps that passed these checks.
create trigger orders_check_update before update on public.orders
  for each row execute function public.check_order_update();

-- Administrators may also fill in the shipping details, and give a reason
-- when cancelling an unpaid order.
grant update (carrier, tracking_code, tracking_url, cancel_reason) on public.orders to authenticated;

-- ── Refunds ──
-- Refunds are written by the website server after Stripe accepted them
-- (payments.kind = 'refund'). This prevents refunding more than was paid.
alter table public.payments
  add column reason text check (char_length(reason) <= 500);

create or replace function public.check_refund_total()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  order_total integer;
  refunded integer;
begin
  if new.kind <> 'refund' or new.status in ('failed', 'cancelled') then
    return new;
  end if;
  select total_cents into order_total from public.orders where id = new.order_id for update;
  select coalesce(sum(amount_cents), 0) into refunded
    from public.payments
    where order_id = new.order_id and kind = 'refund' and status in ('pending', 'succeeded')
      and id is distinct from new.id;
  if refunded + new.amount_cents > order_total then
    raise exception 'refund_exceeds_total' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger payments_check_refund_total before insert or update on public.payments
  for each row execute function public.check_refund_total();

revoke all on function public.check_order_update() from public, anon, authenticated;
revoke all on function public.check_refund_total() from public, anon, authenticated;
