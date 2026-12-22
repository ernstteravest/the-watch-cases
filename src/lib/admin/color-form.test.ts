import { describe, expect, it } from "vitest";
import { colorErrorMessage, colorId, normalizeHex, parseColor } from "./color-form";

const form = (v: Record<string, string>) => [(n: string) => v[n] ?? "", (n: string) => n in v] as const;

describe("colour form", () => {
  it("accepts colour codes in the usual ways", () => {
    expect(normalizeHex("#5A1A24")).toBe("#5a1a24");
    expect(normalizeHex(" 5a1a24 ")).toBe("#5a1a24");
    expect(normalizeHex("#5a1")).toBeNull();
    expect(normalizeHex("rood")).toBeNull();
  });

  it("makes a readable id from the English name", () => {
    expect(colorId("Burgundy red", [])).toBe("burgundy-red");
    expect(colorId("Crème", ["creme"])).toBe("creme-2");
    expect(colorId("!!!", [])).toBe("kleur");
  });

  it("reads a colour with its options", () => {
    const r = parseColor(...form({ name_nl: " Bordeaux ", name_en: "Burgundy", hex: "5A1A24", stitch: "#e0c9a8", suede_hex: "", nappa_hex: "#6a2230", exterior: "on", active: "on", sort_order: "95" }));
    expect(r).toEqual({
      ok: true,
      value: { name_nl: "Bordeaux", name_en: "Burgundy", hex: "#5a1a24", stitch: "#e0c9a8", suede_hex: null, nappa_hex: "#6a2230", exterior: true, interior: false, active: true, sort_order: 95 },
    });
  });

  it("explains what is wrong", () => {
    const r = parseColor(...form({ name_nl: "", name_en: "x".repeat(41), hex: "rood", stitch: "", suede_hex: "#12", sort_order: "-1" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fields).sort()).toEqual(["hex", "name_en", "name_nl", "sort_order", "stitch", "suede_hex"]);
  });

  it("translates the database's refusals", () => {
    expect(colorErrorMessage("colors_no_default_interior")).toContain("standaardkleur voor de binnenkant");
    expect(colorErrorMessage("colors_no_exterior")).toContain("minstens één kleur voor de buitenkant");
  });
});
