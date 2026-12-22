import "server-only";
import { site } from "@/config/site";
import { sendEmail } from "@/lib/email/send";
import { createAdminClient, type Db } from "@/lib/supabase/server";
import {
  notificationSettingsSchema,
  PROBLEM_WINDOW,
  problemMessage,
  type Message,
  type NotificationKind,
  type NotificationSettings,
  type Problem,
} from "./messages";

/**
 * Sends notifications to the shop and keeps each one in the
 * `notifications` table (also when e-mail isn't set up yet). Never throws:
 * a notification must not break the payment, checkout or refund it is about.
 */

export const defaultNotificationSettings: NotificationSettings = { recipient: site.email, off: [] };

export async function loadNotificationSettings(db: Db): Promise<NotificationSettings> {
  const { data, error } = await db.from("site_settings").select("value").eq("key", "notifications").maybeSingle();
  if (error) console.error("[notify] settings:", error.code);
  const parsed = notificationSettingsSchema.safeParse(data?.value);
  return parsed.success ? parsed.data : defaultNotificationSettings;
}

export type DeliveryStatus = "sent" | "skipped" | "failed" | "off" | "repeat";

/**
 * Records and sends one notification. Repeats of the same kind and key
 * within `window` are only counted. `force` sends even when the kind is
 * switched off (test messages, "send now").
 */
export async function deliver(
  kind: NotificationKind,
  build: (previousRepeats: number) => Message,
  opts: { key?: string; window: string; force?: boolean },
): Promise<DeliveryStatus> {
  try {
    const db = createAdminClient();
    if (!db) {
      // Without the database: still try to e-mail the default address.
      const m = build(0);
      return await sendEmail({ to: defaultNotificationSettings.recipient, ...m });
    }
    const settings = await loadNotificationSettings(db);
    const preview = build(0);
    const { data, error } = await db.rpc("record_notification", {
      p_kind: kind,
      p_key: opts.key ?? "",
      p_subject: preview.subject,
      p_body: preview.text,
      p_window: opts.window,
    });
    if (error) {
      console.error("[notify] could not record:", error.code);
      return await sendEmail({ to: settings.recipient, ...preview });
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.id) return "repeat";

    const message = row.previous_repeats ? build(row.previous_repeats) : preview;
    const off = !opts.force && kind !== "test" && settings.off.includes(kind);
    const status = off ? "off" : await sendEmail({ to: settings.recipient, ...message });
    const { error: updateError } = await db
      .from("notifications")
      .update({
        status,
        recipient: off ? null : settings.recipient,
        body: message.text,
        sent_at: status === "sent" ? new Date().toISOString() : null,
      })
      .eq("id", row.id);
    if (updateError) console.error("[notify] could not update:", updateError.code);
    return status;
  } catch (e) {
    console.error("[notify] failed:", e);
    return "failed";
  }
}

/** An immediate problem alert (at most one e-mail per kind and key per hour). */
export async function notifyProblem(problem: Problem & { key?: string }): Promise<DeliveryStatus> {
  const at = new Date();
  return deliver(problem.kind, (previousRepeats) => problemMessage(problem, { base: site.url, at, previousRepeats }), {
    key: problem.key,
    window: PROBLEM_WINDOW,
  });
}
