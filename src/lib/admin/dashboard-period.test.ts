import { describe, expect, it } from "vitest";
import { amsterdamMidnight, change, periodRange, toWeeks } from "./dashboard-period";

describe("dashboard periods", () => {
  it("starts at midnight Amsterdam time, also across summer time", () => {
    const winter = new Date("2026-12-21T15:00:00Z");
    expect(amsterdamMidnight(0, winter).toISOString()).toBe("2026-12-20T23:00:00.000Z");
    const summer = new Date("2026-07-10T15:00:00Z");
    expect(amsterdamMidnight(0, summer).toISOString()).toBe("2026-07-09T22:00:00.000Z");
    // 7 days on 2 Nov 2026 reaches back into summer time (ended 25 Oct).
    expect(amsterdamMidnight(10, new Date("2026-11-02T12:00:00Z")).toISOString()).toBe("2026-10-22T22:00:00.000Z");
  });
  it("covers today and the days before", () => {
    const { from, to } = periodRange("7", new Date("2026-12-21T15:00:00Z"));
    expect(from.toISOString()).toBe("2026-12-14T23:00:00.000Z");
    expect(to.toISOString()).toBe("2026-12-21T15:00:00.000Z");
  });
  it("compares with the previous period", () => {
    expect(change(150, 100)).toBe(50);
    expect(change(50, 100)).toBe(-50);
    expect(change(5, 0)).toBeNull();
  });
  it("adds days up to weeks", () => {
    const days = Array.from({ length: 10 }, (_, i) => ({ day: `d${i}`, n: 1 }));
    const weeks = toWeeks(days, (rows) => ({ n: rows.reduce((s, r) => s + r.n, 0) }));
    expect(weeks).toEqual([{ day: "d0", n: 7 }, { day: "d7", n: 3 }]);
  });
});
