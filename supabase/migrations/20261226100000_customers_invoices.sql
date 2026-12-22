-- ─────────────────────────────────────────────────────────────────────────────
--  Step 12: customers, invoices and credit notes, exports
--
--   • Invoices and credit notes get one unbroken number series per year
--     (2026-0001, 2026-0002, …). Once issued they never change: amounts,
--     VAT, buyer and seller are stored as they were at that moment.
--   • An invoice is issued automatically when an order is paid, as soon as
--     the business details are filled in (/beheer/instellingen). Before that,
--     administrators issue it with one click.
--   • Anonymising a customer (GDPR erasure) removes their name, e-mail,
--     phone, addresses, engraving and logos. Invoices stay as issued: the
--     tax authorities require them to be kept for 7 years (GDPR art. 17(3)(b)).
--  Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.customers add column if not exists anonymized_at timestamptz;

-- ─────────────────────────── Invoices ────────────────────────────
create table if not exists public.invoice_counters (
  year  integer primary key check (year between 2020 and 2200),
  last  integer not null default 0 check (last >= 0)
);

create table if not exists public.invoices (
  id                  uuid primary key default gen_random_uuid(),
  number              text not null unique check (number ~ '^[0-9]{4}-[0-9]{4,}$'),
  kind                text not null check (kind in ('invoice', 'credit_note')),
  order_id            uuid not null references public.orders (id) on delete restrict,
  credits_invoice_id  uuid references public.invoices (id) on delete restrict,
  issued_at           timestamptz not null default now(),
  locale              text not null check (locale in ('nl', 'en')),
  currency            char(3) not null default 'EUR' check (currency = 'EUR'),
  -- Lines as invoiced: [{description, quantity, unit_cents, total_cents}], amounts incl. VAT.
  lines               jsonb not null check (jsonb_typeof(lines) = 'array'),
  -- Incl. VAT; negative on a credit note.
  total_cents         integer not null,
  vat_rate            numeric(4, 2) not null check (vat_rate between 0 and 30),
  vat_cents           integer not null,
  -- 'standard', 'reverse_charge' (EU business, VAT shifted) or 'exempt' (small business scheme).
  vat_treatment       text not null check (vat_treatment in ('standard', 'reverse_charge', 'exempt')),
  buyer               jsonb not null,
  seller              jsonb not null,
  reason              text check (char_length(reason) <= 300),
  created_by          uuid references public.profiles (id) on delete set null,
  constraint invoices_sign check ((kind = 'invoice') = (total_cents >= 0)),
  constraint invoices_credit_link check ((kind = 'credit_note') = (credits_invoice_id is not null)),
  constraint invoices_vat_within_total check (abs(vat_cents) <= abs(total_cents))
);
create unique index if not exists invoices_one_per_order on public.invoices (order_id) where kind = 'invoice';
create index if not exists invoices_issued_at_idx on public.invoices (issued_at);
create index if not exists invoices_credits_idx on public.invoices (credits_invoice_id);

-- Issued invoices never change and are never deleted.
create or replace function public.invoices_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Invoices cannot be changed or deleted; issue a credit note instead'
    using errcode = 'insufficient_privilege';
end;
$$;
drop trigger if exists invoices_no_update on public.invoices;
create trigger invoices_no_update before update or delete on public.invoices
  for each row execute function public.invoices_immutable();
revoke all on function public.invoices_immutable() from public, anon, authenticated;

-- Next number in this year's series. The counter row is locked, so two
-- invoices issued at once never get the same number and no number is skipped.
create or replace function public.next_invoice_number(p_at timestamptz)
returns text
language plpgsql
set search_path = ''
as $$
declare
  y integer := extract(year from p_at at time zone 'Europe/Amsterdam');
  n integer;
begin
  insert into public.invoice_counters (year, last) values (y, 0) on conflict (year) do nothing;
  update public.invoice_counters set last = last + 1 where year = y returning last into n;
  return y::text || '-' || lpad(n::text, 4, '0');
end;
$$;
revoke all on function public.next_invoice_number(timestamptz) from public, anon, authenticated;

-- The business details needed on every invoice, or null when incomplete.
create or replace function public.invoice_seller()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  b jsonb := (select value from public.site_settings where key = 'business');
  v jsonb := (select value from public.site_settings where key = 'invoicing');
