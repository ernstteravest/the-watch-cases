-- ─────────────────────────────────────────────────────────────────────────────
--  Step 14: configurator colours in the database
--
--   • The leather colours customers can choose for the outside and the inside
--     of the box, managed on /beheer/kleuren (products.manage).
--   • Colours are never deleted (old orders refer to them): they are switched
--     off instead.
--   • Always at least one colour for the outside and one for the inside, and
--     the default colour of each must be on offer there.
--   • Everyone may read the colours (the configurator is public).
--  Starts with the colours the website has today. Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.configurator_colors (
  id                text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(id) <= 40),
  name_nl           text not null check (char_length(trim(name_nl)) between 1 and 40),
  name_en           text not null check (char_length(trim(name_en)) between 1 and 40),
  -- Leather colour, stitching thread, and optional shades for suede and smooth nappa (sRGB).
  hex               text not null check (hex ~ '^#[0-9a-f]{6}$'),
  stitch            text not null check (stitch ~ '^#[0-9a-f]{6}$'),
  suede_hex         text check (suede_hex ~ '^#[0-9a-f]{6}$'),
  nappa_hex         text check (nappa_hex ~ '^#[0-9a-f]{6}$'),
  exterior          boolean not null default false,
  interior          boolean not null default false,
  active            boolean not null default true,
  default_exterior  boolean not null default false,
  default_interior  boolean not null default false,
  sort_order        integer not null default 100 check (sort_order between 0 and 10000),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.profiles (id) on delete set null
);
create unique index if not exists configurator_colors_one_default_exterior on public.configurator_colors (default_exterior) where default_exterior;
create unique index if not exists configurator_colors_one_default_interior on public.configurator_colors (default_interior) where default_interior;

insert into public.configurator_colors
  (id, name_nl, name_en, hex, stitch, suede_hex, nappa_hex, exterior, interior, default_exterior, default_interior, sort_order)
values
  ('money-green',   'Money green',   'Money green',   '#0f4a32', '#d6c9a6', '#145a3d', '#11513a', true,  true,  false, false, 10),
  ('cognac',        'Cognac',        'Cognac',        '#7b4322', '#ead9b8', '#a5663a', null,      true,  true,  false, false, 20),
  ('black',         'Zwart',         'Black',         '#19191a', '#3b3b3d', '#202022', null,      true,  true,  false, false, 30),
  ('dark-brown',    'Donkerbruin',   'Dark brown',    '#3a2416', '#cdb38c', '#4a3020', null,      true,  false, false, false, 40),
  ('navy',          'Navy',          'Navy',          '#20273a', '#e3d3b2', '#2a3350', null,      true,  true,  true,  false, 50),
  ('signal-orange', 'Signaaloranje', 'Signal orange', '#e0621c', '#a8450f', null,      null,      false, true,  false, false, 60),
  ('light-blue',    'Lichtblauw',    'Light blue',    '#9cb7d2', '#7894b2', null,      null,      false, true,  false, false, 70),
  ('beige',         'Beige',         'Beige',         '#dcc6a4', '#bea681', null,      null,      false, true,  false, true,  80),
  ('red',           'Rood',          'Red',           '#7a1420', '#4e0c14', '#741320', null,      false, true,  false, false, 90)
on conflict (id) do nothing;

create or replace function public.configurator_colors_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.name_nl := trim(new.name_nl);
  new.name_en := trim(new.name_en);
  -- A colour that is switched off, or not offered on a side, can't be its default.
  if not new.active or not new.exterior then new.default_exterior := false; end if;
  if not new.active or not new.interior then new.default_interior := false; end if;
  return new;
end;
$$;
revoke all on function public.configurator_colors_touch() from public, anon, authenticated;
drop trigger if exists configurator_colors_touch on public.configurator_colors;
create trigger configurator_colors_touch before insert or update on public.configurator_colors
  for each row execute function public.configurator_colors_touch();

-- After every change: both sides still have a colour on offer and a default.
create or replace function public.configurator_colors_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.configurator_colors where active and exterior) then
    raise exception 'colors_no_exterior' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.configurator_colors where active and interior) then
    raise exception 'colors_no_interior' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.configurator_colors where default_exterior) then
    raise exception 'colors_no_default_exterior' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.configurator_colors where default_interior) then
    raise exception 'colors_no_default_interior' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;
revoke all on function public.configurator_colors_check() from public, anon, authenticated;
drop trigger if exists configurator_colors_check on public.configurator_colors;
create constraint trigger configurator_colors_check after insert or update or delete on public.configurator_colors
  deferrable initially deferred
  for each row execute function public.configurator_colors_check();

-- Make a colour the default for one side (one statement, so the check above
-- sees the old default switched off and the new one switched on together).
create or replace function public.set_default_color(p_color text, p_side text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('products.manage') then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_side = 'exterior' then
    if not exists (select 1 from public.configurator_colors where id = p_color and active and exterior) then
      raise exception 'colors_default_not_offered' using errcode = 'check_violation';
    end if;
    update public.configurator_colors set default_exterior = false where default_exterior and id <> p_color;
    update public.configurator_colors set default_exterior = true where id = p_color;
  elsif p_side = 'interior' then
    if not exists (select 1 from public.configurator_colors where id = p_color and active and interior) then
      raise exception 'colors_default_not_offered' using errcode = 'check_violation';
    end if;
    update public.configurator_colors set default_interior = false where default_interior and id <> p_color;
    update public.configurator_colors set default_interior = true where id = p_color;
  else
    raise exception 'Unknown side' using errcode = 'check_violation';
  end if;
end;
$$;
revoke all on function public.set_default_color(text, text) from public, anon;
grant execute on function public.set_default_color(text, text) to authenticated;

alter table public.configurator_colors enable row level security;
revoke all on public.configurator_colors from anon, authenticated;
grant select on public.configurator_colors to anon, authenticated;
grant insert (id, name_nl, name_en, hex, stitch, suede_hex, nappa_hex, exterior, interior, active, sort_order)
  on public.configurator_colors to authenticated;
-- The default is changed with set_default_color().
grant update (name_nl, name_en, hex, stitch, suede_hex, nappa_hex, exterior, interior, active, sort_order)
  on public.configurator_colors to authenticated;

drop policy if exists "Everyone reads colours" on public.configurator_colors;
create policy "Everyone reads colours" on public.configurator_colors for select to anon, authenticated using (true);
drop policy if exists "Product managers add colours" on public.configurator_colors;
create policy "Product managers add colours" on public.configurator_colors
  for insert to authenticated with check (public.has_permission('products.manage'));
drop policy if exists "Product managers change colours" on public.configurator_colors;
create policy "Product managers change colours" on public.configurator_colors
  for update to authenticated using (public.has_permission('products.manage')) with check (public.has_permission('products.manage'));
