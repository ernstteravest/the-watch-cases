-- Checks for step 13: discount codes.
-- Run on a TEST database after the other test files (reuses their accounts).
\set ON_ERROR_STOP 1

insert into public.customers (id, email, first_name) values
  ('c2000000-0000-4000-8000-000000000001', 'kim@example.com', 'Kim'),
  ('c2000000-0000-4000-8000-000000000002', 'sam@example.com', 'Sam');

-- Manager creates codes; support and editor may not.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}';
insert into public.discount_codes (id, code, kind, value, max_uses, once_per_customer, created_by) values
  ('d1000000-0000-4000-8000-000000000001', 'WELKOM10', 'percent', 10, 2, true, '00000000-0000-0000-0000-00000000000b'),
  ('d1000000-0000-4000-8000-000000000002', 'MIN25', 'amount', 2500, null, false, '00000000-0000-0000-0000-00000000000b'),
  ('d1000000-0000-4000-8000-000000000003', 'GRATISVERZENDEN', 'free_shipping', 0, null, false, '00000000-0000-0000-0000-00000000000b');
update public.discount_codes set min_subtotal_cents = 40000 where code = 'MIN25';
do $$ begin
  begin insert into public.discount_codes (code, kind, value, created_by) values ('FOUT', 'percent', 150, '00000000-0000-0000-0000-00000000000b');
    raise exception 'FAIL: 150%% accepted';
  exception when check_violation then null; end;
  begin insert into public.discount_codes (code, kind, value, created_by) values ('kleine letters', 'percent', 5, '00000000-0000-0000-0000-00000000000b');
    raise exception 'FAIL: lower case accepted';
  exception when check_violation then null; end;
  begin update public.discount_codes set value = 50 where code = 'WELKOM10';
    raise exception 'FAIL: value changed';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.discount_code_stats()) <> 0 then raise exception 'stats before use'; end if;
end $$;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000d","aal":"aal2"}';
do $$ begin
  begin insert into public.discount_codes (code, kind, value, created_by) values ('SUPPORT', 'percent', 5, '00000000-0000-0000-0000-00000000000d');
    raise exception 'FAIL: support created a code';
  exception when insufficient_privilege then null; end;
  begin perform public.discount_code_stats(); raise exception 'FAIL: support saw stats';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000c","aal":"aal2"}';
do $$ begin
  if exists (select 1 from public.discount_codes) then raise exception 'FAIL: editor sees codes'; end if;
end $$;
reset role;

-- The website server checks a code (secret key).
do $$
declare r jsonb;
begin
  r := public.check_discount(' welkom10 ', 'KIM@example.com', 34900, 0);
  if r ->> 'problem' is not null or (r ->> 'amount_cents')::int <> 3490 or r ->> 'code' <> 'WELKOM10' then raise exception 'check wrong: %', r; end if;
  r := public.check_discount('BESTAATNIET', null, 34900, 0);
  if r ->> 'problem' <> 'invalid' or r ? 'id' then raise exception 'unknown code: %', r; end if;
  r := public.check_discount('MIN25', null, 34900, 0);
  if r ->> 'problem' <> 'min_order' then raise exception 'minimum not checked: %', r; end if;
  r := public.check_discount('GRATISVERZENDEN', null, 34900, 1295);
  if (r ->> 'amount_cents')::int <> 1295 then raise exception 'free shipping wrong: %', r; end if;
end $$;

