import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getSiteMedia } from "@/lib/content/site-media";
import { createPublicClient } from "@/lib/supabase/server";
import { isProductEnabled } from "./availability";
import { products as staticProducts, type Product, type ProductSlug } from "./products";

type Commercial = { priceFromCents: number | null; active: boolean };

/**
 * Prices and availability from Supabase, cached for a few minutes. If the
 * database isn't configured or can't be reached, the values in products.ts
 * are used, so pages never break because of the database.
 */
async function getCommercialData(): Promise<Partial<Record<ProductSlug, Commercial>>> {
  "use cache";
  cacheLife("minutes");
  cacheTag("products");

  const db = createPublicClient();
  if (!db) return {};
  const { data, error } = await db.from("products").select("slug, price_from_cents, active");
  if (error) {
    console.error("[catalog] Could not load products from Supabase; using built-in data.", error.message);
    return {};
  }
  return Object.fromEntries(
    data.map((row) => [row.slug, { priceFromCents: row.price_from_cents, active: row.active }]),
  ) as Partial<Record<ProductSlug, Commercial>>;
}

/**
 * All products on offer, with prices from the database where available.
 * Models switched off in config/site.ts (features) or in the database are left
 * out, and photos showing a switched-off model are dropped from galleries.
 */
export async function getProducts(): Promise<Product[]> {
  const [commercial, media] = await Promise.all([getCommercialData(), getSiteMedia()]);
  const hasDbData = Object.keys(commercial).length > 0;
  return staticProducts
    .filter((p) => isProductEnabled(p.slug))
    .map((p) => {
      const row = commercial[p.slug];
      const images = p.images
        .filter((img) => !img.alsoShows || isProductEnabled(img.alsoShows))
        // Photos replaced in /beheer/foto-en-film, with their own description where one was given.
        .map((img) => ({
          ...img,
          src: media.image(img.slot, img.src),
          alt: { nl: media.alt(img.slot, "nl") ?? img.alt.nl, en: media.alt(img.slot, "en") ?? img.alt.en },
        }));
      return row ? { ...p, images, priceFromCents: row.priceFromCents } : { ...p, images };
    })
    // The public key only returns active products, so "missing" means "switched off".
    .filter((p) => !hasDbData || (p.slug in commercial && commercial[p.slug]?.active !== false));
}

/** One product with its current price, or null if unknown or switched off in the database. */
export async function getProductBySlug(slug: ProductSlug): Promise<Product | null> {
  return (await getProducts()).find((p) => p.slug === slug) ?? null;
}
