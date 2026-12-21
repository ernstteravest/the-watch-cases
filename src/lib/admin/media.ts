import "server-only";
import { mediaSlots, type MediaSlot } from "@/lib/content/media-slots";
import { publicMediaUrl } from "@/lib/content/media-url";
import type { MediaRow } from "@/lib/supabase/database.types";
import { supabasePublicEnv } from "@/lib/supabase/env";
import type { SessionDb } from "@/lib/supabase/session";

export type MediaFile = Pick<MediaRow, "id" | "path" | "mime_type" | "size_bytes" | "width" | "height" | "alt_nl" | "alt_en" | "created_at"> & {
  url: string | null;
};

export type SlotView = {
  slot: MediaSlot;
  draft: MediaFile | null;
  published: MediaFile | null;
  /** "standard": the file in the code; "live": an upload is published; "draft": an upload waits for publishing. */
  state: "standard" | "live" | "draft";
};

const columns = "id, path, mime_type, size_bytes, width, height, alt_nl, alt_en, created_at";
const withUrl = (m: Omit<MediaFile, "url">): MediaFile => ({
  ...m,
  url: supabasePublicEnv.url ? publicMediaUrl(supabasePublicEnv.url, m.path) : null,
});

/** Every slot with its draft and published upload. */
export async function loadSlots(db: SessionDb): Promise<SlotView[]> {
  const keys = mediaSlots.map((s) => s.key);
  const { data: entries, error } = await db
    .from("content_entries")
    .select("key, draft_media_id, published_media_id")
    .in("key", keys)
    .is("locale", null);
  if (error) console.error("media entries failed", error.code);
  const ids = [...new Set((entries ?? []).flatMap((e) => [e.draft_media_id, e.published_media_id]).filter((id): id is string => !!id))];
  const { data: files } = ids.length ? await db.from("media").select(columns).in("id", ids) : { data: [] };
  const byId = new Map((files ?? []).map((f) => [f.id, withUrl(f)]));
  return mediaSlots.map((slot) => {
    const e = (entries ?? []).find((x) => x.key === slot.key);
    const draft = e?.draft_media_id ? (byId.get(e.draft_media_id) ?? null) : null;
    const published = e?.published_media_id ? (byId.get(e.published_media_id) ?? null) : null;
    const state = draft && draft.id !== published?.id ? "draft" : published ? "live" : "standard";
    return { slot, draft, published, state };
  });
}

export type MediaRevision = { id: number; action: "draft" | "publish" | "unpublish"; at: string; by: string | null; file: MediaFile | null };

/** All versions of one slot, newest first, with the files that still exist. */
export async function loadMediaHistory(db: SessionDb, key: string, limit = 30): Promise<MediaRevision[]> {
  const { data: entry } = await db.from("content_entries").select("id").eq("key", key).is("locale", null).maybeSingle();
  if (!entry) return [];
  const { data: revisions } = await db
    .from("content_revisions")
    .select("id, action, media_id, created_by, created_at")
    .eq("entry_id", entry.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  const ids = [...new Set((revisions ?? []).map((r) => r.media_id).filter((id): id is string => !!id))];
  const { data: files } = ids.length ? await db.from("media").select(columns).in("id", ids) : { data: [] };
  const byId = new Map((files ?? []).map((f) => [f.id, withUrl(f)]));
  // Names are only readable for administrators who manage users.
  const people = [...new Set((revisions ?? []).map((r) => r.created_by).filter((id): id is string => !!id))];
  const { data: profiles } = people.length ? await db.from("profiles").select("id, full_name, email").in("id", people) : { data: [] };
  const names = new Map((profiles ?? []).map((p) => [p.id, p.full_name || p.email]));
  return (revisions ?? []).map((r) => ({
    id: r.id,
    action: r.action,
    at: r.created_at,
    by: r.created_by ? (names.get(r.created_by) ?? null) : null,
    file: r.media_id ? (byId.get(r.media_id) ?? null) : null,
  }));
}
