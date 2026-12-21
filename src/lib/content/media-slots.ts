import type { StaticImageData } from "next/image";
import posterDesktop from "@/assets/images/home/hero-poster.jpg";
import posterMobile from "@/assets/images/home/hero-poster-mobile.jpg";
import bandDuo from "@/assets/images/home/band-duo.jpg";
import bandQuartet from "@/assets/images/home/band-quartet-slim.jpg";
import howItWorks from "@/assets/images/home/how-it-works.jpg";
import gifts from "@/assets/images/home/more-gifts.jpg";
import business from "@/assets/images/home/more-business.jpg";
import jewellers from "@/assets/images/home/more-jewellers.jpg";
import cognacRacingGreen from "@/assets/images/designs/cognac-racing-green.jpg";
import darkBrownSand from "@/assets/images/designs/dark-brown-sand.jpg";
import blackOranje from "@/assets/images/designs/black-oranje.jpg";
import { features } from "@/config/site";

/**
 * Every place on the website where a photo or film can be replaced in
 * /beheer/foto-en-film. The file in the website code stays the default;
 * a published upload takes its place (content_entries, key = slot key).
 */

type Base = {
  key: string;
  /** Section in content_pages (for the database; see 20261224100000_content_sections.sql). */
  section: "home" | "product";
  group: string;
  label: string;
  /** Shown in /beheer: where it appears and which shape works best. */
  hint: string;
  /** Not on the website right now (switched off in config/site.ts). */
  hidden?: boolean;
};
export type ImageSlot = Base & { kind: "image"; original: StaticImageData; minWidth: number };
export type VideoSlot = Base & { kind: "video"; original: string; poster: string };
export type MediaSlot = ImageSlot | VideoSlot;

const quartetHidden = !features.quartetSlim;
const designsHidden = !features.readyMadeDesigns;

