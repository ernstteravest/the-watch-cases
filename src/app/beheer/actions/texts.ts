"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { can, requireAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/request-info";
import { builtInTexts } from "@/lib/admin/texts";
import { checkText, sectionOf, type TextLocale } from "@/lib/content/texts";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type TextFormState = { error?: string; message?: string };

const PAGE = "/beheer/teksten";
const localeNames: Record<TextLocale, string> = { nl: "Nederlands", en: "Engels" };

const pathSchema = z.string().max(200).regex(/^[a-zA-Z0-9]+(\.[a-zA-Z0-9]+)*$/);
const localeSchema = z.enum(["nl", "en"]);
const intentSchema = z.enum(["draft", "publish", "discard", "reset"]);

async function audit(db: SessionDb, action: string, path: string, details: Json) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: "content", p_entity_id: path, p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

/** Same site, signed in with two-step login, content.edit. Changes run with the administrator's own rights. */
async function authorise() {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin("content.edit");
}

/** Visitors see the change straight away. */
function refreshSite() {
  updateTag("content");
  revalidatePath(PAGE);
}

const failed = { error: "Opslaan is niet gelukt. Probeer het opnieuw." };

/**
 * One form per text and language. The button pressed decides what happens:
 * save as draft, publish, discard the draft, or go back to the built-in text.
 */
export async function saveText(_prev: TextFormState, form: FormData): Promise<TextFormState> {
  const { admin, db } = await authorise();
  const path = pathSchema.safeParse(form.get("path"));
  const locale = localeSchema.safeParse(form.get("locale"));
  const intent = intentSchema.safeParse(form.get("intent"));
  if (!path.success || !locale.success || !intent.success) return { error: "Ongeldige aanvraag." };

  const original = (await builtInTexts())[locale.data].get(path.data);
  if (original === undefined) return { error: "Deze tekst bestaat niet (meer)." };
  const publishes = intent.data === "publish" || intent.data === "reset";
  if (publishes && !can(admin, "content.publish")) return { error: "U mag teksten niet publiceren." };

  const { data: entry, error: readError } = await db
    .from("content_entries")
    .select("id, draft_value, published_value")
    .eq("key", path.data)
    .eq("locale", locale.data)
    .maybeSingle();
  if (readError) return failed;
  const draft = typeof entry?.draft_value === "string" ? entry.draft_value : null;
  const published = typeof entry?.published_value === "string" ? entry.published_value : null;
  const details = { text: path.data, locale: localeNames[locale.data] };

  // ── Discard the draft: back to what visitors see ──
  if (intent.data === "discard") {
    if (!entry || draft === published) return { message: "Er is geen concept om weg te gooien." };
    const { error } = await db.from("content_entries").update({ draft_value: published }).eq("id", entry.id);
    if (error) return failed;
    revalidatePath(PAGE);
    return { message: "Concept weggegooid." };
  }

  // ── Back to the built-in text ──
  if (intent.data === "reset") {
    if (!entry || (draft === null && published === null)) return { message: "Dit is al de standaardtekst." };
    const { error } = await db.from("content_entries").update({ draft_value: null, published_value: null }).eq("id", entry.id);
    if (error) return failed;
    await audit(db, "content.reset", path.data, details);
    refreshSite();
    return { message: "De standaardtekst staat weer op de website." };
  }

  // ── Save as draft, or publish ──
  const checked = checkText(path.data, original, String(form.get("text") ?? ""));
  if (!checked.ok) return { error: checked.error };
  const value = checked.value;
  const publish = intent.data === "publish";

  if (!publish && value === (draft ?? published ?? original)) return { message: "Geen wijziging." };
  if (publish && value === published && (draft === null || draft === published)) return { message: "Deze tekst staat al zo op de website." };
  if (publish && value === original && published === null) return { message: "Dit is al de standaardtekst." };

  const change = publish ? { draft_value: value, published_value: value } : { draft_value: value };
  const { error } = entry
    ? await db.from("content_entries").update(change).eq("id", entry.id)
    : await db.from("content_entries").insert({ page_key: sectionOf(path.data), key: path.data, locale: locale.data, kind: "text", ...change });
  if (error) {
    console.error("content save failed", error.code);
    if (error.code === "23503") return { error: "Deze sectie is nog niet ingesteld. Voer eerst de SQL van stap 10 uit in Supabase." };
    if (error.code === "42501") return { error: "U heeft hiervoor geen toestemming." };
    return failed;
  }

  if (publish) {
    await audit(db, "content.published", path.data, details);
    refreshSite();
    return { message: "Gepubliceerd: de nieuwe tekst staat op de website." };
  }
  revalidatePath(PAGE);
  return { message: "Concept opgeslagen. Bezoekers zien het pas na publiceren." };
}

/** Puts an older version back as a draft; it goes live once published. */
export async function restoreRevision(_prev: TextFormState, form: FormData): Promise<TextFormState> {
  const { db } = await authorise();
  const id = z.coerce.number().int().positive().safeParse(form.get("revision"));
  if (!id.success) return { error: "Ongeldige aanvraag." };

  const { data: revision } = await db.from("content_revisions").select("entry_id, value").eq("id", id.data).maybeSingle();
  if (!revision) return { error: "Deze versie bestaat niet meer." };
  const { data: entry } = await db.from("content_entries").select("id, key, locale, draft_value").eq("id", revision.entry_id).maybeSingle();
  if (!entry || (entry.locale !== "nl" && entry.locale !== "en")) return { error: "Deze tekst bestaat niet meer." };
  if (typeof revision.value !== "string") return { error: "Bij deze versie hoort de standaardtekst. Gebruik “Origineel herstellen”." };

  // Check again: the built-in text (and its placeholders) may have changed since.
  const original = (await builtInTexts())[entry.locale].get(entry.key);
  if (original === undefined) return { error: "Deze tekst bestaat niet (meer)." };
  const checked = checkText(entry.key, original, revision.value);
  if (!checked.ok) return { error: `Deze versie past niet meer: ${checked.error}` };
  if (entry.draft_value === checked.value) return { message: "Deze versie staat al als concept klaar." };

  const { error } = await db.from("content_entries").update({ draft_value: checked.value }).eq("id", entry.id);
  if (error) return failed;
  revalidatePath(PAGE);
  return { message: "Teruggezet als concept. Publiceer het om het op de website te zetten." };
}
