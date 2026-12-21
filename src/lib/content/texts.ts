/**
 * Website texts that can be edited in /beheer/teksten.
 *
 * Every text in the built-in dictionaries (src/i18n/dictionaries) can be
 * changed. A text is identified by its path in the dictionary, e.g.
 * "home.hero.titleLine1" or "announcement.0". Published changes are laid over
 * the built-in texts; anything that doesn't fit (an unknown path, a missing
 * placeholder) is ignored, so the built-in text is shown instead.
 */

export type TextLocale = "nl" | "en";
export type TextOverride = { key: string; value: string };

/** Longest text allowed: page texts may hold a full privacy statement, the rest are short. */
export const MAX_PAGE_TEXT = 18_000;
export const MAX_SHORT_TEXT = 1_000;

const PATH = /^[a-zA-Z0-9]+(\.[a-zA-Z0-9]+)*$/;

/** All texts of a dictionary as path → text, in dictionary order. */
export function flattenTexts(dict: unknown, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (value: unknown, path: string) => {
    if (typeof value === "string") out.set(path, value);
    else if (Array.isArray(value)) value.forEach((v, i) => walk(v, path ? `${path}.${i}` : String(i)));
    else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(dict, prefix);
  return out;
}

/** The section a text belongs to (its first path segment). */
export const sectionOf = (path: string) => path.split(".")[0];

/** The text pages (src/components/content/simple-page.tsx) that show their intro as paragraphs. */
const textPages = new Set([
  "about", "amsterdam", "business", "contact", "cookies", "delivery", "faq",
  "gifts", "howItsMade", "jewellers", "privacy", "returns", "terms",
]);

/** The main text of a text page may span several paragraphs; other texts are one line. */
export function isLongText(path: string): boolean {
  const m = /^pages\.([a-zA-Z]+)\.intro$/.exec(path);
  return !!m && textPages.has(m[1]);
}

/** The {placeholders} in a text, sorted and without duplicates. */
export function placeholders(text: string): string[] {
  return [...new Set(text.match(/\{[a-zA-Z]+\}/g) ?? [])].sort();
}

const samePlaceholders = (a: string, b: string) => placeholders(a).join() === placeholders(b).join();

/** Normalises typed text: unified line breaks, no control characters, trimmed; one line unless long. */
export function cleanText(path: string, raw: string): string {
  let text = raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
  if (isLongText(path)) {
    text = text
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n");
  } else {
    text = text.replace(/\s*\n\s*/g, " ");
  }
  return text.trim();
}

export type CheckResult = { ok: true; value: string } | { ok: false; error: string };

/** Checks a new text against the built-in one before it is saved. */
export function checkText(path: string, original: string, raw: string): CheckResult {
  const value = cleanText(path, raw);
  const max = isLongText(path) ? MAX_PAGE_TEXT : MAX_SHORT_TEXT;
  if (!value) return { ok: false, error: "De tekst mag niet leeg zijn. Gebruik “Origineel herstellen” om de standaardtekst terug te zetten." };
  if (value.length > max) return { ok: false, error: `De tekst is te lang (maximaal ${max.toLocaleString("nl-NL")} tekens).` };
  const need = placeholders(original);
  const have = placeholders(value);
  const missing = need.filter((p) => !have.includes(p));
  const extra = have.filter((p) => !need.includes(p));
  if (missing.length) {
    return { ok: false, error: `Laat ${missing.join(", ")} in de tekst staan: daar vult de website automatisch een waarde in.` };
  }
  if (extra.length) {
    return { ok: false, error: `${extra.join(", ")} wordt hier niet ingevuld. Gebruik alleen: ${need.join(", ") || "geen accolades"}.` };
  }
  return { ok: true, value };
}

/**
 * A copy of the dictionary with the published texts laid over it. Texts whose
 * path is unknown, or whose placeholders no longer match the built-in text,
 * are skipped. Returns the dictionary itself when nothing applies.
 */
export function applyTexts<T>(dict: T, overrides: readonly TextOverride[]): T {
  const builtIn = flattenTexts(dict);
  const usable = overrides.filter(
    (o) => PATH.test(o.key) && typeof o.value === "string" && o.value.trim() !== "" &&
      builtIn.has(o.key) && samePlaceholders(builtIn.get(o.key)!, o.value),
  );
  if (usable.length === 0) return dict;
  const copy = structuredClone(dict) as Record<string, unknown>;
  for (const { key, value } of usable) {
    const parts = key.split(".");
    let node: Record<string, unknown> = copy;
    for (const part of parts.slice(0, -1)) node = node[part] as Record<string, unknown>;
    node[parts[parts.length - 1]] = value;
  }
  return copy as T;
}

/** Splits a long text into paragraphs at blank lines. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** A short summary for search engines: the first paragraph, cut at about 160 characters. */
export function summary(text: string, max = 160): string {
  const first = (paragraphs(text)[0] ?? "").replace(/\s+/g, " ");
  if (first.length <= max) return first;
  const cut = first.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6)).trimEnd()}…`;
}
