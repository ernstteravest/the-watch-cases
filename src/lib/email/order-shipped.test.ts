import { describe, expect, it } from "vitest";
import { orderShippedEmail } from "./order-shipped";

describe("shipped e-mail", () => {
  const base = { to: "k@example.com", firstName: "Anna", orderNumber: "TWC-2026-0007", carrier: "PostNL", trackingCode: "3SABC123", trackingUrl: "https://example.com/t?c=3SABC123&x=1" };

  it("tells the customer how to follow the parcel, in their language", () => {
    const nl = orderShippedEmail({ ...base, locale: "nl" });
    expect(nl.subject).toBe("Uw bestelling TWC-2026-0007 is onderweg");
    expect(nl.text).toContain("Track & trace-code: 3SABC123");
    expect(nl.html).toContain('href="https://example.com/t?c=3SABC123&amp;x=1"');
    const en = orderShippedEmail({ ...base, locale: "en" });
    expect(en.subject).toBe("Your order TWC-2026-0007 is on its way");
  });

  it("works without a code or link and escapes names", () => {
    const e = orderShippedEmail({ ...base, locale: "nl", firstName: "<b>", trackingCode: null, trackingUrl: null });
    expect(e.html).not.toContain("<b>,");
    expect(e.html).toContain("&lt;b&gt;");
    expect(e.text).not.toContain("Volg uw pakket");
  });
});
