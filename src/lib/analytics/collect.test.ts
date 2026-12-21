import { describe, expect, it } from "vitest";
import { cleanPath, countryCode, deviceType, isBot, messageSchema, referrerHost, toEvent } from "./collect";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID_TAB = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

describe("visitor statistics", () => {
  it("leaves out robots and link previews", () => {
    expect(isBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(isBot("facebookexternalhit/1.1")).toBe(true);
    expect(isBot("WhatsApp/2.23.20.0")).toBe(true);
    expect(isBot(null)).toBe(true);
    expect(isBot(IPHONE)).toBe(false);
  });

  it("recognises the kind of device", () => {
    expect(deviceType(IPHONE)).toBe("mobile");
    expect(deviceType(MAC)).toBe("desktop");
    expect(deviceType(IPAD)).toBe("tablet");
    expect(deviceType(ANDROID_TAB)).toBe("tablet");
  });

  it("keeps only the page, never query strings, /beheer or /api", () => {
    expect(cleanPath("/nl/configurator?d=abc&email=x#top")).toBe("/nl/configurator");
    expect(cleanPath("/beheer/bestellingen")).toBeNull();
    expect(cleanPath("/api/statistieken")).toBeNull();
    expect(cleanPath("https://evil.example/x")).toBeNull();
    expect(cleanPath("//evil.example")).toBeNull();
  });

  it("keeps only the referring site's domain, not our own", () => {
    expect(referrerHost("https://www.instagram.com/p/abc?igshid=1", "the-watch-cases.vercel.app")).toBe("instagram.com");
    expect(referrerHost("https://the-watch-cases.vercel.app/nl", "the-watch-cases.vercel.app")).toBeNull();
    expect(referrerHost("android-app://com.google", "x")).toBeNull();
    expect(referrerHost("not a url", "x")).toBeNull();
  });

  it("accepts only real country codes", () => {
    expect(countryCode("NL")).toBe("NL");
    expect(countryCode("nl")).toBeNull();
    expect(countryCode("XX")).toBeNull();
  });

  it("turns a message into an anonymous row", () => {
    const m = messageSchema.parse({ t: "page_view", p: "/nl/collection/duo?x=1", l: "nl", r: "https://google.com/", u: { s: "instagram", m: "social" } });
    expect(toEvent(m, { userAgent: IPHONE, ownHost: "thewatchcases.nl", country: "BE" })).toEqual({
      type: "page_view",
      path: "/nl/collection/duo",
      locale: "nl",
      referrer_host: "google.com",
      utm_source: "instagram",
      utm_medium: "social",
      utm_campaign: null,
      device: "mobile",
      country: "BE",
    });
  });

  it("refuses unknown event types and odd campaign tags", () => {
    expect(messageSchema.safeParse({ t: "order_paid", p: "/" }).success).toBe(false);
    expect(messageSchema.safeParse({ t: "page_view", p: "/", u: { s: "<script>" } }).success).toBe(false);
  });
});
