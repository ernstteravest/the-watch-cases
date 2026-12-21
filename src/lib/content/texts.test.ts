import { describe, expect, it } from "vitest";
import en from "@/i18n/dictionaries/en";
import nl from "@/i18n/dictionaries/nl";
import { applyTexts, checkText, cleanText, flattenTexts, isLongText, paragraphs, placeholders, sectionOf, summary } from "./texts";

describe("flattenTexts", () => {
  it("lists nested texts and list items by path", () => {
    const flat = flattenTexts({ a: { b: "x", c: ["y", "z"] }, d: "w" });
    expect([...flat]).toEqual([["a.b", "x"], ["a.c.0", "y"], ["a.c.1", "z"], ["d", "w"]]);
  });

  it("finds the same texts in Dutch and English", () => {
    expect([...flattenTexts(en).keys()]).toEqual([...flattenTexts(nl).keys()]);
  });

  it("keeps every built-in placeholder the same in both languages", () => {
    const enTexts = flattenTexts(en);
    for (const [path, text] of flattenTexts(nl)) expect(placeholders(enTexts.get(path)!), path).toEqual(placeholders(text));
  });

  it("uses only paths the database accepts, in a known section", () => {
    const sections = ["meta", "a11y", "announcement", "nav", "footer", "home", "collection", "product", "pages", "configurator", "cart", "checkout"];
    for (const path of flattenTexts(nl).keys()) {
      expect(path).toMatch(/^[a-zA-Z0-9_.:-]+$/);
      expect(sections).toContain(sectionOf(path));
    }
  });
});

describe("cleanText", () => {
  it("makes short texts one line", () => {
    expect(cleanText("home.hero.titleLine1", "  Eén\r\n  regel \n")).toBe("Eén regel");
  });

  it("keeps paragraphs in page texts, at most one blank line", () => {
    expect(cleanText("pages.privacy.intro", "Eerste.  \r\n\r\n\r\n\r\nTweede.\n")).toBe("Eerste.\n\nTweede.");
  });

  it("drops control characters", () => {
    expect(cleanText("nav.faq", "Vra\u0000gen\u0007")).toBe("Vragen");
  });
});

describe("isLongText", () => {
  it("only allows paragraphs on text pages", () => {
    expect(isLongText("pages.privacy.intro")).toBe(true);
    expect(isLongText("pages.about.intro")).toBe(true);
    expect(isLongText("pages.cart.intro")).toBe(false);
    expect(isLongText("pages.privacy.title")).toBe(false);
    expect(isLongText("home.hero.intro")).toBe(false);
  });
});

describe("checkText", () => {
  it("accepts a new text with the same placeholders", () => {
    expect(checkText("collection.from", "Vanaf {price}", " Al vanaf {price} ")).toEqual({ ok: true, value: "Al vanaf {price}" });
  });

  it("refuses a missing placeholder", () => {
    const r = checkText("collection.from", "Vanaf {price}", "Vanaf honderd euro");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("{price}");
  });

  it("refuses an unknown placeholder", () => {
    const r = checkText("nav.faq", "Veelgestelde vragen", "Vragen {count}");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("{count}");
  });

  it("refuses empty and too long texts", () => {
    expect(checkText("nav.faq", "FAQ", "   ").ok).toBe(false);
    expect(checkText("nav.faq", "FAQ", "x".repeat(1001)).ok).toBe(false);
    expect(checkText("pages.privacy.intro", "", "x".repeat(18_000)).ok).toBe(true);
    expect(checkText("pages.privacy.intro", "", "x".repeat(18_001)).ok).toBe(false);
  });
});

describe("applyTexts", () => {
  const dict = { a: { b: "Oud", price: "Vanaf {price}" }, list: ["een", "twee"] } as const;

  it("returns the same object when nothing applies", () => {
    expect(applyTexts(dict, [])).toBe(dict);
    expect(applyTexts(dict, [{ key: "a.unknown", value: "x" }])).toBe(dict);
  });

  it("lays published texts over a copy", () => {
    const out = applyTexts(dict, [{ key: "a.b", value: "Nieuw" }, { key: "list.1", value: "drie" }]);
    expect(out).toEqual({ a: { b: "Nieuw", price: "Vanaf {price}" }, list: ["een", "drie"] });
    expect(dict.a.b).toBe("Oud");
  });

  it("skips texts whose placeholders no longer match, and empty or malformed ones", () => {
    const out = applyTexts(dict, [
      { key: "a.price", value: "Vanaf honderd" },
      { key: "a.b", value: "  " },
      { key: "a", value: "x" },
      { key: "__proto__.x", value: "x" },
      { key: "a..b", value: "x" },
    ]);
    expect(out).toBe(dict);
  });
});

describe("paragraphs and summary", () => {
  it("splits at blank lines", () => {
    expect(paragraphs("Een\nregel twee\n\n  \nDrie")).toEqual(["Een\nregel twee", "Drie"]);
    expect(paragraphs("")).toEqual([]);
  });

  it("summarises the first paragraph", () => {
    expect(summary("Kort.\n\nLang verhaal")).toBe("Kort.");
    const s = summary(`${"woord ".repeat(60)}\n\nmeer`);
    expect(s.length).toBeLessThanOrEqual(160);
    expect(s.endsWith("woord…")).toBe(true);
  });
});
