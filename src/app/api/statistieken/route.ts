import { createHash } from "node:crypto";
import { isBot, messageSchema, toEvent } from "@/lib/analytics/collect";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Receives one statistics message per page view (or configurator, cart,
 * checkout step) from the website's own pages. No cookies are read or set.
 * Always answers 204 "No Content", so it reveals nothing.
 */

const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

// Today's secret, kept in memory for the day (one database call per day per server).
let salt: { day: string; value: string } | null = null;
async function dailySalt(db: NonNullable<ReturnType<typeof createAdminClient>>): Promise<string | null> {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date());
  if (salt?.day === day) return salt.value;
  const { data, error } = await db.rpc("analytics_salt_for_today");
  if (error || typeof data !== "string") return null;
  salt = { day, value: data };
  return data;
}

// At most 300 messages per visitor per hour (per server), so figures can't be inflated.
const LIMIT = 300;
const counts = new Map<string, { n: number; until: number }>();
function allowed(visitor: string): boolean {
  const now = Date.now();
  const entry = counts.get(visitor);
  if (!entry || entry.until < now) {
    if (counts.size > 20_000) counts.clear();
    counts.set(visitor, { n: 1, until: now + 60 * 60 * 1000 });
    return true;
  }
  entry.n += 1;
  return entry.n <= LIMIT;
}

export async function POST(request: Request) {
  const h = request.headers;
  // Respect "do not track" signals, also when the page didn't.
  if (h.get("dnt") === "1" || h.get("sec-gpc") === "1") return done();

  // Only from our own pages.
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = h.get("origin");
  try {
    if (origin ? new URL(origin).host !== host : h.get("sec-fetch-site") !== "same-origin") return done();
  } catch {
    return done();
  }

  const userAgent = h.get("user-agent");
  if (isBot(userAgent)) return done();

  const text = await request.text();
  if (text.length > 4000) return done();
  let parsed;
  try {
    parsed = messageSchema.safeParse(JSON.parse(text));
  } catch {
    return done();
  }
  if (!parsed.success) return done();

  const event = toEvent(parsed.data, { userAgent: userAgent!, ownHost: host, country: h.get("x-vercel-ip-country") });
  if (!event) return done();

  const db = createAdminClient();
  if (!db) return done();
  const secret = await dailySalt(db);
  if (!secret) return done();

  // Anonymous code for "the same visitor today". The IP address itself is never stored.
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "";
  const visitor = createHash("sha256").update(`${secret}|${ip}|${userAgent}|${host}`).digest("hex");
  if (!allowed(visitor)) return done();

  const { error } = await db.from("analytics_events").insert({ ...event, visitor_hash: visitor });
  if (error) console.error("[statistieken] not saved:", error.code);
  return done();
}
