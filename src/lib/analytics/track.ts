import type { BrowserEvent } from "./collect";

/**
 * Sends one anonymous statistics message to our own server. No cookies, no
 * storage, no outside services. Does nothing when the browser asks not to be
 * tracked (Do Not Track / Global Privacy Control). Never throws.
 */
let firstView = true;

export function track(type: BrowserEvent): void {
  try {
    if (typeof window === "undefined") return;
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return;

    const message: Record<string, unknown> = { t: type, p: location.pathname, l: document.documentElement.lang.slice(0, 2) };
    // Where the visitor came from only counts for the first page of a visit.
    if (type === "page_view" && firstView) {
      firstView = false;
      const q = new URLSearchParams(location.search);
      if (document.referrer) message.r = document.referrer;
      const utm = { s: q.get("utm_source") ?? undefined, m: q.get("utm_medium") ?? undefined, c: q.get("utm_campaign") ?? undefined };
      if (utm.s || utm.m || utm.c) message.u = utm;
    }

    const body = JSON.stringify(message);
    const url = "/api/statistieken";
    if (!navigator.sendBeacon?.(url, new Blob([body], { type: "application/json" }))) {
      void fetch(url, { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
    }
  } catch {
    // Statistics must never break the page.
  }
}
