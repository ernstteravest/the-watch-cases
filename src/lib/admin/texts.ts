import "server-only";
import { getBuiltInDictionary } from "@/i18n/get-dictionary";
import { flattenTexts, isLongText, sectionOf, type TextLocale } from "@/lib/content/texts";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export const textLocales = ["nl", "en"] as const satisfies readonly TextLocale[];

export type TextVersion = {
  /** The built-in text from the dictionary files. */
  original: string;
  draft: string | null;
  published: string | null;
  draftAt: string | null;
  publishedAt: string | null;
};

export type TextItem = { path: string; long: boolean; nl: TextVersion; en: TextVersion };

export type TextState = "standard" | "live" | "draft";

/** Standard text, a published change, or a draft visitors don't see yet. */
export function textState(v: TextVersion): TextState {
  if (v.draft !== null && v.draft !== v.published) return "draft";
  return v.published !== null ? "live" : "standard";
}

/** What the editor starts from: the draft, else what's live, else the built-in text. */
export const currentText = (v: TextVersion) => v.draft ?? v.published ?? v.original;

const asText = (value: Json | null) => (typeof value === "string" ? value : null);

/** All built-in texts per language, as path → text. */
export async function builtInTexts(): Promise<Record<TextLocale, Map<string, string>>> {
  const [nl, en] = await Promise.all([getBuiltInDictionary("nl"), getBuiltInDictionary("en")]);
  return { nl: flattenTexts(nl), en: flattenTexts(en) };
}

/** Sections in the order of /beheer/teksten (from the database, see 20261224100000_content_sections.sql). */
export async function listSections(db: SessionDb) {
  const { data, error } = await db.from("content_pages").select("key, label_nl, sort_order").order("sort_order");
  if (error) console.error("content sections failed", error.code);
  return (data ?? []).map((s) => ({ key: s.key, label: s.label_nl }));
}

/** Texts for the given paths, with their drafts and published versions. */
async function loadItems(db: SessionDb, paths: string[], texts: Record<TextLocale, Map<string, string>>): Promise<TextItem[]> {
  if (paths.length === 0) return [];
  const sections = [...new Set(paths.map(sectionOf))];
  const { data, error } = await db
    .from("content_entries")
    .select("key, locale, draft_value, published_value, draft_updated_at, published_at")
    .eq("kind", "text")
    .in("page_key", sections);
  if (error) console.error("content entries failed", error.code);
  const rows = new Map((data ?? []).map((r) => [`${r.locale}:${r.key}`, r]));
  const version = (path: string, locale: TextLocale): TextVersion => {
    const row = rows.get(`${locale}:${path}`);
    return {
      original: texts[locale].get(path) ?? "",
      draft: asText(row?.draft_value ?? null),
      published: asText(row?.published_value ?? null),
      draftAt: row?.draft_updated_at ?? null,
      publishedAt: row?.published_at ?? null,
    };
  };
  return paths.map((path) => ({ path, long: isLongText(path), nl: version(path, "nl"), en: version(path, "en") }));
}

/** All texts of one section, in dictionary order. */
export async function loadSection(db: SessionDb, section: string): Promise<TextItem[]> {
  const texts = await builtInTexts();
  const paths = [...texts.nl.keys()].filter((p) => sectionOf(p) === section);
  return loadItems(db, paths, texts);
}

const normalise = (s: string) => s.toLocaleLowerCase("nl").normalize("NFD").replace(/\p{M}/gu, "");

/** Texts containing the search words in Dutch or English (built-in, draft or published). */
export async function searchTexts(db: SessionDb, query: string, limit = 40): Promise<{ items: TextItem[]; more: boolean }> {
  const texts = await builtInTexts();
  const all = await loadItems(db, [...texts.nl.keys()], texts);
  const words = normalise(query).split(/\s+/).filter(Boolean);
  const hits = all.filter((item) => {
    const haystack = normalise(
      textLocales.flatMap((l) => [item[l].original, item[l].draft ?? "", item[l].published ?? ""]).join(" "),
    );
    return words.every((w) => haystack.includes(w));
  });
  return { items: hits.slice(0, limit), more: hits.length > limit };
}

export type TextRevision = {
  id: number;
  locale: TextLocale;
  action: "draft" | "publish" | "unpublish";
  value: string | null;
  at: string;
  by: string | null;
};

/** The change history of one text, newest first (both languages). */
export async function loadHistory(db: SessionDb, path: string, limit = 30): Promise<TextRevision[]> {
  const { data: entries } = await db.from("content_entries").select("id, locale").eq("key", path).eq("kind", "text");
  if (!entries?.length) return [];
  const localeOf = new Map(entries.map((e) => [e.id, e.locale as TextLocale]));
  const { data: revisions, error } = await db
    .from("content_revisions")
    .select("id, entry_id, action, value, created_by, created_at")
    .in("entry_id", [...localeOf.keys()])
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) console.error("content revisions failed", error.code);
  // Names are only readable for administrators who manage users; others see "a manager".
  const ids = [...new Set((revisions ?? []).map((r) => r.created_by).filter((id): id is string => !!id))];
  const { data: people } = ids.length ? await db.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name || p.email]));
  return (revisions ?? []).map((r) => ({
    id: r.id,
    locale: localeOf.get(r.entry_id) ?? "nl",
    action: r.action,
    value: asText(r.value),
    at: r.created_at,
    by: r.created_by ? (names.get(r.created_by) ?? null) : null,
  }));
}