-- Orders: the amount must match; once per customer; total uses.
insert into public.orders (id, customer_id, locale, subtotal_cents, shipping_cents, discount_cents, total_cents, shipping_country, shipping_address, discount_code_id)
values ('a2000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'nl', 34900, 0, 3490, 31410, 'NL', '{"country":"NL"}', 'd1000000-0000-4000-8000-000000000001');
do $$ begin
  if (select discount_code from public.orders where id = 'a2000000-0000-4000-8000-000000000001') <> 'WELKOM10' then raise exception 'code not stored'; end if;
  -- Wrong amount.
  begin insert into public.orders (customer_id, locale, subtotal_cents, shipping_cents, discount_cents, total_cents, shipping_country, shipping_address, discount_code_id)
    values ('c2000000-0000-4000-8000-000000000002', 'nl', 34900, 0, 9000, 25900, 'NL', '{"country":"NL"}', 'd1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL: wrong amount accepted';
  exception when check_violation then null; end;
  -- A discount without a code.
  begin insert into public.orders (customer_id, locale, subtotal_cents, shipping_cents, discount_cents, total_cents, shipping_country, shipping_address)
    values ('c2000000-0000-4000-8000-000000000002', 'nl', 34900, 0, 100, 34800, 'NL', '{"country":"NL"}');
    raise exception 'FAIL: discount without code';
  exception when check_violation then null; end;
  -- Kim again within the hour (unpaid order holds the use): once per customer.
  begin insert into public.orders (customer_id, locale, subtotal_cents, shipping_cents, discount_cents, total_cents, shipping_country, shipping_address, discount_code_id)
    values ('c2000000-0000-4000-8000-000000000001', 'nl', 34900, 0, 3490, 31410, 'NL', '{"country":"NL"}', 'd1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL: used twice by one customer';
  exception when check_violation then
    if sqlerrm <> 'discount_already_used' then raise; end if;
  end;
  if public.check_discount('WELKOM10', 'kim@example.com', 34900, 0) ->> 'problem' <> 'already_used' then raise exception 'check misses earlier use'; end if;
end $$;
-- Sam takes the second (last) use.
insert into public.orders (id, customer_id, locale, subtotal_cents, shipping_cents, discount_cents, total_cents, shipping_country, shipping_address, discount_code_id)
values ('a2000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000002', 'nl', 69800, 0, 6980, 62820, 'NL', '{"country":"NL"}', 'd1000000-0000-4000-8000-000000000001');
do $$ begin
  if public.check_discount('WELKOM10', 'new@example.com', 34900, 0) ->> 'problem' <> 'used_up' then raise exception 'used up not detected'; end if;
end $$;
-- An unpaid order older than 1 hour no longer holds its use.
update public.orders set created_at = now() - interval '2 hours' where id = 'a2000000-0000-4000-8000-000000000002';
do $$ begin
  if public.check_discount('WELKOM10', 'new@example.com', 34900, 0) ->> 'problem' is not null then raise exception 'expired hold still counted'; end if;
end $$;
-- Paid orders always count.
insert into public.order_items (order_id, product_slug, product_name, quantity, unit_price_cents, line_total_cents, configuration, line_number)
values ('a2000000-0000-4000-8000-000000000002', 'duo', 'Duo', 2, 34900, 69800, '{"product":"duo","personalization":{"text":""}}', 1);
update public.orders set status = 'paid' where id = 'a2000000-0000-4000-8000-000000000002';
do $$ begin
  if public.check_discount('WELKOM10', 'new@example.com', 34900, 0) ->> 'problem' <> 'used_up' then raise exception 'paid use not counted'; end if;
  begin update public.orders set discount_cents = 0, total_cents = 69800 where id = 'a2000000-0000-4000-8000-000000000002';
    raise exception 'FAIL: discount changed afterwards';
  exception when check_violation then null; end;
end $$;

-- Paused and expired codes.
update public.discount_codes set active = false where code = 'GRATISVERZENDEN';
update public.discount_codes set ends_at = now() - interval '1 minute', starts_at = now() - interval '1 day' where code = 'MIN25';
do $$ begin
  if public.check_discount('GRATISVERZENDEN', null, 34900, 1295) ->> 'problem' <> 'invalid' then raise exception 'paused code works'; end if;
  if public.check_discount('MIN25', null, 50000, 0) ->> 'problem' <> 'invalid' then raise exception 'expired code works'; end if;
end $$;

-- Stats for the manager.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}';
do $$
declare s record;
begin
  select * into s from public.discount_code_stats() where code_id = 'd1000000-0000-4000-8000-000000000001';
  if s.uses <> 1 or s.holding <> 1 or s.discount_cents <> 6980 or s.revenue_cents <> 62820 then raise exception 'stats wrong: %', s; end if;
end $$;
reset role;

-- The invoice shows the discount as its own line.
do $$
declare l jsonb;
begin
  if not exists (select 1 from public.site_settings where key = 'business') then return; end if;
  select lines into l from public.invoices where order_id = 'a2000000-0000-4000-8000-000000000002';
  if l is null or not exists (select 1 from jsonb_array_elements(l) x where x ->> 'description' = 'discount' and (x ->> 'total_cents')::int = -6980) then
    raise exception 'invoice discount line missing: %', l;
  end if;
end $$;

select 'ALL DISCOUNT TESTS PASSED';
