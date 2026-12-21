"use server";

import { revalidatePath, updateTag } from "next/cache";
import sharp, { type Metadata } from "sharp";
import { z } from "zod";
import { can, requireAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/request-info";
import {
  checkImageSize,
  checkUploadRequest,
  cleanAlt,
  detectedImageMime,
  isSlotPath,
  looksLikeMp4,
  uploadFolder,
  uploadPath,
} from "@/lib/content/media-rules";
import { getSlot, MAX_STORED_WIDTH, type MediaSlot } from "@/lib/content/media-slots";
import { publicMediaUrl } from "@/lib/content/media-url";
import type { Json } from "@/lib/supabase/database.types";
import { supabasePublicEnv } from "@/lib/supabase/env";
import type { SessionDb } from "@/lib/supabase/session";

export type MediaFormState = { error?: string; message?: string };

const PAGE = "/beheer/foto-en-film";
const BUCKET = "site-media";
const failed = { error: "Dat is niet gelukt. Probeer het opnieuw." };
const slotKey = z.string().max(80).regex(/^media\.[a-zA-Z0-9.-]+$/);

async function audit(db: SessionDb, action: string, slot: MediaSlot, details: Record<string, Json> = {}) {
  const { error } = await db.rpc("log_admin_action", {
    p_action: action,
    p_entity: "media",
    p_entity_id: slot.key,
    p_details: { slot: slot.label, ...details },
  });
  if (error) console.error("audit log failed", action, error.code);
}

/** Same site, signed in with two-step login and the given right. Changes run with the administrator's own rights. */
async function authorise(permission: "media.manage" | "content.edit") {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin(permission);
}

function refreshSite() {
  updateTag("content");
  revalidatePath(PAGE);
}

async function findEntry(db: SessionDb, key: string) {
  const { data, error } = await db
    .from("content_entries")
    .select("id, draft_media_id, published_media_id")
    .eq("key", key)
    .is("locale", null)
    .maybeSingle();
  return { entry: data, error };
}

// ─────────────────────────── Upload ───────────────────────────

export type StartUpload = { ok: true; signedUrl: string; path: string } | { ok: false; error: string };

/**
 * Step 1: a one-time link to upload one file straight to Supabase (files
 * larger than 4.5 MB can't pass through Vercel). Only for this slot's folder.
 */
export async function startUpload(input: { slot: string; type: string; size: number }): Promise<StartUpload> {
  const { admin, db } = await authorise("media.manage");
  if (!can(admin, "content.edit")) return { ok: false, error: "U mag geen foto's of films wijzigen." };
  const key = slotKey.safeParse(input?.slot);
  const slot = key.success ? getSlot(key.data) : undefined;
  if (!slot) return { ok: false, error: "Ongeldige aanvraag." };
  const check = checkUploadRequest(slot, String(input.type ?? ""), Number(input.size));
  if (!check.ok) return check;

  const path = uploadPath(slot.key, check.mime, crypto.randomUUID());
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error("signed upload failed", error?.message);
    return { ok: false, error: "Uploaden kon niet worden gestart. Is de SQL van stap 11 al uitgevoerd in Supabase?" };
  }
  return { ok: true, signedUrl: data.signedUrl, path };
}

/** Removes an upload that didn't pass the checks. */
async function discardFile(db: SessionDb, path: string) {
  const { error } = await db.storage.from(BUCKET).remove([path]);
  if (error) console.error("could not remove rejected upload", error.message);
}

/** A photo: really a photo, large enough; turned upright, scaled down to at most 3840 px and without hidden data (such as GPS location). */
async function processImage(db: SessionDb, slot: MediaSlot, path: string) {
  const { data: blob, error } = await db.storage.from(BUCKET).download(path);
  if (error || !blob) return { error: "De foto kon niet worden gelezen. Probeer het opnieuw." } as const;
  const input = Buffer.from(await blob.arrayBuffer());
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    return { error: "Dit bestand is geen foto die de website kan tonen." } as const;
  }
  const mime = detectedImageMime(meta);
  if (!mime) return { error: "Dit bestand is geen JPG-, PNG-, WebP- of AVIF-foto." } as const;
  // Width as seen upright (phone photos are often stored sideways).
  const sideways = (meta.orientation ?? 1) >= 5;
  const tooSmall = checkImageSize(slot, sideways ? meta.height : meta.width, sideways ? meta.width : meta.height);
  if (tooSmall) return { error: tooSmall } as const;

  // Re-encoding drops all metadata (sharp keeps none unless asked).
  let image = sharp(input).rotate().resize({ width: MAX_STORED_WIDTH, withoutEnlargement: true });
  image =
    mime === "image/jpeg" ? image.jpeg({ quality: 88, mozjpeg: true })
    : mime === "image/png" ? image.png({ compressionLevel: 9 })
    : mime === "image/webp" ? image.webp({ quality: 88 })
    : image.avif({ quality: 60 });
  const { data: output, info } = await image.toBuffer({ resolveWithObject: true });
  const { error: saveError } = await db.storage
    .from(BUCKET)
    .update(path, output, { contentType: mime, cacheControl: "31536000", upsert: true });
  if (saveError) {
    console.error("could not save cleaned photo", saveError.message);
    return { error: "De foto kon niet worden opgeslagen. Probeer het opnieuw." } as const;
  }
  return { mime, size: output.length, width: info.width, height: info.height } as const;
}

