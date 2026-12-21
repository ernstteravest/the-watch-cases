import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { cache } from "react";
import { applyTexts, type TextLocale, type TextOverride } from "@/lib/content/texts";
import { createPublicClient } from "@/lib/supabase/server";
import type { Locale } from "./config";
import type { Dictionary } from "./dictionaries/nl";

const dictionaries: Record<Locale, () => Promise<Dictionary>> = {
  nl: () => import("./dictionaries/nl").then((m) => m.default),
  en: () => import("./dictionaries/en").then((m) => m.default),
};

type PublishedTexts = Record<TextLocale, TextOverride[]>;

/**
 * Texts published in /beheer/teksten, cached and refreshed straight away when
 * something is published (tag "content"). If the database isn't configured or
 * can't be reached, nothing is returned and the built-in texts are shown.
 */
async function getPublishedTexts(): Promise<PublishedTexts> {
  "use cache";
  cacheTag("content");

  const texts: PublishedTexts = { nl: [], en: [] };
  const db = createPublicClient();
  if (!db) {
    cacheLife("hours");
    return texts;
  }
  const { data, error } = await db.rpc("published_content");
  if (error) {
    // Try again soon rather than showing built-in texts for hours.
    console.error("[texts] Could not load published texts from Supabase; using built-in texts.", error.message);
    cacheLife("minutes");
    return texts;
  }
  cacheLife("hours");
  for (const row of data ?? []) {
    if (row.kind === "text" && (row.locale === "nl" || row.locale === "en") && typeof row.value === "string") {
      texts[row.locale].push({ key: row.key, value: row.value });
    }
  }
  return texts;
}

/** The texts for a language: the built-in dictionary with published changes laid over it. */
export const getDictionary = cache(async (locale: Locale): Promise<Dictionary> => {
  const [dict, published] = await Promise.all([dictionaries[locale](), getPublishedTexts()]);
  return applyTexts(dict, published[locale]);
});

/** The built-in texts only (for /beheer, to compare against). */
export function getBuiltInDictionary(locale: Locale): Promise<Dictionary> {
  return dictionaries[locale]();
}

export type { Dictionary };
