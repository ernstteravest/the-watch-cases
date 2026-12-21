-- Checks for step 6: order status steps, logo check, shipping details and refunds.
-- Run on a TEST database after admin.test.sql (it reuses those test accounts).
\set ON_ERROR_STOP 1

-- Two fresh orders, made as the website server would.
set role service_role;
do $$
declare c uuid;
begin
  insert into public.customers (email, first_name) values ('orders-test@example.com', 'Olga') returning id into c;
  insert into public.orders (id, customer_id, locale, subtotal_cents, total_cents, shipping_country, shipping_address, requires_logo_review)
  values ('00000000-0000-0000-0000-0000000000f1', c, 'nl', 40000, 40000, 'NL', '{}', true),
         ('00000000-0000-0000-0000-0000000000f2', c, 'nl', 30000, 30000, 'NL', '{}', false),
         ('00000000-0000-0000-0000-0000000000f3', c, 'nl', 20000, 20000, 'NL', '{}', false);
end $$;
reset role;

-- ── Support (MFA) in /beheer ─────────────────────────────────────
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000d","aal":"aal2"}';
do $$
declare o public.orders;
begin
  -- An unpaid order cannot be marked paid or put into production by hand.
  begin update public.orders set status = 'paid' where id = '00000000-0000-0000-0000-0000000000f1';
        raise exception 'FAIL: admin marked an order paid';
  exception when check_violation then null; end;
  begin update public.orders set status = 'in_production' where id = '00000000-0000-0000-0000-0000000000f2';
        raise exception 'FAIL: unpaid order went into production';
  exception when check_violation then null; end;

  -- Shipping details cannot be filled in before production.
  begin update public.orders set carrier = 'postnl' where id = '00000000-0000-0000-0000-0000000000f2';
        raise exception 'FAIL: tracking on an unpaid order';
  exception when check_violation then null; end;

  -- Cancelling an unpaid order is allowed and stamps the time.
  update public.orders set status = 'cancelled' where id = '00000000-0000-0000-0000-0000000000f3' returning * into o;
  if o.cancelled_at is null then raise exception 'cancelled_at not set'; end if;
  -- Cancelled is final.
  begin update public.orders set status = 'pending_payment' where id = o.id; raise exception 'FAIL: reopened a cancelled order';
  exception when check_violation then null; end;
end $$;
reset role;

-- The payment webhook (server) marks both open orders as paid.
set role service_role;
update public.orders set status = 'paid' where id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
reset role;