/** A film: an MP4 file of at most 50 MB, judging by the file itself. */
async function checkVideo(db: SessionDb, path: string) {
  const folder = path.slice(0, path.lastIndexOf("/"));
  const name = path.slice(path.lastIndexOf("/") + 1);
  const { data: list } = await db.storage.from(BUCKET).list(folder, { search: name, limit: 1 });
  const size = Number((list?.find((f) => f.name === name)?.metadata as { size?: number } | undefined)?.size);
  const url = supabasePublicEnv.url ? publicMediaUrl(supabasePublicEnv.url, path) : null;
  if (!url || !Number.isFinite(size) || size <= 0) return { error: "De film kon niet worden gelezen. Probeer het opnieuw." } as const;
  if (size > 50 * 1024 * 1024) return { error: "Deze film is groter dan 50 MB." } as const;
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-31" }, cache: "no-store" });
    const head = new Uint8Array(await res.arrayBuffer()).slice(0, 32);
    if (!looksLikeMp4(head)) return { error: "Dit bestand is geen MP4-film." } as const;
  } catch {
    return { error: "De film kon niet worden gelezen. Probeer het opnieuw." } as const;
  }
  return { mime: "video/mp4" as const, size, width: null, height: null } as const;
}

/**
 * Step 2, after the browser uploaded the file: check the file itself, record
 * it in the media library and put it in the slot as a draft.
 */
export async function finishUpload(input: { slot: string; path: string; altNl?: string; altEn?: string }): Promise<MediaFormState> {
  const { admin, db } = await authorise("media.manage");
  if (!can(admin, "content.edit")) return { error: "U mag geen foto's of films wijzigen." };
  const key = slotKey.safeParse(input?.slot);
  const slot = key.success ? getSlot(key.data) : undefined;
  const path = String(input?.path ?? "");
  if (!slot || !isSlotPath(slot.key, path)) return { error: "Ongeldige aanvraag." };
  if (slot.kind === "video" ? !path.endsWith(".mp4") : path.endsWith(".mp4")) {
    await discardFile(db, path);
    return { error: "Dit bestand past niet op deze plek." };
  }

  const result = slot.kind === "image" ? await processImage(db, slot, path) : await checkVideo(db, path);
  if ("error" in result) {
    await discardFile(db, path);
    return { error: result.error };
  }

  const { data: media, error: mediaError } = await db
    .from("media")
    .insert({
      path,
      mime_type: result.mime,
      size_bytes: result.size,
      width: result.width,
      height: result.height,
      alt_nl: cleanAlt(input.altNl),
      alt_en: cleanAlt(input.altEn),
    })
    .select("id")
    .single();
  if (mediaError || !media) {
    console.error("media insert failed", mediaError?.code);
    await discardFile(db, path);
    return mediaError?.code === "23514"
      ? { error: "Dit bestand wordt nog niet geaccepteerd. Is de SQL van stap 11 al uitgevoerd in Supabase?" }
      : failed;
  }

  const { entry, error: readError } = await findEntry(db, slot.key);
  if (readError) return failed;
  const { error } = entry
    ? await db.from("content_entries").update({ draft_media_id: media.id }).eq("id", entry.id)
    : await db.from("content_entries").insert({ page_key: slot.section, key: slot.key, locale: null, kind: slot.kind, draft_media_id: media.id });
  if (error) {
    console.error("media slot update failed", error.code);
    return error.code === "23514"
      ? { error: "Deze plek accepteert nog geen films. Voer eerst de SQL van stap 11 uit in Supabase." }
      : failed;
  }
  revalidatePath(PAGE);
  return { message: `Geüpload als concept. Bekijk ${slot.kind === "video" ? "de film" : "de foto"} en klik op Publiceren om hem op de website te zetten.` };
}

// ─────────────────────────── Publish, discard, reset ───────────────────────────

