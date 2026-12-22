/**
 * Discount codes at checkout. The database decides whether a code can be
 * used (check_discount, and again when the order is saved); this module
 * applies the result to a quote. Pure functions, so they can be tested.
 */
import type { DiscountCheck, DiscountKind } from "@/lib/supabase/database.types";
import type { Quote } from "./quote";

export type AppliedDiscount = { id: string; code: string; kind: DiscountKind; value: number; amountCents: number };

export type DiscountError =
  | { code: "DISCOUNT_INVALID" }
  | { code: "DISCOUNT_USED_UP" }
  | { code: "DISCOUNT_ALREADY_USED" }
  | { code: "DISCOUNT_MIN_ORDER"; minCents: number }
  | { code: "DISCOUNT_TOO_HIGH" }
  | { code: "DISCOUNT_LIMITED" };

/** Stripe's smallest payment in euros. */
export const MIN_CHARGE_CENTS = 50;
export const MAX_CODE_LENGTH = 30;

/** As stored: capitals, no spaces. Null when it can't be a code at all. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const code = input.replace(/\s+/g, "").toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{1,28}[A-Z0-9]$/.test(code) ? code : null;
}

/** Same rule as the database function discount_amount. */
export function discountAmount(kind: DiscountKind, value: number, subtotalCents: number, shippingCents: number): number {
  if (kind === "percent") return Math.min(subtotalCents, Math.round((subtotalCents * value) / 100));
  if (kind === "amount") return Math.min(subtotalCents, value);
  return shippingCents;
}

export function problemToError(check: DiscountCheck): DiscountError | null {
  switch (check.problem) {
    case null:
      return null;
    case "used_up":
      return { code: "DISCOUNT_USED_UP" };
    case "already_used":
      return { code: "DISCOUNT_ALREADY_USED" };
    case "min_order":
      return { code: "DISCOUNT_MIN_ORDER", minCents: check.min_subtotal_cents ?? 0 };
    default:
      return { code: "DISCOUNT_INVALID" };
  }
}

/** The database's refusal when saving the order ("discount_used_up" etc.). */
export function errorFromDatabase(message: string): DiscountError | null {
  const m = /discount_(invalid|used_up|already_used|min_order)/.exec(message);
  if (!m) return null;
  // The minimum amount isn't in the message; it was checked just before, so this is rare.
  if (m[1] === "min_order") return { code: "DISCOUNT_INVALID" };
  return problemToError({ problem: m[1] as DiscountCheck["problem"] }) ?? { code: "DISCOUNT_INVALID" };
}

export function applyDiscount(quote: Quote, check: DiscountCheck): { ok: true; quote: Quote } | { ok: false; error: DiscountError } {
  const error = problemToError(check);
  if (error) return { ok: false, error };
  if (!check.id || !check.code || !check.kind || check.value === undefined) return { ok: false, error: { code: "DISCOUNT_INVALID" } };
  // Calculated here too, so a mismatch with the database can't slip through.
  const amountCents = discountAmount(check.kind, check.value, quote.subtotalCents, quote.shippingCents);
  if (amountCents !== check.amount_cents) return { ok: false, error: { code: "DISCOUNT_INVALID" } };
  const totalCents = quote.subtotalCents + quote.shippingCents - amountCents;
  if (totalCents < MIN_CHARGE_CENTS) return { ok: false, error: { code: "DISCOUNT_TOO_HIGH" } };
  return {
    ok: true,
    quote: {
      ...quote,
      discountCents: amountCents,
      totalCents,
      discount: { id: check.id, code: check.code, kind: check.kind, value: check.value, amountCents },
    },
  };
}
