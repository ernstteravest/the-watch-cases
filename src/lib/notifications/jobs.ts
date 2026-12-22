import "server-only";
import { site } from "@/config/site";
import { colorNames } from "@/lib/admin/dashboard";
import { createAdminClient } from "@/lib/supabase/server";
import { dailyFindings, dailyMessage, isMonday, previousWeek, testMessage, weeklyMessage, type OpenOrder, type WeeklyFigures } from "./messages";
import { deliver, type DeliveryStatus } from "./notify";

/** Amsterdam date, e.g. "2026-12-21": one daily check and one weekly summary per day/week. */
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(d);

export type JobResult = DeliveryStatus | "nothing" | "unavailable";

/** Late orders and waiting logos. Nothing is sent when there is nothing to report. */
export async function runDailyCheck(now = new Date()): Promise<JobResult> {
  const db = createAdminClient();
  if (!db) return "unavailable";
  const { data, error } = await db
    .from("orders")
    .select("id, order_number, status, paid_at, requires_logo_review, logo_approved_at")
    .in("status", ["paid", "in_production"])
    .not("paid_at", "is", null)
    .order("paid_at")
    .limit(500);
  if (error) {
    console.error("[daily check] orders:", error.code);
    return "unavailable";
  }
  const message = dailyMessage(dailyFindings((data ?? []) as OpenOrder[], now), site.url);
  if (!message) return "nothing";
  return deliver("daily_check", () => message, { key: dayKey(now), window: "20 hours" });
}

/** Last week's figures. `force`: sent now from /beheer, also when switched off or already sent. */
export async function runWeeklySummary(now = new Date(), opts: { force?: boolean } = {}): Promise<JobResult> {
  const db = createAdminClient();
  if (!db) return "unavailable";
  const period = previousWeek(now);
  const { data, error } = await db.rpc("notification_weekly", { p_from: period.from.toISOString(), p_to: period.to.toISOString() });
  if (error || !data) {
    console.error("[weekly summary] figures:", error?.code);
    return "unavailable";
  }
  const color = await colorNames();
  const message = weeklyMessage(data as unknown as WeeklyFigures, period, { base: site.url, color });
  return deliver("weekly_summary", () => message, {
    // "Send now" always sends; the scheduled one once per week.
    key: opts.force ? `manual-${now.getTime()}` : dayKey(period.from),
    window: "6 days",
    force: opts.force,
  });
}

export async function sendTestNotification(now = new Date()): Promise<JobResult> {
  return deliver("test", () => testMessage(site.url, now), { key: `test-${now.getTime()}`, window: "1 minute", force: true });
}

/** The scheduled run (once a day): the daily check, and on Monday the weekly summary. */
export async function runScheduled(now = new Date()) {
  const daily = await runDailyCheck(now);
  const weekly = isMonday(now) ? await runWeeklySummary(now) : "not_monday";
  return { daily, weekly };
}