set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000d","aal":"aal2"}';
do $$
declare o public.orders; n int;
begin
  -- A paid order cannot be cancelled by hand (the money must be returned first).
  begin update public.orders set status = 'cancelled' where id = '00000000-0000-0000-0000-0000000000f2';
        raise exception 'FAIL: admin cancelled a paid order without refund';
  exception when check_violation then null; end;
  begin update public.orders set status = 'refunded' where id = '00000000-0000-0000-0000-0000000000f2';
        raise exception 'FAIL: admin marked refunded without refund';
  exception when check_violation then null; end;
  -- Steps cannot be skipped.
  begin update public.orders set status = 'shipped' where id = '00000000-0000-0000-0000-0000000000f2';
        raise exception 'FAIL: skipped production';
  exception when check_violation then null; end;

  -- Logo orders wait for the logo check.
  begin update public.orders set status = 'in_production' where id = '00000000-0000-0000-0000-0000000000f1';
        raise exception 'FAIL: production started before logo approval';
  exception when check_violation then null; end;

  -- Approval time and approver are set by the database, whatever the browser sends.
  update public.orders set logo_approved_at = '2000-01-01' where id = '00000000-0000-0000-0000-0000000000f1' returning * into o;
  if o.logo_approved_at < now() - interval '1 minute' then raise exception 'FAIL: approval time accepted from browser'; end if;
  if o.logo_approved_by <> auth.uid() then raise exception 'approver not stamped'; end if;
  begin update public.orders set logo_approved_by = '00000000-0000-0000-0000-00000000000a' where id = o.id;
        raise exception 'FAIL: approver changed directly';
  exception when insufficient_privilege then null; end;
  -- An order without a logo has nothing to approve.
  begin update public.orders set logo_approved_at = now() where id = '00000000-0000-0000-0000-0000000000f2';
        raise exception 'FAIL: approved a logo that does not exist';
  exception when check_violation then null; end;

  update public.orders set status = 'in_production' where id = o.id;
  -- The approval cannot be withdrawn once production started.
  begin update public.orders set logo_approved_at = null where id = o.id; raise exception 'FAIL: withdrew approval in production';
  exception when check_violation then null; end;

  -- Shipping needs a carrier and a code.
  begin update public.orders set status = 'shipped' where id = o.id; raise exception 'FAIL: shipped without tracking';
  exception when check_violation then null; end;
  begin update public.orders set status = 'shipped', carrier = 'postnl' where id = o.id; raise exception 'FAIL: shipped without code';
  exception when check_violation then null; end;
  begin update public.orders set tracking_url = 'javascript:alert(1)' where id = o.id; raise exception 'FAIL: unsafe tracking link';
  exception when check_violation then null; end;
  update public.orders set status = 'shipped', carrier = 'postnl', tracking_code = '3SABC1234567', tracking_url = 'https://example.com/t/3SABC1234567'
    where id = o.id returning * into o;
  if o.shipped_at is null then raise exception 'shipped_at not set'; end if;

  -- Undo, redo, delivered.
  update public.orders set status = 'in_production' where id = o.id returning * into o;
  if o.shipped_at is not null then raise exception 'shipped_at not cleared on undo'; end if;
  update public.orders set status = 'shipped' where id = o.id;
  update public.orders set status = 'delivered' where id = o.id returning * into o;
  if o.delivered_at is null then raise exception 'delivered_at not set'; end if;

  -- Every step is in the history.
  select count(*) into n from public.order_status_history where order_id = o.id;
  if n <> 7 then raise exception 'expected 7 history rows, got %', n; end if;

  -- Admins cannot write payments or refunds themselves.
  begin insert into public.payments (order_id, provider, kind, provider_ref, amount_cents, status)
        values (o.id, 'stripe', 'refund', 're_fake', 100, 'succeeded'); raise exception 'FAIL: admin wrote a refund';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- An editor cannot touch orders at all.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000c","aal":"aal2"}';
do $$
declare n int;
begin
  update public.orders set notes = 'x' where id = '00000000-0000-0000-0000-0000000000f2';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: editor changed an order'; end if;
end $$;
reset role;

-- ── Website server: refunds ──────────────────────────────────────
set role service_role;
do $$
declare o public.orders;
begin
  insert into public.payments (order_id, provider, kind, provider_ref, amount_cents, status)
  values ('00000000-0000-0000-0000-0000000000f2', 'stripe', 'payment', 'pi_test_f2', 30000, 'succeeded');
  insert into public.payments (order_id, provider, kind, provider_ref, amount_cents, status, reason)
  values ('00000000-0000-0000-0000-0000000000f2', 'stripe', 'refund', 're_test_1', 10000, 'succeeded', 'Kras op deksel');
  -- More than what is left is refused.
  begin insert into public.payments (order_id, provider, kind, provider_ref, amount_cents, status)
        values ('00000000-0000-0000-0000-0000000000f2', 'stripe', 'refund', 're_test_2', 20001, 'pending');
        raise exception 'FAIL: refunded more than paid';
  exception when check_violation then null; end;
  -- A failed refund does not count.
  insert into public.payments (order_id, provider, kind, provider_ref, amount_cents, status)
  values ('00000000-0000-0000-0000-0000000000f2', 'stripe', 'refund', 're_test_3', 20000, 'failed');
  insert into public.payments (order_id, provider, kind, provider_ref, amount_cents, status)
  values ('00000000-0000-0000-0000-0000000000f2', 'stripe', 'refund', 're_test_4', 20000, 'succeeded');

  -- After a full refund the server may cancel the paid order.
  update public.orders set status = 'cancelled', cancel_reason = 'Klant zag af van bestelling'
    where id = '00000000-0000-0000-0000-0000000000f2' returning * into o;
  if o.cancelled_at is null then raise exception 'cancelled_at not set by server'; end if;
  -- Even the server cannot reopen it.
  begin update public.orders set status = 'paid' where id = o.id; raise exception 'FAIL: server reopened cancelled order';
  exception when check_violation then null; end;

  -- A delivered order can be refunded (return).
  update public.orders set status = 'refunded' where id = '00000000-0000-0000-0000-0000000000f1';
end $$;
reset role;

select 'ALL ORDER TESTS PASSED' as result;
