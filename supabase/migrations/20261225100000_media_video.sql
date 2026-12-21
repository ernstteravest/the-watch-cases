-- Step 11: photos and film.
-- The media library may now also hold MP4 films (at most 50 MB; photos stay
-- at most 10 MB), and a website slot can hold a film. A photo slot only
-- accepts photos and a film slot only films. Safe to run more than once.

alter table public.media drop constraint if exists media_mime_type_check;
alter table public.media add constraint media_mime_type_check
  check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4'));

alter table public.media drop constraint if exists media_size_bytes_check;
alter table public.media add constraint media_size_bytes_check
  check (size_bytes > 0 and size_bytes <= case when mime_type = 'video/mp4' then 52428800 else 10485760 end);

alter table public.content_entries drop constraint if exists content_entries_kind_check;
alter table public.content_entries add constraint content_entries_kind_check
  check (kind in ('text', 'rich_text', 'image', 'video', 'link', 'boolean'));

alter table public.content_entries drop constraint if exists content_entries_image_has_media;
alter table public.content_entries add constraint content_entries_image_has_media
  check (kind not in ('image', 'video') or (draft_value is null and published_value is null));

-- A photo slot holds a photo, a film slot a film; text entries hold no media.
create or replace function public.check_content_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m uuid;
  mime text;
begin
  foreach m in array array[new.draft_media_id, new.published_media_id] loop
    continue when m is null;
    select mime_type into mime from public.media where id = m;
    if new.kind = 'image' and mime not like 'image/%'
       or new.kind = 'video' and mime <> 'video/mp4'
       or new.kind not in ('image', 'video') then
      raise exception 'This file type does not fit this slot' using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.check_content_media() from public, anon, authenticated;
drop trigger if exists content_entries_media_kind on public.content_entries;
create trigger content_entries_media_kind before insert or update of draft_media_id, published_media_id, kind
  on public.content_entries for each row execute function public.check_content_media();

-- Storage: allow films in the public website bucket.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4']
where id = 'site-media';