begin
  if b is null or v is null then return null; end if;
  if coalesce(b ->> 'legal_name', '') = '' or coalesce(b ->> 'street', '') = '' or coalesce(b ->> 'postal_code', '') = ''
     or coalesce(b ->> 'city', '') = '' or coalesce(b ->> 'kvk', '') = '' then
    return null;
  end if;
  if coalesce(v ->> 'vat_mode', '') not in ('standard', 'exempt') then return null; end if;
  if v ->> 'vat_mode' = 'standard' and coalesce(b ->> 'vat_id', '') = '' then return null; end if;
  return b || jsonb_build_object('vat_mode', v ->> 'vat_mode', 'footer', v ->> 'footer');
end;
$$;
revoke all on function public.invoice_seller() from public, anon, authenticated;

-- Issues the invoice for a paid order (no rights check: see issue_invoice).
create or replace function public.issue_invoice_internal(p_order uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders;
  c public.customers;
  seller jsonb := public.invoice_seller();
  v jsonb := (select value from public.site_settings where key = 'invoicing');
  billing jsonb;
  treatment text := 'standard';
  rate numeric(4, 2);
  lines jsonb;
  new_id uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found' using errcode = 'no_data_found'; end if;
  if o.paid_at is null then raise exception 'Only paid orders get an invoice' using errcode = 'check_violation'; end if;
  if seller is null then raise exception 'Business details for invoices are incomplete' using errcode = 'check_violation'; end if;
  select id into new_id from public.invoices where order_id = p_order and kind = 'invoice';
  if found then return new_id; end if;
  select * into c from public.customers where id = o.customer_id;

  billing := coalesce(o.billing_address, o.shipping_address);
  if seller ->> 'vat_mode' = 'exempt' then
    treatment := 'exempt';
    rate := 0;
  elsif coalesce((v ->> 'reverse_charge_eu_business')::boolean, false)
        and coalesce(billing ->> 'vatNumber', '') <> ''
        and coalesce(billing ->> 'country', 'NL') <> 'NL' then
    treatment := 'reverse_charge';
    rate := 0;
  else
    rate := coalesce((v -> 'rates' ->> o.shipping_country)::numeric, (v -> 'rates' ->> 'NL')::numeric, 21);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'description', i.product_name, 'quantity', i.quantity,
           'unit_cents', i.unit_price_cents, 'total_cents', i.line_total_cents)
           order by i.line_number, i.created_at), '[]'::jsonb)
    into lines
    from public.order_items i where i.order_id = p_order;
  if o.shipping_cents > 0 then
    lines := lines || jsonb_build_array(jsonb_build_object('description', 'shipping', 'quantity', 1, 'unit_cents', o.shipping_cents, 'total_cents', o.shipping_cents));
  end if;
  if o.discount_cents > 0 then
    lines := lines || jsonb_build_array(jsonb_build_object('description', 'discount', 'quantity', 1, 'unit_cents', -o.discount_cents, 'total_cents', -o.discount_cents));
  end if;

  if (select coalesce(sum((l ->> 'total_cents')::integer), 0) from jsonb_array_elements(lines) l) <> o.total_cents then
    raise exception 'Invoice lines do not add up to the order total' using errcode = 'check_violation';
  end if;

  insert into public.invoices (number, kind, order_id, issued_at, locale, lines, total_cents, vat_rate, vat_cents,
                               vat_treatment, buyer, seller, created_by)
  values (public.next_invoice_number(now()), 'invoice', o.id, now(), o.locale, lines, o.total_cents, rate,
          round(o.total_cents * rate / (100 + rate))::integer, treatment,
          jsonb_build_object(
            'name', coalesce(nullif(billing ->> 'name', ''), concat_ws(' ', c.first_name, c.last_name)),
            'company', billing ->> 'company', 'vat_number', billing ->> 'vatNumber',
            'line1', billing ->> 'line1', 'line2', billing ->> 'line2', 'postal_code', billing ->> 'postalCode',
            'city', billing ->> 'city', 'country', billing ->> 'country', 'email', c.email::text,
            'order_number', o.order_number, 'paid_at', o.paid_at),
          seller, auth.uid())
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.issue_invoice_internal(uuid) from public, anon, authenticated;

