/**
 * Own visitor statistics: turning one message from a browser into one safe,
 * anonymous row. Pure functions (no database), so they can be tested.
 * Nothing personal is stored: no IP address, no full browser string, no
 * query strings, only the referring site's domain.
 */
import { z } from "zod";

export const BROWSER_EVENTS = ["page_view", "configurator_open", "add_to_cart", "checkout_start"] as const;
export type BrowserEvent = (typeof BROWSER_EVENTS)[number];

const short = z.string().trim().max(100).regex(/^[\w .+\-/]*$/u).optional();

export const messageSchema = z.object({
  t: z.enum(BROWSER_EVENTS),
  p: z.string().max(2000),
  l: z.string().max(10).optional(),
  r: z.string().max(2000).optional(),
  u: z.object({ s: short, m: short, c: short }).partial().optional(),
});
export type Message = z.infer<typeof messageSchema>;

const BOT = /bot|crawl|spider|slurp|preview|fetch|monitor|lighthouse|headless|python|curl|wget|httpclient|axios|node-fetch|go-http|java\/|facebookexternalhit|embedly|quora link|whatsapp|telegram|discord|skype/i;

/** Robots, link previews and scripts are not visitors. */
export function isBot(userAgent: string | null): boolean {
  return !userAgent || userAgent.length < 20 || BOT.test(userAgent);
}

export function deviceType(userAgent: string): "mobile" | "tablet" | "desktop" {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(userAgent)) return "tablet";
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(userAgent)) return "mobile";
  return "desktop";
}

/** The page address without query string or #, and never /beheer or /api. Null = don't record. */
export function cleanPath(path: string): string | null {
  const p = path.split(/[?#]/)[0] ?? "";
  if (!p.startsWith("/") || p.startsWith("//") || p.length > 300) return null;
  if (/^\/(beheer|api|_next)(\/|$)/.test(p)) return null;
  return p.replace(/\/{2,}/g, "/");
}

/** Only the domain of the referring site ("instagram.com"); nothing for our own site or unknown values. */
export function referrerHost(referrer: string | undefined, ownHost: string): string | null {
  if (!referrer) return null;
  try {
    const url = new URL(referrer);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const own = ownHost.toLowerCase().split(":")[0]!.replace(/^www\./, "");
    if (!host || host === own || host === "localhost") return null;
    return host.slice(0, 253);
  } catch {
    return null;
  }
}

export function countryCode(header: string | null): string | null {
  return header && /^[A-Z]{2}$/.test(header) && header !== "XX" ? header : null;
}

const clip = (v: string | undefined) => (v ? v.trim().slice(0, 100) || null : null);

/** One message → one analytics_events row (without the visitor code, which needs the daily secret). */
export function toEvent(
  m: Message,
  ctx: { userAgent: string; ownHost: string; country: string | null },
) {
  const path = cleanPath(m.p);
  if (!path) return null;
  return {
    type: m.t,
    path,
    locale: m.l === "nl" || m.l === "en" ? (m.l as "nl" | "en") : null,
    referrer_host: referrerHost(m.r, ctx.ownHost),
    utm_source: clip(m.u?.s),
    utm_medium: clip(m.u?.m),
    utm_campaign: clip(m.u?.c),
    device: deviceType(ctx.userAgent),
    country: countryCode(ctx.country),
  };
}
