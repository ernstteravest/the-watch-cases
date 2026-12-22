-- Checks for step 12: invoices, credit notes and anonymising customers.
-- Run on a TEST database after the other test files (reuses their accounts).
\set ON_ERROR_STOP 1

-- A customer with three orders (run as the database owner, like the webhook).
delete from public.site_settings where key in ('business', 'invoicing');
insert into public.customers (id, email, first_name, last_name, phone)
values ('c1000000-0000-4000-8000-000000000001', 'piet@example.com', 'Piet', 'Jansen', '+31 6 11111111');
insert into public.newsletter_subscribers (email, locale) values ('piet@example.com', 'nl') on conflict do nothing;
insert into public.orders (id, customer_id, locale, subtotal_cents, shipping_cents, total_cents, shipping_country, shipping_address, billing_address)
values
  ('a1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'nl', 34900, 0, 34900, 'NL',
   '{"name":"Piet Jansen","line1":"Damrak 1","postalCode":"1012 LG","city":"Amsterdam","country":"NL"}', null),
  ('a1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', 'en', 34900, 1295, 36195, 'DE',
   '{"name":"Piet Jansen","line1":"Unter den Linden 1","postalCode":"10117","city":"Berlin","country":"DE"}',
   '{"name":"Piet Jansen","company":"Jansen GmbH","vatNumber":"DE123456789","line1":"Unter den Linden 1","postalCode":"10117","city":"Berlin","country":"DE"}'),
  ('a1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001', 'nl', 34900, 0, 34900, 'NL',
   '{"name":"Piet Jansen","line1":"Damrak 1","postalCode":"1012 LG","city":"Amsterdam","country":"NL"}', null);
insert into public.order_items (order_id, product_slug, product_name, quantity, unit_price_cents, line_total_cents, configuration, engraving_text, logo_original_path, line_number)
values ('a1000000-0000-4000-8000-000000000001', 'duo', 'Duo', 1, 34900, 34900,
        '{"product":"duo","personalization":{"text":"P.J."},"logo":{"mode":"one-color"}}', 'P.J.', 'a1/line-1-original.png', 1),
       ('a1000000-0000-4000-8000-000000000002', 'duo', 'Duo', 1, 34900, 34900, '{"product":"duo","personalization":{"text":""}}', null, null, 1);

-- Paid before the business details exist: payment recorded, no invoice yet.
update public.orders set status = 'paid' where id = 'a1000000-0000-4000-8000-000000000001';
do $$ begin
  if (select paid_at from public.orders where id = 'a1000000-0000-4000-8000-000000000001') is null then raise exception 'payment not recorded'; end if;
  if exists (select 1 from public.invoices) then raise exception 'invoice issued without business details'; end if;
end $$;

-- Business details (as /beheer/instellingen saves them).
insert into public.site_settings (key, value) values
  ('business', '{"legal_name":"The Watch Cases Amsterdam","street":"Teststraat 1","postal_code":"1000 AA","city":"Amsterdam","country":"NL","kvk":"12345678","vat_id":"NL000000000B01"}'),
  ('invoicing', '{"vat_mode":"standard","rates":{"NL":21,"BE":21,"DE":19},"reverse_charge_eu_business":true}');

-- Manager issues the missing invoice by hand.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}';
do $$
declare
  i public.invoices;
  i_id uuid;
begin
  i_id := public.issue_invoice('a1000000-0000-4000-8000-000000000001');
  select * into i from public.invoices where id = i_id;
  if i.number !~ '^\d{4}-0001$' then raise exception 'first number wrong: %', i.number; end if;
  if i.vat_cents <> 6057 or i.vat_rate <> 21 or i.vat_treatment <> 'standard' then raise exception 'VAT wrong: % %', i.vat_cents, i.vat_rate; end if;
  if i.buyer ->> 'name' <> 'Piet Jansen' or i.seller ->> 'kvk' <> '12345678' then raise exception 'snapshots wrong'; end if;
  -- Issuing again returns the same invoice.
  if public.issue_invoice('a1000000-0000-4000-8000-000000000001') <> i.id then raise exception 'second invoice created'; end if;
  begin perform public.issue_invoice('a1000000-0000-4000-8000-000000000003'); raise exception 'FAIL: unpaid order invoiced';
  exception when check_violation then null; end;
  begin update public.invoices set total_cents = 1 where id = i.id; raise exception 'FAIL: invoice changed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Paid now: invoice issued automatically. EU business with VAT number: VAT reverse-charged.
