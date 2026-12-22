import "server-only";
import { getLiveCatalog } from "@/lib/catalog/colors";
import { createLabels } from "@/configurator/labels";
import type { SessionDb } from "@/lib/supabase/session";
import { periodRange, type PeriodKey } from "./dashboard-period";

/** Figures for the dashboard, read with the administrator's own rights. */

export type Ranked = { label: string; n: number }[];

export type Sales = {
  orders: number;
  revenue_cents: number;
  refunded_cents: number;
  boxes: number;
  previous_orders: number;
  previous_revenue_cents: number;
  by_day: { day: string; orders: number; revenue_cents: number }[];
};

export type Traffic = {
  visitors: number;
  page_views: number;
  previous_visitors: number;
  funnel: { visitors: number; configurator: number; cart: number; checkout: number; paid: number };
  by_day: { day: string; visitors: number; page_views: number }[];
  top: Partial<Record<"pages" | "sources" | "campaigns" | "devices" | "countries", Ranked>>;
};

export type Designs = {
  boxes: number;
  engraved: number;
  with_logo: number;
  top: Partial<Record<"models" | "exteriors" | "interiors" | "combinations" | "logos", Ranked>>;
};

type Loaded<T> = { ok: true; data: T } | { ok: false } | null;

async function call<T>(db: SessionDb, fn: "dashboard_sales" | "dashboard_traffic" | "dashboard_designs", from: Date, to: Date): Promise<Loaded<T>> {
  const { data, error } = await db.rpc(fn, { p_from: from.toISOString(), p_to: to.toISOString() });
  if (error) {
    console.error("[dashboard]", fn, error.code);
    return { ok: false };
  }
  return { ok: true, data: data as T };
}

export async function loadDashboard(db: SessionDb, period: PeriodKey, rights: { sales: boolean; traffic: boolean }) {
  const { from, to } = periodRange(period);
  const [sales, traffic, designs] = await Promise.all([
    rights.sales ? call<Sales>(db, "dashboard_sales", from, to) : null,
    rights.traffic ? call<Traffic>(db, "dashboard_traffic", from, to) : null,
    rights.sales ? call<Designs>(db, "dashboard_designs", from, to) : null,
  ]);
  return { sales, traffic, designs, from, to };
}

// ─────────────────────────── Labels in Dutch ───────────────────────────
/** Dutch colour names, including colours added in /beheer/kleuren. */
export async function colorNames(): Promise<(id: string) => string> {
  return createLabels(await getLiveCatalog(), "nl").color;
}
const regions = new Intl.DisplayNames(["nl"], { type: "region" });

const deviceNames: Record<string, string> = { mobile: "Mobiel", tablet: "Tablet", desktop: "Computer", unknown: "Onbekend" };
const logoNames: Record<string, string> = { "full-color": "Volledige kleur", "one-color": "Eén kleur" };

export const label = {
  page: (path: string) => (path === "/" ? "Home (NL)" : path === "/en" ? "Home (EN)" : path),
  source: (s: string) => (s === "direct" ? "Direct of onbekend" : s),
  device: (d: string) => deviceNames[d] ?? d,
  country: (c: string) => {
    if (c === "unknown") return "Onbekend";
    try {
      return regions.of(c) ?? c;
    } catch {
      return c;
    }
  },
  /** Colour names come from the live catalog (see colorNames). */
  combination: (pair: string, color: (id: string) => string) => {
    const [outside, inside] = pair.split("|");
    return `${color(outside ?? "")} buiten · ${color(inside ?? "").toLowerCase()} binnen`;
  },
  logo: (mode: string) => logoNames[mode] ?? mode,
};
