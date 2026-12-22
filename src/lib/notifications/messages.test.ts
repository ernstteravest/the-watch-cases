import { describe, expect, it } from "vitest";
import {
  dailyFindings,
  dailyMessage,
  describeError,
  isMonday,
  notificationSettingsSchema,
  previousWeek,
  problemMessage,
  weeklyMessage,
  workingDaysBetween,
  type OpenOrder,
  type WeeklyFigures,
} from "./messages";

const base = "https://example.test";

describe("describeError", () => {
  it("removes e-mail addresses, phone numbers and keys", () => {
    const text = describeError(new Error("duplicate key for jan@voorbeeld.nl, phone +31 6 1234 5678, key sk_live_abcdef123456 token eyJhbGciOiJIUzI1NiJ9.abc"));
    expect(text).not.toMatch(/jan@|1234 5678|sk_live|eyJ/);
    expect(text).toContain("[e-mailadres]");
  });
  it("shortens long messages and handles odd values", () => {
    expect(describeError("x".repeat(400))).toHaveLength(300);
    expect(describeError({ message: "Postgres 500" })).toBe("Postgres 500");
    expect(describeError(undefined)).toBe("Onbekende fout");
  });
});

describe("problemMessage", () => {
  it("has the order link, advice and repeats, without customer data", () => {
    const m = problemMessage(
      { kind: "confirmation_failed", summary: "Bevestiging niet verstuurd.", order: { id: "o-1", number: "TWC-2026-0007" }, error: new Error("to jan@x.nl refused") },
      { base, at: new Date("2026-12-21T09:00:00Z"), previousRepeats: 3 },
    );
    expect(m.subject).toBe("[The Watch Cases] Orderbevestiging niet verstuurd: TWC-2026-0007");
    expect(m.text).toContain(`${base}/beheer/bestellingen/o-1`);
    expect(m.text).toContain("nog 3 keer");
    expect(m.text).toContain("Resend");
    expect(m.text + m.html).not.toContain("jan@x.nl");
    expect(m.html).toContain('<a href="https://example.test/beheer/bestellingen/o-1"');
  });
  it("escapes HTML", () => {
    const m = problemMessage({ kind: "checkout_failed", summary: "<script>x</script>" }, { base, at: new Date() });
    expect(m.html).not.toContain("<script>");
  });
});

describe("working days and the daily check", () => {
  it("counts weekdays after the paid day", () => {
    // Friday 4 Dec → Monday 7 Dec = 1 working day; → Friday 25 Dec = 15.
    expect(workingDaysBetween(new Date("2026-12-04T10:00:00Z"), new Date("2026-12-07T08:00:00Z"))).toBe(1);
    expect(workingDaysBetween(new Date("2026-12-04T10:00:00Z"), new Date("2026-12-25T08:00:00Z"))).toBe(15);
  });

  const order = (o: Partial<OpenOrder>): OpenOrder => ({
    id: "id", order_number: "TWC-1", status: "paid", paid_at: null, requires_logo_review: false, logo_approved_at: null, ...o,
  });
  const now = new Date("2026-12-28T06:30:00Z");

  it("finds late orders and waiting logos", () => {
    const f = dailyFindings(
      [
        order({ id: "a", order_number: "TWC-A", status: "in_production", paid_at: "2026-12-04T10:00:00Z" }), // 16 working days
        order({ id: "b", order_number: "TWC-B", paid_at: "2026-12-24T10:00:00Z", requires_logo_review: true }), // logo, 3 days
        order({ id: "c", order_number: "TWC-C", paid_at: "2026-12-27T10:00:00Z", requires_logo_review: true }), // logo, < 2 days
        order({ id: "d", order_number: "TWC-D", paid_at: "2026-12-01T10:00:00Z", status: "shipped" }), // shipped: fine
        order({ id: "e", order_number: "TWC-E", paid_at: "2026-12-20T10:00:00Z", requires_logo_review: true, logo_approved_at: "2026-12-21T10:00:00Z" }),
      ],
      now,
    );
    expect(f.late.map((o) => o.number)).toEqual(["TWC-A"]);
    expect(f.logos.map((o) => o.number)).toEqual(["TWC-B"]);
    const m = dailyMessage(f, base)!;
    expect(m.subject).toBe("[The Watch Cases] Dagelijkse controle: 1 bestelling te laat, 1 logo wacht op goedkeuring");
    expect(m.text).toContain(`${base}/beheer/bestellingen/a`);
  });

  it("sends nothing when everything is on time", () => {
    expect(dailyMessage(dailyFindings([order({ paid_at: "2026-12-24T10:00:00Z" })], now), base)).toBeNull();
  });
});

describe("weekly summary", () => {
  it("covers last Monday to this Monday in Amsterdam", () => {
    const { from, to } = previousWeek(new Date("2026-12-28T06:17:00Z")); // Monday
    expect(from.toISOString()).toBe("2026-12-20T23:00:00.000Z");
    expect(to.toISOString()).toBe("2026-12-27T23:00:00.000Z");
    expect(isMonday(new Date("2026-12-28T06:17:00Z"))).toBe(true);
    expect(isMonday(new Date("2026-12-27T22:30:00Z"))).toBe(false); // Sunday 23:30 in Amsterdam
    // Summer time.
    expect(previousWeek(new Date("2026-07-08T10:00:00Z")).from.toISOString()).toBe("2026-06-28T22:00:00.000Z");
  });

  it("shows the figures with colour names and problems", () => {
    const w: WeeklyFigures = {
      orders: 4, revenue_cents: 139600, previous_orders: 2, previous_revenue_cents: 69800, boxes: 5, refunded_cents: 0,
      discount_orders: 1, discount_cents: 3490, models: [{ label: "Duo", n: 5 }], exteriors: [{ label: "navy", n: 3 }],
      interiors: [{ label: "beige", n: 5 }], visitors: 200, open: { paid: 2, in_production: 1 }, problems: { checkout_failed: 2 },
    };
    const m = weeklyMessage(w, previousWeek(new Date("2026-12-28T06:17:00Z")), { base, color: (id) => (id === "navy" ? "Navy" : "Beige") });
    expect(m.subject).toBe("[The Watch Cases] Weekoverzicht 21 dec – 27 dec 2026");
    expect(m.text).toContain("Bestellingen: 4 (week ervoor: 2)");
    expect(m.text).toContain("Conversie (bestellingen per bezoeker): 2%");
    expect(m.text).toContain("Buitenkant: Navy (3)");
    expect(m.text).toContain("Afrekenen mislukt: 2×");
    const quiet = weeklyMessage({ ...w, problems: {}, visitors: 0 }, previousWeek(new Date("2026-12-28T06:17:00Z")), { base, color: String });
    expect(quiet.text).toContain("Geen problemen gemeld.");
  });
});

describe("settings", () => {
  it("validates the address and the kinds", () => {
    expect(notificationSettingsSchema.safeParse({ recipient: " Winkel@Example.com ", off: ["weekly_summary"] }).data).toEqual({
      recipient: "winkel@example.com",
      off: ["weekly_summary"],
    });
    expect(notificationSettingsSchema.safeParse({ recipient: "geen-adres", off: [] }).success).toBe(false);
    expect(notificationSettingsSchema.safeParse({ recipient: "a@b.nl", off: ["test"] }).success).toBe(false);
  });
});
