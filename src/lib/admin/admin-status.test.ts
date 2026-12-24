import { describe, expect, it } from "vitest";
import { adminStatus, hasVerifiedMfa, isConfirmed } from "./admin-status";

describe("adminStatus", () => {
  it("is only active with two-step verification", () => {
    expect(adminStatus({ active: true, confirmed: true, hasMfa: true })).toBe("active");
    // Clicked the invitation link but never chose a password / set up the app.
    expect(adminStatus({ active: true, confirmed: true, hasMfa: false })).toBe("unfinished");
    expect(adminStatus({ active: true, confirmed: false, hasMfa: false })).toBe("invited");
    expect(adminStatus({ active: false, confirmed: true, hasMfa: true })).toBe("deactivated");
  });
  it("reads the Supabase user", () => {
    expect(hasVerifiedMfa({ factors: [{ factor_type: "totp", status: "unverified" }] })).toBe(false);
    expect(hasVerifiedMfa({ factors: [{ factor_type: "totp", status: "verified" }] })).toBe(true);
    expect(isConfirmed({ email_confirmed_at: "2026-12-24T10:00:00Z" })).toBe(true);
    expect(isConfirmed({})).toBe(false);
  });
});
