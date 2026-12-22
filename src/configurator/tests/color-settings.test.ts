import { describe, expect, it } from "vitest";
import { catalogResult, validateConfiguration, defaultConfiguration } from "@/configurator/catalog";
import { catalogWithColors, type ColorSetting } from "@/configurator/catalog/color-settings";
import { decodeDesign } from "@/configurator/design-link";
import { createLabels } from "@/configurator/labels";

/** The rows the migration starts with: the same colours as config/options.ts. */
const seed: ColorSetting[] = [
  ["money-green", "Money green", "Money green", "#0f4a32", "#d6c9a6", "#145a3d", "#11513a", true, true, false, false, 10],
  ["cognac", "Cognac", "Cognac", "#7b4322", "#ead9b8", "#a5663a", null, true, true, false, false, 20],
  ["black", "Zwart", "Black", "#19191a", "#3b3b3d", "#202022", null, true, true, false, false, 30],
  ["dark-brown", "Donkerbruin", "Dark brown", "#3a2416", "#cdb38c", "#4a3020", null, true, false, false, false, 40],
  ["navy", "Navy", "Navy", "#20273a", "#e3d3b2", "#2a3350", null, true, true, true, false, 50],
  ["signal-orange", "Signaaloranje", "Signal orange", "#e0621c", "#a8450f", null, null, false, true, false, false, 60],
  ["light-blue", "Lichtblauw", "Light blue", "#9cb7d2", "#7894b2", null, null, false, true, false, false, 70],
  ["beige", "Beige", "Beige", "#dcc6a4", "#bea681", null, null, false, true, false, true, 80],
  ["red", "Rood", "Red", "#7a1420", "#4e0c14", "#741320", null, false, true, false, false, 90],
].map(([id, name_nl, name_en, hex, stitch, suede_hex, nappa_hex, exterior, interior, default_exterior, default_interior, sort_order]) => ({
  id, name_nl, name_en, hex, stitch, suede_hex, nappa_hex, exterior, interior, active: true, default_exterior, default_interior, sort_order,
})) as ColorSetting[];

const builtIn = catalogResult.ok ? catalogResult.value : null!;

describe("colours from /beheer/kleuren", () => {
  it("the starting rows give the same configurator as today", () => {
    const r = catalogWithColors(seed);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.exterior.colors).toEqual(builtIn.exterior.colors);
    expect(r.value.exterior.default).toBe(builtIn.exterior.default);
    expect([...r.value.interior.colors].sort()).toEqual([...builtIn.interior.colors].sort());
    expect(r.value.interior.default).toBe(builtIn.interior.default);
    for (const c of builtIn.colors) {
      const live = r.value.colors.find((x) => x.id === c.id)!;
      expect(live.hex).toBe(c.hex);
      expect(live.tones ?? {}).toEqual(c.tones ?? {});
    }
    expect(createLabels(r.value, "nl").color("black")).toBe("Zwart");
    expect(createLabels(r.value, "en").color("black")).toBe("Black");
  });

  it("adds a new colour and leaves out switched-off ones", () => {
    const rows: ColorSetting[] = [
      ...seed.map((r) => (r.id === "red" ? { ...r, active: false } : r)),
      { ...seed[0], id: "bordeaux", name_nl: "Bordeaux", name_en: "Burgundy", hex: "#5a1a24", nappa_hex: null, exterior: true, interior: false, sort_order: 5 },
    ];
    const r = catalogWithColors(rows);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.exterior.colors[0]).toBe("bordeaux");
    expect(r.value.interior.colors).not.toContain("red");
    // Still known, so old orders keep their colour name.
    expect(createLabels(r.value, "nl").color("red")).toBe("Rood");
    expect(createLabels(r.value, "en").color("bordeaux")).toBe("Burgundy");

    const base = defaultConfiguration(r.value, "duo");
    expect(validateConfiguration(r.value, { ...base, exterior: "bordeaux" }).ok).toBe(true);
    expect(validateConfiguration(r.value, { ...base, interior: "red" }).ok).toBe(false);
    // A shared design link with a colour that is switched off opens with the default.
    const decoded = decodeDesign(r.value, new URLSearchParams("model=duo&interior=red"), () => true);
    expect(decoded.configuration.interior).toBe(r.value.interior.default);
  });

  it("falls back to the built-in colours when the rows can't work", () => {
    expect(catalogWithColors([])).toBe(catalogResult);
    expect(catalogWithColors(null)).toBe(catalogResult);
    const noInterior = seed.map((r) => ({ ...r, interior: false }));
    expect(catalogWithColors(noInterior)).toBe(catalogResult);
  });
});