-- For administrators (orders.manage).
create or replace function public.issue_invoice(p_order uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('orders.manage') then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  return public.issue_invoice_internal(p_order);
end;
$$;
revoke all on function public.issue_invoice(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid) to authenticated;

-- Automatically when an order is paid, if the business details are complete.
create or replace function public.issue_invoice_when_paid()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.paid_at is not null and (tg_op = 'INSERT' or old.paid_at is null) and public.invoice_seller() is not null then
    -- Never let an invoice problem stop a payment from being recorded:
    -- the order page then offers to issue the invoice by hand.
    begin
      perform public.issue_invoice_internal(new.id);
    exception when others then
      raise warning 'Invoice for order % not issued: %', new.order_number, sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.issue_invoice_when_paid() from public, anon, authenticated;
drop trigger if exists orders_issue_invoice on public.orders;
-- On any update: paid_at is filled in by another trigger when the status becomes 'paid'.
create trigger orders_issue_invoice after insert or update on public.orders
  for each row execute function public.issue_invoice_when_paid();

-- Credit note for (part of) an invoice, e.g. after a refund (orders.refund).
create or replace function public.issue_credit_note(p_invoice uuid, p_amount_cents integer, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invoices;
  credited integer;
  new_id uuid;
begin
  if not public.has_permission('orders.refund') then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select * into inv from public.invoices where id = p_invoice and kind = 'invoice' for update;
  if not found then raise exception 'Invoice not found' using errcode = 'no_data_found'; end if;
  if coalesce(trim(p_reason), '') = '' or char_length(p_reason) > 300 then
    raise exception 'A reason (at most 300 characters) is required' using errcode = 'check_violation';
  end if;
  select coalesce(-sum(total_cents), 0) into credited from public.invoices where credits_invoice_id = inv.id;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > inv.total_cents - credited then
    raise exception 'Amount must be between 0,01 and the amount not yet credited' using errcode = 'check_violation';
  end if;

  insert into public.invoices (number, kind, order_id, credits_invoice_id, issued_at, locale, lines, total_cents, vat_rate,
                               vat_cents, vat_treatment, buyer, seller, reason, created_by)
  values (public.next_invoice_number(now()), 'credit_note', inv.order_id, inv.id, now(), inv.locale,
          jsonb_build_array(jsonb_build_object('description', 'credit', 'quantity', 1, 'unit_cents', -p_amount_cents, 'total_cents', -p_amount_cents)),
          -p_amount_cents, inv.vat_rate, -round(p_amount_cents * inv.vat_rate / (100 + inv.vat_rate))::integer,
          inv.vat_treatment, inv.buyer, inv.seller, trim(p_reason), auth.uid())
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.issue_credit_note(uuid, integer, text) from public, anon;
grant execute on function public.issue_credit_note(uuid, integer, text) to authenticated;

alter table public.invoices enable row level security;
alter table public.invoice_counters enable row level security;
revoke all on public.invoices, public.invoice_counters from anon, authenticated;
grant select on public.invoices to authenticated;
drop policy if exists "Order readers read invoices" on public.invoices;
create policy "Order readers read invoices" on public.invoices
  for select to authenticated using (public.has_permission('orders.read'));

-- ─────────────────────────── GDPR: anonymise ─────────────────────
-- Removes a customer's personal data (customers.delete). Refused while an
-- order is still open. Returns the logo files to delete from storage
-- (the website server removes them with its secret key).
create or replace function public.anonymize_customer(p_customer uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.customers;
  logos text[];
begin
  if not public.has_permission('customers.delete') then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.customers where id = p_customer for update;
  if not found then raise exception 'Customer not found' using errcode = 'no_data_found'; end if;
  if c.anonymized_at is not null then return array[]::text[]; end if;
  if exists (select 1 from public.orders where customer_id = c.id and status in ('paid', 'in_production', 'shipped')) then
    raise exception 'This customer still has an open order' using errcode = 'check_violation';
  end if;

  select coalesce(array_agg(p) filter (where p is not null), array[]::text[]) into logos
  from (
    select unnest(array[i.logo_original_path, i.logo_preview_path]) as p
    from public.order_items i join public.orders o on o.id = i.order_id
    where o.customer_id = c.id
  ) files;

  update public.order_items i
  set engraving_text = null,
      design_url = null,
      configuration = (i.configuration - 'logo') || jsonb_build_object('personalization', jsonb_build_object('text', '')),
      logo_original_path = null,
      logo_preview_path = null
  from public.orders o
  where o.id = i.order_id and o.customer_id = c.id;

  update public.orders
  set shipping_address = jsonb_build_object('country', shipping_address ->> 'country'),
      billing_address = null,
      notes = null,
      logo_review_note = null
  where customer_id = c.id;

  delete from public.newsletter_subscribers where email = c.email;

  update public.customers
  set email = 'verwijderd-' || c.id || '@anoniem.invalid',
      first_name = null, last_name = null, phone = null, auth_user_id = null,
      anonymized_at = now()
  where id = c.id;
  return logos;
end;
$$;
revoke all on function public.anonymize_customer(uuid) from public, anon;
grant execute on function public.anonymize_customer(uuid) to authenticated;

-- ─────────────────────────── Settings ────────────────────────────
-- Business details and VAT settings are filled in on /beheer/instellingen
-- (keys 'business' and 'invoicing' in site_settings; settings.manage).
