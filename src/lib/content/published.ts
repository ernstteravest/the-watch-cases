import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { TextLocale, TextOverride } from "@/lib/content/texts";
import { createPublicClient } from "@/lib/supabase/server";

export type PublishedMedia = { path: string; width: number | null; height: number | null; alt: Record<TextLocale, string> };
export type PublishedContent = { texts: Record<TextLocale, TextOverride[]>; media: Record<string, PublishedMedia> };

/**
 * Everything published in /beheer (texts, photos and films), cached and
 * refreshed straight away when something is published (tag "content").
 * If the database isn't configured or can't be reached, nothing is returned
 * and the website shows its built-in texts, photos and film.
 */
export async function getPublishedContent(): Promise<PublishedContent> {
  "use cache";
  cacheTag("content");

  const content: PublishedContent = { texts: { nl: [], en: [] }, media: {} };
  const db = createPublicClient();
  if (!db) {
    cacheLife("hours");
    return content;
  }
  const { data, error } = await db.rpc("published_content");
  if (error) {
    // Try again soon rather than showing the built-in content for hours.
    console.error("[content] Could not load published content from Supabase; using built-in content.", error.message);
    cacheLife("minutes");
    return content;
  }
  cacheLife("hours");
  for (const row of data ?? []) {
    if (row.kind === "text" && (row.locale === "nl" || row.locale === "en") && typeof row.value === "string") {
      content.texts[row.locale].push({ key: row.key, value: row.value });
    } else if ((row.kind === "image" || row.kind === "video") && row.locale === null && row.media_path) {
      content.media[row.key] = {
        path: row.media_path,
        width: row.media_width,
        height: row.media_height,
        alt: { nl: row.alt_nl ?? "", en: row.alt_en ?? "" },
      };
    }
  }
  return content;
}
