import { describe, expect, it } from "vitest";
import {
  formatEuro,
  moneySummary,
  orderErrorMessage,
  parseEuros,
  parseEurosOrZero,
  productionBlocker,
  safeHttpUrl,
  staffCanStep,
  statusAfterFullRefund,
} from "./admin-rules";

describe("order rules for /beheer", () => {
  it("only allows the normal steps and their undo", () => {
    expect(staffCanStep("paid", "in_production")).toBe(true);
    expect(staffCanStep("in_production", "paid")).toBe(true);
    expect(staffCanStep("pending_payment", "cancelled")).toBe(true);
    expect(staffCanStep("pending_payment", "paid")).toBe(false);
    expect(staffCanStep("paid", "cancelled")).toBe(false);
    expect(staffCanStep("paid", "shipped")).toBe(false);
    expect(staffCanStep("cancelled", "paid")).toBe(false);
    expect(staffCanStep("delivered", "refunded")).toBe(false);
  });

  it("waits for the logo check before production", () => {
    expect(productionBlocker({ status: "paid", requiresLogoReview: true, logoApproved: false })).toMatch(/logo/);
    expect(productionBlocker({ status: "paid", requiresLogoReview: true, logoApproved: true })).toBeNull();
    expect(productionBlocker({ status: "paid", requiresLogoReview: false, logoApproved: false })).toBeNull();
  });

  it("counts refunds that went through or are on their way", () => {
    const s = moneySummary(
      [
        { kind: "payment", status: "succeeded", amount_cents: 30000 },
        { kind: "refund", status: "succeeded", amount_cents: 5000 },
        { kind: "refund", status: "pending", amount_cents: 1000 },
        { kind: "refund", status: "failed", amount_cents: 9999 },
      ],
      30000,
    );
    expect(s).toEqual({ paidCents: 30000, refundedCents: 6000, refundableCents: 24000 });
  });

  it("cancels before shipping and marks a return after", () => {
    expect(statusAfterFullRefund("paid")).toBe("cancelled");
    expect(statusAfterFullRefund("in_production")).toBe("cancelled");
    expect(statusAfterFullRefund("delivered")).toBe("refunded");
    expect(statusAfterFullRefund("pending_payment")).toBeNull();
  });

  it("reads amounts the way people type them", () => {
    expect(parseEuros("25")).toBe(2500);
    expect(parseEuros("25,5")).toBe(2550);
    expect(parseEuros("€ 12,50")).toBe(1250);
    expect(parseEuros("12.50")).toBe(1250);
    expect(parseEuros("1.234,56")).toBe(123456);
    expect(parseEuros("0")).toBeNull();
    expect(parseEuros("-5")).toBeNull();
    expect(parseEuros("1,234")).toBeNull();
    expect(parseEuros("abc")).toBeNull();
    expect(parseEurosOrZero("0")).toBe(0);
    expect(parseEurosOrZero("0,00")).toBe(0);
    expect(parseEurosOrZero("12,95")).toBe(1295);
    expect(parseEurosOrZero("-1")).toBeNull();
    expect(formatEuro(123456)).toBe("€\u00a01.234,56");
  });

  it("explains database refusals in Dutch", () => {
    expect(orderErrorMessage("logo_not_approved")).toMatch(/logo/);
    expect(orderErrorMessage("order_step_not_allowed: paid -> shipped")).toMatch(/niet mogelijk/);
    expect(orderErrorMessage(undefined)).toMatch(/niet gelukt/);
  });

  it("only links to web addresses", () => {
    expect(safeHttpUrl("https://thewatchcases.nl/nl/configurator?d=1")).toBe("https://thewatchcases.nl/nl/configurator?d=1");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
  });
});
