/**
 * The catalog the 3D preview draws with. The preview runs inside the
 * Remotion player, which only receives the design (RenderProps), so the
 * configurator hands it the catalog with the current colours here.
 * Without one (Remotion Studio, tests) the built-in catalog is used.
 */
import { getCatalog } from "./index";
import type { Catalog } from "./schema";

let active: Catalog | null = null;

export function setActiveCatalog(catalog: Catalog): void {
  active = catalog;
}

export function activeCatalog(): Catalog {
  return active ?? getCatalog();
}
