-- Checks for step 11: photos and film (media library limits, slots, publishing).
-- Run on a TEST database after content.test.sql (reuses its accounts).
\set ON_ERROR_STOP 1

-- Manager (media.manage + content.publish).
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}';
do $$
declare
  photo uuid;
  film uuid;
  e public.content_entries;
begin
  insert into public.media (path, mime_type, size_bytes, width, height, alt_nl, alt_en)
  values ('uploads/home-bandduo/a.jpg', 'image/jpeg', 2000000, 2400, 1340, 'Duo', 'Duo') returning id into photo;
  insert into public.media (path, mime_type, size_bytes)
  values ('uploads/home-herofilm/b.mp4', 'video/mp4', 40000000) returning id into film;

  -- Limits: photos up to 10 MB, films up to 50 MB, no other types.
  begin insert into public.media (path, mime_type, size_bytes) values ('uploads/x/big.jpg', 'image/jpeg', 10485761);
    raise exception 'FAIL: photo over 10 MB accepted'; exception when check_violation then null; end;
  begin insert into public.media (path, mime_type, size_bytes) values ('uploads/x/big.mp4', 'video/mp4', 52428801);
    raise exception 'FAIL: film over 50 MB accepted'; exception when check_violation then null; end;
  begin insert into public.media (path, mime_type, size_bytes) values ('uploads/x/a.mov', 'video/quicktime', 1000);
    raise exception 'FAIL: other film type accepted'; exception when check_violation then null; end;

  -- A photo slot takes photos only, a film slot films only.
  begin insert into public.content_entries (page_key, key, locale, kind, draft_media_id) values ('home', 'media.home.bandDuo', null, 'image', film);
    raise exception 'FAIL: film in photo slot'; exception when check_violation then null; end;
  begin insert into public.content_entries (page_key, key, locale, kind, draft_media_id) values ('home', 'media.home.heroFilm', null, 'video', photo);
    raise exception 'FAIL: photo in film slot'; exception when check_violation then null; end;
  begin insert into public.content_entries (page_key, key, locale, kind, draft_media_id) values ('home', 'home.hero.title', 'nl', 'text', photo);
    raise exception 'FAIL: photo on a text'; exception when check_violation then null; end;

  -- Draft, then publish.
  insert into public.content_entries (page_key, key, locale, kind, draft_media_id)
  values ('home', 'media.home.heroFilm', null, 'video', film) returning * into e;
  if exists (select 1 from public.published_content() where key = 'media.home.heroFilm') then raise exception 'draft film visible'; end if;
  update public.content_entries set published_media_id = draft_media_id where id = e.id;

  insert into public.content_entries (page_key, key, locale, kind, draft_media_id, published_media_id)
  values ('home', 'media.home.bandDuo', null, 'image', photo, photo);

  -- A media file in use can't be deleted.
  begin delete from public.media where id = photo; raise exception 'FAIL: used photo deleted';
  exception when foreign_key_violation then null; end;
end $$;
reset role;

-- Visitors see the published film and photo, with the photo's size and descriptions.
set role anon;
do $$ begin
  if (select media_path from public.published_content() where key = 'media.home.heroFilm') <> 'uploads/home-herofilm/b.mp4' then
    raise exception 'published film not visible';
  end if;
  if (select media_width from public.published_content() where key = 'media.home.bandDuo') <> 2400
     or (select alt_en from public.published_content() where key = 'media.home.bandDuo') <> 'Duo' then
    raise exception 'photo details missing';
  end if;
  begin perform 1 from public.media; raise exception 'FAIL: anon read media table';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Drafter (content.edit only): may not upload into the library.
set role authenticated;
set request.jwt.claims to '{"sub":"00000000-0000-0000-0000-000000000010","aal":"aal2"}';
do $$ begin
  begin insert into public.media (path, mime_type, size_bytes) values ('uploads/x/c.jpg', 'image/jpeg', 10);
    raise exception 'FAIL: drafter uploaded'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- The website bucket accepts films up to 50 MB.
do $$ begin
  if not exists (select 1 from storage.buckets where id = 'site-media' and file_size_limit = 52428800 and 'video/mp4' = any (allowed_mime_types)) then
    raise exception 'bucket not updated';
  end if;
end $$;

select 'ALL MEDIA TESTS PASSED';