export const mediaSlots: readonly MediaSlot[] = [
  // ── Homepage: film ──
  {
    key: "media.home.heroFilm", kind: "video", section: "home", group: "Homepage · film", label: "Film (tablet en computer)",
    original: "/video/hero-film.mp4", poster: "media.home.heroPoster",
    hint: "Liggend 16:9, bijv. 1920 × 1080. Kort (10–20 seconden), zonder geluid, MP4 (H.264). Houd het bestand klein: liefst onder 5 MB.",
  },
  {
    key: "media.home.heroPoster", kind: "image", section: "home", group: "Homepage · film", label: "Stilstaand beeld (tablet en computer)",
    original: posterDesktop, minWidth: 1600,
    hint: "Het eerste beeld van de film, getoond tot de film speelt (en in plaats van de film bij “minder beweging”). Liggend 16:9.",
  },
  {
    key: "media.home.heroFilmMobile", kind: "video", section: "home", group: "Homepage · film", label: "Film (telefoon)",
    original: "/video/hero-film-mobile.mp4", poster: "media.home.heroPosterMobile",
    hint: "4:3, bijv. 1024 × 768, met de box in het midden. MP4 (H.264), liefst onder 2 MB.",
  },
  {
    key: "media.home.heroPosterMobile", kind: "image", section: "home", group: "Homepage · film", label: "Stilstaand beeld (telefoon)",
    original: posterMobile, minWidth: 800,
    hint: "Het eerste beeld van de telefoonfilm. 4:3.",
  },
  // ── Homepage: photos ──
  {
    key: "media.home.bandDuo", kind: "image", section: "home", group: "Homepage · foto's", label: "Brede foto Duo",
    original: bandDuo, minWidth: 1600,
    hint: "Over de volle breedte; op een telefoon wordt de rechterkant getoond. Liggend, bijv. 2000 × 1116, box rechts van het midden.",
  },
  {
    key: "media.home.bandQuartetSlim", kind: "image", section: "home", group: "Homepage · foto's", label: "Brede foto Quartet Slim",
    original: bandQuartet, minWidth: 1600, hidden: quartetHidden,
    hint: "Over de volle breedte. Liggend, bijv. 2000 × 1116, box rechts van het midden.",
  },
  {
    key: "media.home.process", kind: "image", section: "home", group: "Homepage · foto's", label: "Zo werkt het",
    original: quartetHidden ? bandDuo : howItWorks, minWidth: 1200,
    hint: "Naast de stappen “zo werkt het”. Liggend, bijv. 2000 × 1116.",
  },
  {
    key: "media.home.moreGifts", kind: "image", section: "home", group: "Homepage · foto's", label: "Kaart Cadeaus",
    original: gifts, minWidth: 1200, hint: "Wordt bijgesneden tot 4:3.",
  },
  {
    key: "media.home.moreBusiness", kind: "image", section: "home", group: "Homepage · foto's", label: "Kaart Zakelijke cadeaus",
    original: quartetHidden ? gifts : business, minWidth: 1200, hint: "Wordt bijgesneden tot 4:3.",
  },
  {
    key: "media.home.moreJewellers", kind: "image", section: "home", group: "Homepage · foto's", label: "Kaart Voor juweliers",
    original: jewellers, minWidth: 1200, hint: "Wordt bijgesneden tot 4:3.",
  },
  // ── Product photos (collection and product pages) ──
  {
    key: "media.product.duo.1", kind: "image", section: "product", group: "Productfoto's · Duo", label: "Hoofdfoto Duo",
    original: bandDuo, minWidth: 1200, hint: "Eerste foto op de productpagina en in de collectie. Liggend.",
  },
  {
    key: "media.product.duo.2", kind: "image", section: "product", group: "Productfoto's · Duo", label: "Tweede foto Duo",
    original: gifts, minWidth: 1200, hint: "Liggend.",
  },
  {
    key: "media.product.quartetSlim.1", kind: "image", section: "product", group: "Productfoto's · Quartet Slim", label: "Hoofdfoto Quartet Slim",
    original: bandQuartet, minWidth: 1200, hidden: quartetHidden, hint: "Eerste foto op de productpagina en in de collectie. Liggend.",
  },
  {
    key: "media.product.quartetSlim.2", kind: "image", section: "product", group: "Productfoto's · Quartet Slim", label: "Tweede foto Quartet Slim",
    original: business, minWidth: 1200, hidden: quartetHidden, hint: "Liggend.",
  },
  {
    key: "media.product.together", kind: "image", section: "product", group: "Productfoto's · beide modellen", label: "Duo en Quartet Slim samen",
    original: howItWorks, minWidth: 1200, hidden: quartetHidden,
    hint: "Getoond bij beide modellen, zodra beide te koop zijn. Liggend.",
  },
  // ── Ready-made designs ──
  {
    key: "media.design.cognac-racing-green", kind: "image", section: "home", group: "Kant-en-klare ontwerpen", label: "Cognac & Racing green",
    original: cognacRacingGreen, minWidth: 1000, hidden: designsHidden, hint: "4:3, bijv. 1200 × 900.",
  },
  {
    key: "media.design.dark-brown-sand", kind: "image", section: "home", group: "Kant-en-klare ontwerpen", label: "Donkerbruin & Zand",
    original: darkBrownSand, minWidth: 1000, hidden: designsHidden, hint: "4:3, bijv. 1200 × 900.",
  },
  {
    key: "media.design.black-oranje", kind: "image", section: "home", group: "Kant-en-klare ontwerpen", label: "Zwart & Oranje",
    original: blackOranje, minWidth: 1000, hidden: designsHidden, hint: "4:3, bijv. 1200 × 900.",
  },
];

export function getSlot(key: string): MediaSlot | undefined {
  return mediaSlots.find((s) => s.key === key);
}

/** Photos: JPEG, PNG, WebP or AVIF up to 10 MB. Films: MP4 up to 50 MB. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const videoTypes = ["video/mp4"] as const;
/** Uploaded photos are scaled down to this width (the website never shows them larger). */
export const MAX_STORED_WIDTH = 3840;
