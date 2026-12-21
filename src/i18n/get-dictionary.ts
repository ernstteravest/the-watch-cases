import "server-only";
import { cache } from "react";
import { getPublishedContent } from "@/lib/content/published";
import { applyTexts } from "@/lib/content/texts";
import type { Locale } from "./config";
import type { Dictionary } from "./dictionaries/nl";

const dictionaries: Record<Locale, () => Promise<Dictionary>> = {
  nl: () => import("./dictionaries/nl").then((m) => m.default),
  en: () => import("./dictionaries/en").then((m) => m.default),
};

/** The texts for a language: the built-in dictionary with published changes laid over it. */
export const getDictionary = cache(async (locale: Locale): Promise<Dictionary> => {
  const [dict, published] = await Promise.all([dictionaries[locale](), getPublishedContent()]);
  return applyTexts(dict, published.texts[locale]);
});

/** The built-in texts only (for /beheer, to compare against). */
export function getBuiltInDictionary(locale: Locale): Promise<Dictionary> {
  return dictionaries[locale]();
}

export type { Dictionary };
