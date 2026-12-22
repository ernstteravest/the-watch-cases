-- Checks for step 14: configurator colours.
-- Run on a TEST database after the other test files (reuses their accounts).
\set ON_ERROR_STOP 1

-- Seeded with today's colours; visitors can read them.
set role anon;
set request.jwt.claims to '';
do $$ begin
  if (select count(*) from public.configurator_colors) <> 9 then raise exception 'seed wrong'; end if;
  if (select id from public.configurator_colors where default_exterior) <> 'navy'
     or (select id from public.configurator_colors where default_interior) <> 'beige' then raise exception 'defaults wrong'; end if;
  begin update public.configurator_colors set active = false where id = 'red'; raise exception 'FAIL: visitor changed a colour';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- A co-founder adds and changes colours; an editor (no products.manage) may not.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000011","aal":"aal2"}';
insert into public.configurator_colors (id, name_nl, name_en, hex, stitch, suede_hex, exterior, interior, sort_order)
values ('bordeaux', 'Bordeaux', 'Burgundy', '#5a1a24', '#e0c9a8', '#6a2230', true, true, 95);
do $$ begin
  if (select updated_by from public.configurator_colors where id = 'bordeaux') <> '00000000-0000-0000-0000-000000000011' then raise exception 'author not stored'; end if;
  begin insert into public.configurator_colors (id, name_nl, name_en, hex, stitch) values ('Fout Id', 'x', 'x', '#000000', '#000000');
    raise exception 'FAIL: bad id accepted';
  exception when check_violation then null; end;
  begin insert into public.configurator_colors (id, name_nl, name_en, hex, stitch) values ('roze', 'Roze', 'Pink', 'pink', '#000000');
    raise exception 'FAIL: bad colour accepted';
  exception when check_violation then null; end;
  begin update public.configurator_colors set default_exterior = true where id = 'black';
    raise exception 'FAIL: default changed directly';
  exception when insufficient_privilege then null; end;
end $$;

-- New default for the outside.
select public.set_default_color('bordeaux', 'exterior');
do $$ begin
  if (select array_agg(id) from public.configurator_colors where default_exterior) <> array['bordeaux'] then raise exception 'default not moved'; end if;
  begin perform public.set_default_color('signal-orange', 'exterior'); raise exception 'FAIL: default not on offer';
  exception when check_violation then null; end;
end $$;
reset role;

-- Switching the default off fails when the transaction ends (no default left).
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000011","aal":"aal2"}';
do $$ begin
  begin
    update public.configurator_colors set active = false where id = 'bordeaux';
    set constraints all immediate;
    raise exception 'FAIL: default switched off';
  exception when check_violation then
    if sqlerrm <> 'colors_no_default_exterior' then raise; end if;
  end;
end $$;
-- Taking every interior colour off is refused too.
do $$ begin
  begin
    update public.configurator_colors set interior = false;
    set constraints all immediate;
    raise exception 'FAIL: no interior colours left';
  exception when check_violation then null; end;
end $$;
-- A normal colour can be switched off and on again.
update public.configurator_colors set active = false where id = 'red';
update public.configurator_colors set active = true where id = 'red';
reset role;

set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000c","aal":"aal2"}';
do $$ begin
  update public.configurator_colors set name_nl = 'Hack' where id = 'red';
  if (select name_nl from public.configurator_colors where id = 'red') = 'Hack' then raise exception 'FAIL: editor changed a colour'; end if;
  begin perform public.set_default_color('black', 'exterior'); raise exception 'FAIL: editor set a default';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'ALL COLOUR TESTS PASSED';
