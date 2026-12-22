import { describe, expect, it } from "vitest";
import { dayInput, parseLimits, parseNewDiscount } from "./discount-form";

const form = (v: Record<string, string>) => (name: string) => v[name] ?? "";

describe("discount code form", () => {
  it("reads a percentage code with limits", () => {
    const r = parseNewDiscount(form({ code: " welkom10 ", kind: "percent", percent: "10", min_order: "100,00", starts: "2027-01-01", ends: "2027-01-31", max_uses: "50", once_per_customer: "on" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.code).toBe("WELKOM10");
    expect(r.value.value).toBe(10);
    expect(r.value.min_subtotal_cents).toBe(10000);
    expect(r.value.starts_at).toBe("2026-12-31T23:00:00.000Z");
    // Valid through 31 January: until midnight at the end of that day.
    expect(r.value.ends_at).toBe("2027-01-31T23:00:00.000Z");
    expect(dayInput(r.value.ends_at, true)).toBe("2027-01-31");
    expect(dayInput(r.value.starts_at)).toBe("2027-01-01");
    expect(r.value.max_uses).toBe(50);
    expect(r.value.once_per_customer).toBe(true);
  });

  it("reads amounts and free shipping", () => {
    const a = parseNewDiscount(form({ code: "MIN25", kind: "amount", amount: "€ 25" }));
    expect(a.ok && a.value.value).toBe(2500);
    const f = parseNewDiscount(form({ code: "GRATIS", kind: "free_shipping" }));
    expect(f.ok && f.value).toMatchObject({ kind: "free_shipping", value: 0, max_uses: null, starts_at: null, once_per_customer: false });
  });

  it("explains what is wrong", () => {
    const r = parseNewDiscount(form({ code: "x", kind: "percent", percent: "150", ends: "2027-01-01", starts: "2027-02-01", max_uses: "0" }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.fields).sort()).toEqual(["code", "ends", "max_uses", "percent"]);
    expect(parseNewDiscount(form({ code: "OK1", kind: "amount", amount: "0" })).ok).toBe(false);
    expect(parseLimits(form({ min_order: "veel" })).ok).toBe(false);
  });
});
