-- Checks for step 10: website texts (sections, drafts, publishing, going back to the standard text).
-- Run on a TEST database after admin.test.sql (reuses its accounts).
\set ON_ERROR_STOP 1

-- All sections of /beheer/teksten exist, in order.
do $$ begin
  if (select count(*) from public.content_pages
      where key in ('home','collection','product','configurator','cart','checkout','pages','nav','footer','announcement','meta','a11y')) <> 12
  then raise exception 'sections missing'; end if;
  if (select key from public.content_pages order by sort_order limit 1) <> 'home' then raise exception 'home should come first'; end if;
end $$;

-- Manager: draft, publish, then back to the standard text.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}';
do $$
declare e public.content_entries;
begin
  insert into public.content_entries (page_key, key, locale, kind, draft_value)
  values ('pages', 'pages.privacy.intro', 'nl', 'text', to_jsonb('Eerste alinea.' || chr(10) || chr(10) || 'Tweede alinea.'::text))
  returning * into e;
  if exists (select 1 from public.published_content() where key = 'pages.privacy.intro') then raise exception 'draft visible to visitors'; end if;

  update public.content_entries set published_value = draft_value where id = e.id returning * into e;
  if (select value from public.published_content() where key = 'pages.privacy.intro' and locale = 'nl') <> e.draft_value then
    raise exception 'published text not visible';
  end if;

  update public.content_entries set draft_value = null, published_value = null where id = e.id returning * into e;
  if e.published_at is not null then raise exception 'reset should clear published_at'; end if;
  if exists (select 1 from public.published_content() where key = 'pages.privacy.intro') then raise exception 'reset text still visible'; end if;
  if (select array_agg(action order by id) from public.content_revisions where entry_id = e.id) <> array['draft','publish','draft','unpublish'] then
    raise exception 'revisions wrong: %', (select array_agg(action order by id) from public.content_revisions where entry_id = e.id);
  end if;

  -- A section that doesn't exist is refused.
  begin
    insert into public.content_entries (page_key, key, locale, kind, draft_value) values ('nope', 'nope.x', 'nl', 'text', '"x"');
    raise exception 'FAIL: unknown section accepted';
  exception when foreign_key_violation then null; end;
end $$;
reset role;

-- Drafter (content.edit only): may save drafts, may not go back to the standard text either.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000010","aal":"aal2"}';
do $$
declare e public.content_entries;
begin
  update public.content_entries set draft_value = '"Concept van drafter"'
  where key = 'home.hero.titleLine1' and locale = 'nl' returning * into e;
  if e.id is null then raise exception 'drafter could not save a draft'; end if;
  begin
    update public.content_entries set published_value = null where id = e.id;
    raise exception 'FAIL: drafter unpublished';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Visitors: only published texts, never drafts, never the tables themselves.
set role anon;
do $$ begin
  if exists (select 1 from public.published_content() where value = '"Concept van drafter"') then raise exception 'FAIL: draft leaked'; end if;
  begin perform 1 from public.content_revisions; raise exception 'FAIL: anon read revisions';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'ALL CONTENT TESTS PASSED';
