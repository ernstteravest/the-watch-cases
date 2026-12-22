/**
 * Translated names for the ids in config/options.ts.
 *
 * Adding a colour, leather or piece later? Add its translations here.
 * If you forget, the site shows the `name`/`label` from options.ts instead,
 * so nothing breaks.
 */
import { MATCH_PREFIX, type Catalog, type Issue } from "./catalog";
import type { Locale } from "@/i18n/config";

type Names = Record<string, Partial<Record<Locale, string>>>;

const colors: Names = {
  "money-green": { nl: "Money green", en: "Money green" },
  cognac: { nl: "Cognac", en: "Cognac" },
  black: { nl: "Zwart", en: "Black" },
  "dark-brown": { nl: "Donkerbruin", en: "Dark brown" },
  navy: { nl: "Navy", en: "Navy" },
  "signal-orange": { nl: "Signaaloranje", en: "Signal orange" },
  "light-blue": { nl: "Lichtblauw", en: "Light blue" },
  beige: { nl: "Beige", en: "Beige" },
  red: { nl: "Rood", en: "Red" },
};

const materials: Names = {
  "full-grain": { nl: "Volnerf leer", en: "Full-grain leather" },
  nappa: { nl: "Glad nappaleer", en: "Smooth nappa leather" },
  suede: { nl: "Suède", en: "Suede" },
};

const pieces: Names = {
  cushions: { nl: "Horlogekussens", en: "Watch cushions" },
  pocket: { nl: "Vak in het deksel", en: "Lid pocket" },
  flap: { nl: "Flap van het vak", en: "Lid flap" },
  strap: { nl: "Lipje", en: "Lid strap" },
  "snap-cap": { nl: "Drukknoop", en: "Snap cap" },
  "zip-pull": { nl: "Ritstrekker", en: "Zip pull tab" },
};

const views: Names = {
  open: { nl: "Open", en: "Open" },
  closed: { nl: "Gesloten", en: "Closed" },
  top: { nl: "Bovenkant", en: "Top" },
  front: { nl: "Voorkant", en: "Front" },
  side: { nl: "Zijkant", en: "Side" },
};

const surfaces: Names = { exterior: { nl: "Buitenkant", en: "Exterior" }, interior: { nl: "Binnenkant", en: "Interior" } };

/** One-colour logo prints. The catalog labels are Dutch (zilver, wit, zwart, goud). */
const logoColors: Names = {
  zilver: { nl: "zilver", en: "silver" },
  wit: { nl: "wit", en: "white" },
  zwart: { nl: "zwart", en: "black" },
  goud: { nl: "goud", en: "gold" },
};

/** Dutch logo messages by code; English uses the configurator's own wording. */
function dutchLogoIssue(issue: Issue): string | null {
  const file = issue.message.match(/“([^”]+)”/)?.[1];
  const name = file ? `“${file}”` : "Het bestand";
  const rest = issue.message.replace(/“[^”]*”/g, "");
  const nums = rest.match(/\d+(?:[.,]\d+)?/g) ?? [];
  switch (issue.code) {
    case "logo_empty":
      return /looks empty/.test(issue.message)
        ? `We vonden geen logo in ${name}: de afbeelding lijkt leeg. Controleer of u het juiste bestand koos.`
        : `${name} is leeg. Kies uw logobestand opnieuw.`;
    case "logo_file_too_large":
      return `${name} is ${nums[0] ?? "te"} MB. Gebruik een bestand van maximaal ${nums[1] ?? "10"} MB.`;
    case "logo_unsupported_format":
      return `${name} kan niet worden gebruikt. Upload uw logo als PNG-, JPG- of SVG-bestand.`;
    case "logo_no_size":
      return /SVG/.test(issue.message)
        ? `${name} heeft geen afmetingen. Sla de SVG op met een breedte en hoogte, of een viewBox.`
        : `${name} bevat geen afbeelding.`;
    case "logo_too_small": {
      const dims = rest.match(/(\d+) × (\d+)/);
      const minPx = rest.match(/at least (\d+)/)?.[1] ?? "500";
      const size = dims ? `${dims[1]} × ${dims[2]} pixels, ` : "";
      return `Het logo in ${name} is ${size}te klein om scherp te drukken. Gebruik een grotere versie (minstens ${minPx} pixels breed of hoog), of een SVG.`;
    }
    case "logo_read_failed":
      return `We konden ${name} niet lezen. Probeer het opnieuw te uploaden.`;
    case "logo_decode_failed":
      return `${name} kon niet als afbeelding worden geopend. Misschien is het beschadigd; probeer het opnieuw te exporteren.`;
    case "logo_too_detailed":
      return `${name} is te gedetailleerd om hier voor te bereiden. Probeer een eenvoudigere versie van het logo, of een SVG.`;
    case "logo_timeout":
      return `Het lezen van ${name} duurde te lang. Probeer het opnieuw, of gebruik een kleiner bestand.`;
    case "logo_paste_no_image":
      return "Er staat geen afbeelding op het klembord. Kopieer de afbeelding van het logo zelf (geen link of bestandsnaam), of kies het bestand.";
    case "logo_missing":
      return "Upload uw logo, of kies Geen logo.";
    case "logo_invalid_artwork":
      return "De afbeelding van het logo is beschadigd. Upload het opnieuw.";
    case "logo_color_required":
      return "Kies een kleur voor het logo.";
    default:
      return null;
  }
}

