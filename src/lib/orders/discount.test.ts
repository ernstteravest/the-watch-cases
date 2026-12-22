import { describe, expect, it } from "vitest";
import { applyDiscount, discountAmount, errorFromDatabase, normalizeCode } from "./discount";
import type { Quote } from "./quote";

const quote: Quote = { lines: [], subtotalCents: 34900, shippingCents: 1295, discountCents: 0, totalCents: 36195, discount: null };
const check = { id: "d1", code: "WELKOM10", kind: "percent" as const, value: 10, amount_cents: 3490, problem: null };

describe("discount codes", () => {
  it("normalises what the customer types", () => {
    expect(normalizeCode(" welkom 10 ")).toBe("WELKOM10");
    expect(normalizeCode("zomer-2027")).toBe("ZOMER-2027");
    expect(normalizeCode("a")).toBeNull();
    expect(normalizeCode("-AB")).toBeNull();
    expect(normalizeCode("ÉÉN")).toBeNull();
    expect(normalizeCode("X".repeat(31))).toBeNull();
    expect(normalizeCode(42)).toBeNull();
  });

  it("calculates like the database", () => {
    expect(discountAmount("percent", 10, 34900, 1295)).toBe(3490);
    expect(discountAmount("percent", 15, 999, 0)).toBe(150); // 149,85 rounds to 150
    expect(discountAmount("percent", 100, 34900, 1295)).toBe(34900); // never the shipping
    expect(discountAmount("amount", 2500, 34900, 1295)).toBe(2500);
    expect(discountAmount("amount", 50000, 34900, 1295)).toBe(34900);
    expect(discountAmount("free_shipping", 0, 34900, 1295)).toBe(1295);
  });

  it("applies a valid code to the quote", () => {
    const r = applyDiscount(quote, check);
    expect(r.ok && r.quote.totalCents).toBe(32705);
    expect(r.ok && r.quote.discountCents).toBe(3490);
    expect(r.ok && r.quote.discount?.code).toBe("WELKOM10");
  });

  it("explains why a code can't be used", () => {
    expect(applyDiscount(quote, { problem: "invalid" })).toEqual({ ok: false, error: { code: "DISCOUNT_INVALID" } });
    expect(applyDiscount(quote, { problem: "min_order", min_subtotal_cents: 40000 })).toEqual({ ok: false, error: { code: "DISCOUNT_MIN_ORDER", minCents: 40000 } });
    // An amount that doesn't match our own calculation is refused.
    expect(applyDiscount(quote, { ...check, amount_cents: 9999 }).ok).toBe(false);
    // Free order (100% off, free shipping): Stripe can't charge less than € 0,50.
    const free = { ...quote, shippingCents: 0, totalCents: 34900 };
    expect(applyDiscount(free, { ...check, value: 100, amount_cents: 34900 })).toEqual({ ok: false, error: { code: "DISCOUNT_TOO_HIGH" } });
  });

  it("reads the database's refusal", () => {
    expect(errorFromDatabase("Could not save order: discount_used_up")).toEqual({ code: "DISCOUNT_USED_UP" });
    expect(errorFromDatabase("Could not save order: discount_already_used")).toEqual({ code: "DISCOUNT_ALREADY_USED" });
    expect(errorFromDatabase("Could not save order: something else")).toBeNull();
  });
});