/** One form per slot; the button pressed decides: publish, discard the draft, or back to the file in the code. */
export async function changeSlot(_prev: MediaFormState, form: FormData): Promise<MediaFormState> {
  const { admin, db } = await authorise("content.edit");
  const key = slotKey.safeParse(form.get("slot"));
  const slot = key.success ? getSlot(key.data) : undefined;
  const intent = z.enum(["publish", "discard", "reset"]).safeParse(form.get("intent"));
  if (!slot || !intent.success) return { error: "Ongeldige aanvraag." };
  if (intent.data !== "discard" && !can(admin, "content.publish")) return { error: "U mag niet publiceren." };

  const { entry, error: readError } = await findEntry(db, slot.key);
  if (readError) return failed;
  const what = slot.kind === "video" ? "film" : "foto";

  if (intent.data === "publish") {
    if (!entry?.draft_media_id || entry.draft_media_id === entry.published_media_id) return { message: `Er is geen nieuwe ${what} om te publiceren.` };
    const { error } = await db.from("content_entries").update({ published_media_id: entry.draft_media_id }).eq("id", entry.id);
    if (error) return failed;
    await audit(db, "media.published", slot);
    refreshSite();
    return { message: `Gepubliceerd: de nieuwe ${what} staat op de website.` };
  }
  if (intent.data === "discard") {
    if (!entry || entry.draft_media_id === entry.published_media_id) return { message: "Er is geen concept om weg te gooien." };
    const { error } = await db.from("content_entries").update({ draft_media_id: entry.published_media_id }).eq("id", entry.id);
    if (error) return failed;
    revalidatePath(PAGE);
    return { message: "Concept weggegooid." };
  }
  if (!entry || (!entry.draft_media_id && !entry.published_media_id)) return { message: `Dit is al de standaard${what}.` };
  const { error } = await db.from("content_entries").update({ draft_media_id: null, published_media_id: null }).eq("id", entry.id);
  if (error) return failed;
  await audit(db, "media.reset", slot);
  refreshSite();
  return { message: `De standaard${what} staat weer op de website.` };
}

/** Descriptions (alt text) of an uploaded photo or film; visible straight away if it is published. */
export async function saveMediaAlt(_prev: MediaFormState, form: FormData): Promise<MediaFormState> {
  const { db } = await authorise("media.manage");
  const id = z.string().uuid().safeParse(form.get("media"));
  if (!id.success) return { error: "Ongeldige aanvraag." };
  const { data, error } = await db
    .from("media")
    .update({ alt_nl: cleanAlt(form.get("alt_nl")), alt_en: cleanAlt(form.get("alt_en")) })
    .eq("id", id.data)
    .select("id");
  if (error || !data?.length) return failed;
  refreshSite();
  return { message: "Omschrijving opgeslagen." };
}

/** Puts an earlier upload back as the draft of its slot. */
export async function restoreMediaRevision(_prev: MediaFormState, form: FormData): Promise<MediaFormState> {
  const { db } = await authorise("content.edit");
  const revision = z.coerce.number().int().positive().safeParse(form.get("revision"));
  if (!revision.success) return { error: "Ongeldige aanvraag." };
  const { data: rev } = await db.from("content_revisions").select("entry_id, media_id").eq("id", revision.data).maybeSingle();
  if (!rev?.media_id) return { error: "Bij deze versie hoort geen bestand meer." };
  const { data: entry } = await db.from("content_entries").select("id, draft_media_id").eq("id", rev.entry_id).maybeSingle();
  if (!entry) return { error: "Deze plek bestaat niet meer." };
  if (entry.draft_media_id === rev.media_id) return { message: "Deze versie staat al als concept klaar." };
  const { error } = await db.from("content_entries").update({ draft_media_id: rev.media_id }).eq("id", entry.id);
  if (error) return failed;
  revalidatePath(PAGE);
  return { message: "Teruggezet als concept. Publiceer het om het op de website te zetten." };
}

/** Deletes an old upload that no slot uses any more (frees storage space). */
export async function deleteUpload(_prev: MediaFormState, form: FormData): Promise<MediaFormState> {
  const { db } = await authorise("media.manage");
  const id = z.string().uuid().safeParse(form.get("media"));
  const key = slotKey.safeParse(form.get("slot"));
  const slot = key.success ? getSlot(key.data) : undefined;
  if (!id.success || !slot) return { error: "Ongeldige aanvraag." };
  const { data: file } = await db.from("media").select("path").eq("id", id.data).maybeSingle();
  if (!file || !file.path.startsWith(`${uploadFolder(slot.key)}/`)) return { error: "Dit bestand bestaat niet meer." };
  const { count } = await db
    .from("content_entries")
    .select("id", { count: "exact", head: true })
    .or(`draft_media_id.eq.${id.data},published_media_id.eq.${id.data}`);
  if (count) return { error: "Dit bestand wordt nog gebruikt (als concept of op de website)." };
  const { error } = await db.from("media").delete().eq("id", id.data);
  if (error) return error.code === "23503" ? { error: "Dit bestand wordt nog gebruikt." } : failed;
  await discardFile(db, file.path);
  revalidatePath(PAGE);
  return { message: "Bestand verwijderd." };
}
