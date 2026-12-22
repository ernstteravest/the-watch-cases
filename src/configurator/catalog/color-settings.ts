/**
 * The colours managed in /beheer/kleuren, applied to the built-in catalog
 * (config/options.ts). Pure, so the server and the browser get exactly the
 * same catalog from the same rows. Customers choose the outside and the
 * inside; the leather pieces follow those choices, so they may use any colour.
 */
import { options } from "../config/options";
import { catalogResult } from "./index";
import { loadCatalog } from "./loadCatalog";
import type { Catalog, CatalogInput, Result } from "./schema";

/** One row of public.configurator_colors, as the website needs it. */
export type ColorSetting = {
  id: string;
  name_nl: string;
  name_en: string;
  hex: string;
  stitch: string;
  suede_hex: string | null;
  nappa_hex: string | null;
  exterior: boolean;
  interior: boolean;
  active: boolean;
  default_exterior: boolean;
  default_interior: boolean;
  sort_order: number;
};

export const COLOR_COLUMNS =
  "id, name_nl, name_en, hex, stitch, suede_hex, nappa_hex, exterior, interior, active, default_exterior, default_interior, sort_order";

export function applyColorSettings(base: CatalogInput, rows: readonly ColorSetting[] | null | undefined): CatalogInput {
  if (!rows || rows.length === 0) return base;
  const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id));
  const offered = (side: "exterior" | "interior") => sorted.filter((r) => r.active && r[side]).map((r) => r.id);
  const exterior = offered("exterior");
  const interior = offered("interior");
  const pick = (side: "exterior" | "interior", list: string[]) =>
    sorted.find((r) => (side === "exterior" ? r.default_exterior : r.default_interior) && list.includes(r.id))?.id ?? list[0];
  const allIds = sorted.map((r) => r.id);
  return {
    ...base,
    // Every colour stays known (old orders and links), only the offered ones can be chosen.
    colors: sorted.map((r) => ({
      id: r.id,
      name: r.name_en,
      names: { nl: r.name_nl, en: r.name_en },
      hex: r.hex,
      stitch: r.stitch,
      tones: {
        ...(r.suede_hex ? { suede: r.suede_hex } : {}),
        ...(r.nappa_hex ? { nappa: r.nappa_hex } : {}),
      },
    })),
    exterior: { ...base.exterior, colors: exterior, default: pick("exterior", exterior) },
    interior: { ...base.interior, colors: interior, default: pick("interior", interior) },
    pieces: base.pieces.map((p) => ({ ...p, colors: allIds })),
  };
}

/**
 * The catalog with these colours. Falls back to the built-in catalog if the
 * rows can't make a valid catalog, so the configurator always works.
 */
export function catalogWithColors(rows: readonly ColorSetting[] | null | undefined): Result<Catalog> {
  if (!rows || rows.length === 0) return catalogResult;
  const result = loadCatalog(applyColorSettings(options as unknown as CatalogInput, rows));
  if (!result.ok) {
    console.error("[catalog] Colours from /beheer give an invalid catalog; using the built-in colours.", result.issues.slice(0, 3));
    return catalogResult;
  }
  return result;
}
