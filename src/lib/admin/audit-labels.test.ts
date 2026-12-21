import { describe, expect, it } from "vitest";
import { auditLabel, describeDetails, formatDateTime } from "./audit-labels";

describe("audit labels", () => {
  it("translates known actions and keeps unknown codes", () => {
    expect(auditLabel("admin.role_changed")).toBe("Rol gewijzigd");
    expect(auditLabel("order.refunded")).toBe("Terugbetaling");
    expect(auditLabel("order.unknown_thing")).toBe("order.unknown_thing");
  });
  it("summarises details in words", () => {
    const roles = { owner: "Eigenaar", manager: "Manager" };
    expect(describeDetails({ from: "manager", to: "owner" }, roles)).toBe("Manager → Eigenaar");
    expect(describeDetails({ email: "a***@x.nl", reason: "not_admin" }, roles)).toBe("a***@x.nl · geen beheerder");
    expect(describeDetails({ email: "b@x.nl", role: "manager" }, roles)).toBe("b@x.nl · Manager");
    expect(describeDetails(null, roles)).toBe("");
    expect(describeDetails({ from: "paid", to: "in_production" }, roles)).toBe("Betaald → In productie");
    expect(describeDetails({ product: "Duo", from: "niet vastgesteld", to: "€ 349,00" }, roles)).toBe("Duo · niet vastgesteld → € 349,00");
    expect(describeDetails({ amount_cents: 2500, reason: "Kras" }, roles)).toBe("€\u00a025,00 · “Kras”");
    expect(describeDetails({ slot: "Brede foto Duo" }, roles)).toBe("Brede foto Duo");
    expect(describeDetails({ text: "home.hero.titleLine1", locale: "Engels" }, roles)).toBe("home.hero.titleLine1 (Engels)");
    expect(describeDetails({ carrier: "postnl", tracking_code: "3SABC", email: "sent" }, roles)).toBe("PostNL · 3SABC · klant gemaild");
  });
  it("shows times in Amsterdam time", () => {
    expect(formatDateTime("2026-12-21T12:00:00Z")).toContain("13:00");
    expect(formatDateTime(null)).toBe("—");
  });
});
