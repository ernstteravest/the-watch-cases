import { timingSafeEqual } from "node:crypto";
import { runScheduled } from "@/lib/notifications/jobs";

/**
 * Called once a day by Vercel Cron (see vercel.json): the daily check, and
 * on Monday the weekly summary. Vercel sends "Authorization: Bearer
 * <CRON_SECRET>"; without that secret (or when it isn't set) nothing runs.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("Not configured", { status: 503 });
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const result = await runScheduled();
  return Response.json(result);
}
