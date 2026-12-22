import { describe, expect, it } from "vitest";
import { amsterdamStart, customRange, presetRange, rangeFromParams } from "./export-period";

describe("export periods", () => {
  it("starts days at midnight in Amsterdam, winter and summer", () => {
    expect(amsterdamStart(2026, 1, 1).toISOString()).toBe("2025-12-31T23:00:00.000Z");
    expect(amsterdamStart(2026, 7, 1).toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(amsterdamStart(2026, 13, 1).toISOString()).toBe("2026-12-31T23:00:00.000Z");
    expect(amsterdamStart(2026, 0, 1).toISOString()).toBe("2025-11-30T23:00:00.000Z");
  });

  it("knows months, quarters and years", () => {
    const now = new Date("2026-05-15T12:00:00Z");
    expect(presetRange("vorigemaand", now).from.toISOString()).toBe("2026-03-31T22:00:00.000Z");
    expect(presetRange("kwartaal", now).from.toISOString()).toBe("2026-03-31T22:00:00.000Z");
    expect(presetRange("kwartaal", now).to.toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(presetRange("vorigkwartaal", now).from.toISOString()).toBe("2025-12-31T23:00:00.000Z");
    const jan = new Date("2026-01-10T12:00:00Z");
    expect(presetRange("vorigkwartaal", jan).from.toISOString()).toBe("2025-09-30T22:00:00.000Z");
    expect(presetRange("vorigjaar", jan).to.toISOString()).toBe("2025-12-31T23:00:00.000Z");
  });

  it("uses Amsterdam's date just after midnight", () => {
    // 1 January 00:30 in Amsterdam is still 31 December in UTC.
    expect(presetRange("jaar", new Date("2025-12-31T23:30:00Z")).from.toISOString()).toBe("2025-12-31T23:00:00.000Z");
  });

  it("accepts a chosen period with the last day included", () => {
    const r = customRange("2026-03-01", "2026-03-31")!;
    expect(r.from.toISOString()).toBe("2026-02-28T23:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-03-31T22:00:00.000Z");
    expect(customRange("2026-03-31", "2026-03-01")).toBeNull();
    expect(customRange("2020-01-01", "2026-01-01")).toBeNull();
    expect(customRange("gisteren", "2026-01-01")).toBeNull();
    expect(rangeFromParams(new URLSearchParams("periode=jaar"))).not.toBeNull();
    expect(rangeFromParams(new URLSearchParams("periode=x"))).toBeNull();
  });
});
