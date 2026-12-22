"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { checkAttempt } from "@/lib/admin/rate-limit";
import { sameOrigin } from "@/lib/admin/request-info";
import { runWeeklySummary, sendTestNotification, type JobResult } from "@/lib/notifications/jobs";
import { notificationSettingsSchema, switchableKinds } from "@/lib/notifications/messages";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type NotificationFormState = { error?: string; message?: string; fields?: Record<string, string> };

const PAGE = "/beheer/meldingen";

async function authorise() {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin("settings.manage");
}

async function audit(db: SessionDb, action: string, details: Json) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: "notifications", p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

export async function saveNotificationSettings(_prev: NotificationFormState, form: FormData): Promise<NotificationFormState> {
  const { db } = await authorise();
  const parsed = notificationSettingsSchema.safeParse({
    recipient: String(form.get("recipient") ?? ""),
    off: switchableKinds.filter((k) => form.get(`on_${k}`) !== "on"),
  });
  if (!parsed.success) return { error: "Controleer de gemarkeerde velden.", fields: { recipient: parsed.error.issues[0]?.message ?? "Ongeldig." } };
  const value = parsed.data as unknown as Json;
  const { data: existing } = await db.from("site_settings").select("key").eq("key", "notifications").maybeSingle();
  const { error } = existing
    ? await db.from("site_settings").update({ value }).eq("key", "notifications")
    : await db.from("site_settings").insert({ key: "notifications", value, is_public: false });
  if (error) {
    console.error("notification settings failed", error.code);
    return { error: "Opslaan is niet gelukt. Probeer het opnieuw." };
  }
  await audit(db, "notifications.settings", { recipient: parsed.data.recipient, off: parsed.data.off });
  revalidatePath(PAGE);
  return { message: "Instellingen voor meldingen opgeslagen." };
}

const outcome: Record<JobResult, NotificationFormState> = {
  sent: { message: "Verstuurd. Kijk in de inbox (en eventueel bij spam)." },
  skipped: { message: "Opgeslagen hieronder, maar niet gemaild: e-mail (Resend) is nog niet ingesteld." },
  failed: { error: "Versturen is mislukt. Controleer de e-mailinstellingen (Resend) en probeer het opnieuw." },
  off: { message: "Opgeslagen, maar niet gemaild: deze melding staat uit." },
  repeat: { message: "Zojuist al verstuurd." },
  nothing: { message: "Er was niets te melden." },
  unavailable: { error: "De gegevens konden niet worden geladen. Is de migratie voor meldingen al uitgevoerd?" },
};

/** Test message and "weekly summary now": a few per hour per administrator. */
async function limited(adminId: string) {
  return (await checkAttempt(`notify:${adminId}`, 10, 3600)) === "limited";
}

export async function sendTest(_prev: NotificationFormState, _form: FormData): Promise<NotificationFormState> {
  const { db, admin } = await authorise();
  if (await limited(admin.id)) return { error: "Te vaak geprobeerd. Wacht even en probeer het later opnieuw." };
  const result = await sendTestNotification();
  await audit(db, "notifications.test", { result });
  revalidatePath(PAGE);
  return outcome[result];
}

export async function sendWeeklyNow(_prev: NotificationFormState, _form: FormData): Promise<NotificationFormState> {
  const { db, admin } = await authorise();
  if (await limited(admin.id)) return { error: "Te vaak geprobeerd. Wacht even en probeer het later opnieuw." };
  const result = await runWeeklySummary(new Date(), { force: true });
  await audit(db, "notifications.weekly", { result });
  revalidatePath(PAGE);
  return outcome[result];
}
