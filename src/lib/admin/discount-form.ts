/**
 * Reading the discount code forms in /beheer. Pure, so it can be tested.
 * Dates are whole days in Amsterdam time: "geldig tot en met 31 januari"
 * means up to midnight at the end of that day.
 */
import { amsterdamStart } from "@/lib/admin/export-period";
import { normalizeCode } from "@/lib/orders/discount";
import { parseEuros, parseEurosOrZero } from "@/lib/orders/admin-rules";
import type { DiscountKind } from "@/lib/supabase/database.types";

export type DiscountLimits = {
  min_subtotal_cents: number;
  starts_at: string | null;
  ends_at: string | null;
  max_uses: number | null;
  once_per_customer: boolean;
  note: string | null;
};
export type NewDiscount = DiscountLimits & { code: string; kind: DiscountKind; value: number };
export type Parsed<T> = { ok: true; value: T } | { ok: false; fields: Record<string, string> };

const day = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_CENTS = 1_000_000;

function startOf(v: string, plusDays = 0): string | null {
  const m = day.exec(v);
  if (!m) return null;
  const d = amsterdamStart(+m[1], +m[2], +m[3] + plusDays);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** For the edit form: the stored moment back to the day shown (end = the last valid day). */
export function dayInput(iso: string | null, end = false): string {
  if (!iso) return "";
  const t = new Date(iso).getTime() - (end ? 1 : 0);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date(t));
}

export function parseLimits(get: (name: string) => string): Parsed<DiscountLimits> {
  const fields: Record<string, string> = {};
  const minText = get("min_order").trim();
  const min = minText ? parseEurosOrZero(minText) : 0;
  if (min === null || min > MAX_CENTS) fields.min_order = "Vul een bedrag in, bijvoorbeeld 100,00, of laat leeg.";

  const startText = get("starts").trim();
  const endText = get("ends").trim();
  const starts = startText ? startOf(startText) : null;
  const ends = endText ? startOf(endText, 1) : null;
  if (startText && !starts) fields.starts = "Kies een geldige datum.";
  if (endText && !ends) fields.ends = "Kies een geldige datum.";
  if (starts && ends && ends <= starts) fields.ends = "De einddatum ligt vóór de begindatum.";

  const usesText = get("max_uses").trim();
  const uses = usesText ? Number(usesText) : null;
  if (uses !== null && (!Number.isInteger(uses) || uses < 1 || uses > 100000)) fields.max_uses = "Vul een heel getal in (1 of meer), of laat leeg.";

  const note = get("note").trim();
  if (note.length > 300) fields.note = "Maximaal 300 tekens.";

  if (Object.keys(fields).length) return { ok: false, fields };
  return {
    ok: true,
    value: {
      min_subtotal_cents: min ?? 0,
      starts_at: starts,
      ends_at: ends,
      max_uses: uses,
      once_per_customer: get("once_per_customer") === "on",
      note: note || null,
    },
  };
}

export function parseNewDiscount(get: (name: string) => string): Parsed<NewDiscount> {
  const fields: Record<string, string> = {};
  const code = normalizeCode(get("code"));
  if (!code) fields.code = "3 tot 30 tekens: letters, cijfers en streepjes (niet aan het begin of eind).";
  const kind = get("kind") as DiscountKind;
  let value = 0;
  if (kind === "percent") {
    const p = Number(get("percent").replace(",", ".").replace("%", "").trim());
    if (!Number.isInteger(p) || p < 1 || p > 100) fields.percent = "Vul een heel percentage in van 1 tot en met 100.";
    else value = p;
  } else if (kind === "amount") {
    const cents = parseEuros(get("amount"));
    if (cents === null || cents > MAX_CENTS) fields.amount = "Vul een bedrag in, bijvoorbeeld 25,00.";
    else value = cents;
  } else if (kind !== "free_shipping") {
    fields.kind = "Kies het soort korting.";
  }
  const limits = parseLimits(get);
  if (!limits.ok) Object.assign(fields, limits.fields);
  if (Object.keys(fields).length || !limits.ok || !code) return { ok: false, fields };
  return { ok: true, value: { code, kind, value, ...limits.value } };
}

/** "10%", "€ 25,00" or "Gratis verzending". */
export function describeDiscount(kind: DiscountKind, value: number, euro: (cents: number) => string): string {
  if (kind === "percent") return `${value}% korting`;
  if (kind === "amount") return `${euro(value)} korting`;
  return "Gratis verzending";
}