export function createLabels(catalog: Catalog, locale: Locale) {
  const pick = (table: Names, id: string, fallback: string) => table[id]?.[locale] ?? fallback;

  const color = (id: string) => {
    const c = catalog.colors.find((x) => x.id === id);
    // Names set in /beheer/kleuren come first.
    return c?.names?.[locale] ?? pick(colors, id, c?.name ?? id);
  };
  const material = (id: string) => pick(materials, id, catalog.materials.find((m) => m.id === id)?.name ?? id);
  const piece = (id: string) => pick(pieces, id, catalog.pieces.find((p) => p.id === id)?.label ?? id);
  const view = (id: string) => pick(views, id, catalog.presentation.views.find((v) => v.id === id)?.label ?? id);
  const surface = (id: "exterior" | "interior") => pick(surfaces, id, catalog[id].label);

  /** "Same as interior" / "Gelijk aan binnenkant" for match:… tokens. */
  const match = (token: string) => {
    const target = token.slice(MATCH_PREFIX.length);
    const name = target === "exterior" || target === "interior" ? surface(target) : piece(target);
    return locale === "nl" ? `Gelijk aan ${name.toLowerCase()}` : `Same as ${name.toLowerCase()}`;
  };

  /** Customer-facing message for a personalization issue (by code, not by English text). */
  const personalizationIssue = (issue: Issue, max: number, length: number): string => {
    const nl = locale === "nl";
    switch (issue.code) {
      case "too_long":
        return nl ? `Maximaal ${max} tekens (nu ${length}).` : `Use at most ${max} characters (currently ${length}).`;
      case "too_short":
        return nl ? "Gebruik minstens één teken." : "Use at least one character.";
      case "invalid_characters": {
        const chars = issue.message.match(/Not allowed: (.*?)\. /)?.[1] ?? "";
        const list = nl ? chars.replace(/\bspace\b/g, "spatie") : chars;
        return nl ? `Niet toegestaan: ${list}.` : `Not allowed: ${list}.`;
      }
      default:
        return nl ? "Gravering is nu niet beschikbaar." : "Engraving is not available right now.";
    }
  };

  const logoColor = (id: string) => pick(logoColors, id, catalog.logo.colors.find((c) => c.id === id)?.label ?? id);

  /** Customer-facing message for a logo upload or choice problem. */
  const logoIssue = (issue: Issue): string => (locale === "nl" ? (dutchLogoIssue(issue) ?? issue.message) : issue.message);

  /** "a", "a en b", "a, b en c" (and/en by language). */
  const list = (items: string[]) =>
    items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} ${locale === "nl" ? "en" : "and"} ${items[items.length - 1]}`;

  /** Fixed pieces that always take the interior colour, e.g. "lipje en drukknoop". */
  const interiorFollowers = () =>
    list(
      catalog.pieces
        .filter((p) => !p.selectable && p.default.color === "match:interior")
        .map((p) => piece(p.id).toLowerCase()),
    );

  return { color, material, piece, view, surface, match, personalizationIssue, logoColor, logoIssue, interiorFollowers };
}

export type Labels = ReturnType<typeof createLabels>;
