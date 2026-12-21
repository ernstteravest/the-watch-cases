import type { StaticImageData } from "next/image";

/** Shown while an uploaded photo loads (uploads have no blurred preview): a sand-coloured tile. */
// An 8 × 6 SVG filled with #ece5dc.
export const SAND_PLACEHOLDER =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4IiBoZWlnaHQ9IjYiPjxyZWN0IHdpZHRoPSI4IiBoZWlnaHQ9IjYiIGZpbGw9IiNlY2U1ZGMiLz48L3N2Zz4=";

/** Public address of a file in the website bucket, or null for an unsafe path. */
export function publicMediaUrl(supabaseUrl: string, path: string): string | null {
  if (!/^[a-z0-9][a-z0-9/_.-]*$/.test(path) || path.includes("..")) return null;
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/site-media/${path}`;
}

/** An uploaded photo in the same shape as a built-in one, so components treat both alike. */
export function uploadedImage(url: string, width: number | null, height: number | null, fallback: StaticImageData): StaticImageData {
  // Without measurements keep the built-in shape; the photo is cropped to it (object-cover).
  const w = width && height ? width : fallback.width;
  const h = width && height ? height : fallback.height;
  return { src: url, width: w, height: h, blurDataURL: SAND_PLACEHOLDER, blurWidth: 8, blurHeight: 6 };
}

/** The Supabase storage host for next.config.ts `images.remotePatterns`, or null. */
export function storagePattern(supabaseUrl: string | undefined) {
  if (!supabaseUrl) return null;
  try {
    const u = new URL(supabaseUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return {
      protocol: u.protocol.slice(0, -1) as "http" | "https",
      hostname: u.hostname,
      port: u.port,
      pathname: "/storage/v1/object/public/site-media/**",
    };
  } catch {
    return null;
  }
}