update public.orders set status = 'paid' where id = 'a1000000-0000-4000-8000-000000000002';
do $$
declare i public.invoices;
begin
  select * into i from public.invoices where order_id = 'a1000000-0000-4000-8000-000000000002';
  if i.id is null then raise exception 'no automatic invoice'; end if;
  if i.number !~ '^\d{4}-0002$' then raise exception 'second number wrong: %', i.number; end if;
  if i.vat_treatment <> 'reverse_charge' or i.vat_cents <> 0 then raise exception 'reverse charge wrong'; end if;
  if jsonb_array_length(i.lines) <> 1 + 1 then raise exception 'shipping line missing: %', i.lines; end if;
  if i.buyer ->> 'company' <> 'Jansen GmbH' then raise exception 'company missing'; end if;
end $$;

-- Credit notes: support may not; manager may, up to what is left.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000d","aal":"aal2"}';
do $$ begin
  begin perform public.issue_credit_note((select id from public.invoices where order_id = 'a1000000-0000-4000-8000-000000000001'), 100, 'x');
    raise exception 'FAIL: support issued credit note'; exception when insufficient_privilege then null; end;
  begin perform public.anonymize_customer('c1000000-0000-4000-8000-000000000001'); raise exception 'FAIL: support anonymised';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}';
do $$
declare
  inv uuid := (select id from public.invoices where order_id = 'a1000000-0000-4000-8000-000000000001' and kind = 'invoice');
  cn public.invoices;
  cn_id uuid;
begin
  cn_id := public.issue_credit_note(inv, 12100, 'Kras op het deksel');
  select * into cn from public.invoices where id = cn_id;
  if cn.total_cents <> -12100 or cn.vat_cents <> -2100 or cn.number !~ '^\d{4}-0003$' then raise exception 'credit note wrong: % % %', cn.total_cents, cn.vat_cents, cn.number; end if;
  begin perform public.issue_credit_note(inv, 34900 - 12100 + 1, 'Te veel'); raise exception 'FAIL: over-credited';
  exception when check_violation then null; end;
  begin perform public.issue_credit_note(inv, 100, ''); raise exception 'FAIL: no reason';
  exception when check_violation then null; end;
  perform public.issue_credit_note(inv, 34900 - 12100, 'Rest terugbetaald');
end $$;
reset role;

-- Anonymising: refused while an order is open (owner has customers.delete).
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}';
do $$ begin
  begin perform public.anonymize_customer('c1000000-0000-4000-8000-000000000001'); raise exception 'FAIL: anonymised with open orders';
  exception when check_violation then null; end;
end $$;
reset role;
update public.orders set status = 'refunded' where id = 'a1000000-0000-4000-8000-000000000001';
update public.orders set status = 'cancelled' where id = 'a1000000-0000-4000-8000-000000000002';

set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}';
do $$
declare logos text[];
begin
  logos := public.anonymize_customer('c1000000-0000-4000-8000-000000000001');
  if logos <> array['a1/line-1-original.png'] then raise exception 'logos to delete wrong: %', logos; end if;
end $$;
reset role;

do $$
declare c public.customers;
begin
  select * into c from public.customers where id = 'c1000000-0000-4000-8000-000000000001';
  if c.first_name is not null or c.phone is not null or c.email::text not like 'verwijderd-%@anoniem.invalid' or c.anonymized_at is null then
    raise exception 'customer not anonymised';
  end if;
  if exists (select 1 from public.orders where customer_id = c.id and (shipping_address ? 'name' or billing_address is not null)) then
    raise exception 'addresses kept';
  end if;
  if exists (select 1 from public.order_items i join public.orders o on o.id = i.order_id
             where o.customer_id = c.id and (i.engraving_text is not null or i.configuration ? 'logo'
                   or i.configuration -> 'personalization' ->> 'text' <> '' or i.logo_original_path is not null)) then
    raise exception 'engraving or logo kept';
  end if;
  if exists (select 1 from public.newsletter_subscribers where email = 'piet@example.com') then raise exception 'subscriber kept'; end if;
  -- Invoices are kept as issued (7-year retention).
  if (select count(*) from public.invoices where buyer ->> 'name' = 'Piet Jansen') <> 4 then raise exception 'invoices changed'; end if;
end $$;

-- Visitors can't see invoices.
set role anon;
do $$ begin
  begin perform 1 from public.invoices; raise exception 'FAIL: anon read invoices';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'ALL INVOICE TESTS PASSED';
