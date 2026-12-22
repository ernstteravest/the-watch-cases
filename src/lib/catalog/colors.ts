import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { CatalogValidationError, type Catalog } from "@/configurator/catalog";
import { catalogWithColors, COLOR_COLUMNS, type ColorSetting } from "@/configurator/catalog/color-settings";
import { createPublicClient } from "@/lib/supabase/server";

/**
 * The colours from /beheer/kleuren, cached and refreshed straight away when
 * they change (tag "colors"). Null when the database can't be reached: the
 * website then uses its built-in colours.
 */
export async function getColorSettings(): Promise<ColorSetting[] | null> {
  "use cache";
  cacheTag("colors");
  const db = createPublicClient();
  if (!db) {
    cacheLife("hours");
    return null;
  }
  const { data, error } = await db.from("configurator_colors").select(COLOR_COLUMNS).order("sort_order");
  if (error) {
    // Table missing (migration not run yet) or database unreachable: try again soon.
    console.error("[colors] Could not load colours from Supabase; using built-in colours.", error.message);
    cacheLife("minutes");
    return null;
  }
  cacheLife("hours");
  return data as ColorSetting[];
}

/** The configurator catalog with the current colours (server side: prices, orders, e-mails). */
export async function getLiveCatalog(): Promise<Catalog> {
  const result = catalogWithColors(await getColorSettings());
  if (!result.ok) throw new CatalogValidationError(result.issues);
  return result.value;
}
