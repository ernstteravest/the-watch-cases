import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { checkoutSessionForm, couponForm, refundForm, refundStatus, stripeStatus, verifyStripeSignature } = await import("./stripe");

const secret = "whsec_test";
const sign = (payload: string, t: number, key = secret) =>
  `t=${t},v1=${createHmac("sha256", key).update(`${t}.${payload}`).digest("hex")}`;

describe("Stripe webhook signature", () => {
  const payload = JSON.stringify({ type: "checkout.session.completed" });
  const now = 1_790_000_000_000;
  const t = now / 1000;

  it("accepts a correct, recent signature", () => {
    expect(verifyStripeSignature(payload, sign(payload, t), secret, { now })).toBe(true);
  });
  it("rejects a wrong secret, a changed body, an old timestamp or a missing header", () => {
    expect(verifyStripeSignature(payload, sign(payload, t, "whsec_other"), secret, { now })).toBe(false);
    expect(verifyStripeSignature(payload + " ", sign(payload, t), secret, { now })).toBe(false);
    expect(verifyStripeSignature(payload, sign(payload, t - 600), secret, { now })).toBe(false);
    expect(verifyStripeSignature(payload, null, secret, { now })).toBe(false);
  });
});

describe("Stripe availability", () => {
  it("is off without keys and refuses live keys unless allowed", () => {
    expect(stripeStatus({})).toEqual({ available: false, reason: "not_configured" });
    expect(stripeStatus({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec" })).toEqual({ available: true });
    expect(stripeStatus({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_WEBHOOK_SECRET: "whsec" })).toEqual({
      available: false,
      reason: "live_key_blocked",
    });
    expect(
      stripeStatus({ STRIPE_SECRET_KEY: "sk_live_x", STRIPE_WEBHOOK_SECRET: "whsec", STRIPE_ALLOW_LIVE: "true" }),
    ).toEqual({ available: true });
  });
});

describe("Stripe Checkout session", () => {
  it("encodes amounts from the server quote, with shipping only when charged", () => {
    const form = checkoutSessionForm({
      orderId: "o1",
      orderNumber: "TWC-2026-0001",
      locale: "nl",
      email: "a@example.com",
      lines: [{ name: "Duo", quantity: 2, unitAmountCents: 34900 }],
      shipping: { label: "Verzending", amountCents: 0 },
      discount: null,
      successUrl: "https://x/ok",
      cancelUrl: "https://x/cancel",
    });
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("34900");
    expect(form.get("line_items[0][quantity]")).toBe("2");
    expect(form.get("line_items[0][price_data][currency]")).toBe("eur");
    expect(form.has("line_items[1][quantity]")).toBe(false);
    expect(form.get("metadata[order_number]")).toBe("TWC-2026-0001");
    expect(form.get("mode")).toBe("payment");
    expect(form.has("discounts[0][coupon]")).toBe(false);
  });

  it("adds a one-off coupon for exactly the order's discount", () => {
    const input = {
      orderId: "o2",
      orderNumber: "TWC-2026-0002",
      locale: "nl" as const,
      email: "a@example.com",
      lines: [{ name: "Duo", quantity: 1, unitAmountCents: 34900 }],
      shipping: { label: "Verzending", amountCents: 1295 },
      discount: { name: "Korting WELKOM10-EXTRA-LANGE-NAAM-VOOR-STRIPE", amountCents: 3490 },
      successUrl: "https://x/ok",
      cancelUrl: "https://x/cancel",
    };
    const coupon = couponForm(input);
    expect(coupon.get("amount_off")).toBe("3490");
    expect(coupon.get("currency")).toBe("eur");
    expect(coupon.get("duration")).toBe("once");
    expect(coupon.get("max_redemptions")).toBe("1");
    expect(coupon.get("name")!.length).toBeLessThanOrEqual(40);
    const form = checkoutSessionForm(input, "co_123");
    expect(form.get("discounts[0][coupon]")).toBe("co_123");
    expect(form.get("line_items[1][price_data][unit_amount]")).toBe("1295");
  });
});

describe("refunds", () => {
  it("sends the payment, amount in cents and order reference", () => {
    const form = refundForm({ paymentIntent: "pi_1", amountCents: 2500, orderId: "o1", orderNumber: "TWC-2026-0001", idempotencyKey: "k" });
    expect(form.get("payment_intent")).toBe("pi_1");
    expect(form.get("amount")).toBe("2500");
    expect(form.get("metadata[order_number]")).toBe("TWC-2026-0001");
  });
  it("maps Stripe's refund statuses", () => {
    expect(refundStatus("succeeded")).toBe("succeeded");
    expect(refundStatus("requires_action")).toBe("pending");
    expect(refundStatus("canceled")).toBe("cancelled");
    expect(refundStatus("failed")).toBe("failed");
  });
});
