/** Reading the colour forms on /beheer/kleuren. Pure, so it can be tested. */

export type ColorFields = {
  name_nl: string;
  name_en: string;
  hex: string;
  stitch: string;
  suede_hex: string | null;
  nappa_hex: string | null;
  exterior: boolean;
  interior: boolean;
  active: boolean;
  sort_order: number;
};
export type Parsed<T> = { ok: true; value: T } | { ok: false; fields: Record<string, string> };

/** "#5A1A24", "5a1a24" or "#5a1a24" → "#5a1a24"; null when not a colour code. */
export function normalizeHex(input: string): string | null {
  const v = input.trim().toLowerCase().replace(/^#?/, "#");
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
}

/** An id for a new colour from its English name: "Burgundy red" → "burgundy-red". */
export function colorId(name: string, taken: readonly string[]): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 34) || "kleur";
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base}-${i}`)) return `${base}-${i}`;
}

export function parseColor(get: (name: string) => string, has: (name: string) => boolean): Parsed<ColorFields> {
  const fields: Record<string, string> = {};
  const name = (key: string) => {
    const v = get(key).trim();
    if (!v) fields[key] = "Vul een naam in.";
    else if (v.length > 40) fields[key] = "Maximaal 40 tekens.";
    return v;
  };
  const color = (key: string, optional = false) => {
    const raw = get(key).trim();
    if (!raw && optional) return null;
    const v = normalizeHex(raw);
    if (!v) fields[key] = "Vul een kleurcode in, bijvoorbeeld #5a1a24.";
    return v;
  };
  const name_nl = name("name_nl");
  const name_en = name("name_en");
  const hex = color("hex");
  const stitch = color("stitch");
  const suede_hex = color("suede_hex", true);
  const nappa_hex = color("nappa_hex", true);
  const order = Number(get("sort_order").trim() || "100");
  if (!Number.isInteger(order) || order < 0 || order > 10000) fields.sort_order = "Vul een heel getal in (0 tot 10000).";
  if (Object.keys(fields).length || !hex || !stitch) return { ok: false, fields };
  return {
    ok: true,
    value: {
      name_nl,
      name_en,
      hex,
      stitch,
      suede_hex,
      nappa_hex,
      exterior: has("exterior"),
      interior: has("interior"),
      active: has("active"),
      sort_order: order,
    },
  };
}

/** The database's refusals (configurator_colors_check / set_default_color) in plain Dutch. */
export function colorErrorMessage(message: string): string {
  if (message.includes("colors_no_exterior")) return "Er moet minstens één kleur voor de buitenkant beschikbaar blijven.";
  if (message.includes("colors_no_interior")) return "Er moet minstens één kleur voor de binnenkant beschikbaar blijven.";
  if (message.includes("colors_no_default_exterior"))
    return "Dit is de standaardkleur voor de buitenkant. Kies eerst een andere standaardkleur voor de buitenkant.";
  if (message.includes("colors_no_default_interior"))
    return "Dit is de standaardkleur voor de binnenkant. Kies eerst een andere standaardkleur voor de binnenkant.";
  if (message.includes("colors_default_not_offered")) return "Een standaardkleur moet aan staan en voor die kant worden aangeboden.";
  return "Opslaan is niet gelukt. Probeer het opnieuw.";
}
