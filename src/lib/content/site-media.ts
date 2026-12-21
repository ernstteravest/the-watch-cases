import "server-only";
import type { StaticImageData } from "next/image";
import { cache } from "react";
import type { Locale } from "@/i18n/config";
import { getPublishedContent } from "@/lib/content/published";
import { getSlot } from "@/lib/content/media-slots";
import { publicMediaUrl, uploadedImage } from "@/lib/content/media-url";
import { supabasePublicEnv } from "@/lib/supabase/env";

export type SiteMedia = {
  /** The published photo for a slot, or the built-in one. */
  image(key: string, fallback?: StaticImageData): StaticImageData;
  /** The description of the published photo in this language, if one was given. */
  alt(key: string, locale: Locale): string | undefined;
  /** The published film for a slot, or the built-in one. */
  video(key: string): string;
};

/** Photos and films for this request: published uploads where there are any, else the files in the code. */
export const getSiteMedia = cache(async (): Promise<SiteMedia> => {
  const { media } = await getPublishedContent();
  const url = (key: string) => {
    const m = media[key];
    return m && supabasePublicEnv.url ? publicMediaUrl(supabasePublicEnv.url, m.path) : null;
  };
  return {
    image(key, fallback) {
      const slot = getSlot(key);
      const original = fallback ?? (slot?.kind === "image" ? slot.original : undefined);
      if (!original) throw new Error(`Unknown photo slot: ${key}`);
      const src = slot?.kind === "image" ? url(key) : null;
      return src ? uploadedImage(src, media[key].width, media[key].height, original) : original;
    },
    alt(key, locale) {
      return url(key) ? media[key].alt[locale].trim() || undefined : undefined;
    },
    video(key) {
      const slot = getSlot(key);
      if (slot?.kind !== "video") throw new Error(`Unknown film slot: ${key}`);
      return url(key) ?? slot.original;
    },
  };
});
