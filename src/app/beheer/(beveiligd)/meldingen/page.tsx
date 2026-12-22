import type { Metadata } from "next";
import { can, requireAdmin } from "@/lib/admin/auth";
import { emailConfigured } from "@/lib/email/send";
import { kindLabels, notificationSettingsSchema, switchableKinds } from "@/lib/notifications/messages";
import { defaultNotificationSettings } from "@/lib/notifications/notify";
import type { NotificationRow } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { NotificationActions, NotificationSettingsForm } from "@/components/beheer/notification-forms";

export const metadata: Metadata = { title: "Meldingen" };

const statusText: Record<NotificationRow["status"], string> = {
  pending: "Bezig",
  sent: "Verstuurd",
  skipped: "Niet verstuurd: e-mail nog niet ingesteld",
  failed: "Versturen mislukt",
  off: "Niet verstuurd: melding staat uit",
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

function Status({ row }: { row: NotificationRow }) {
  return (
    <span
      className={cn(
        "rounded-pill px-2.5 py-0.5 text-xs font-semibold",
        row.status === "sent" && "bg-[#e3f1e6] text-[#1d5e2c]",
        row.status === "failed" && "bg-[#fbeee8] text-accent-strong",
        (row.status === "skipped" || row.status === "off" || row.status === "pending") && "bg-sand text-muted",
      )}
    >
      {statusText[row.status]}
    </span>
  );
}

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span aria-hidden="true" className={cn("mt-1 size-2.5 flex-none rounded-full", ok ? "bg-[#2f8a45]" : "bg-accent")} />
      <span>{children}</span>
    </li>
  );
}

export default async function NotificationsPage() {
  const { db, admin } = await requireAdmin("notifications.read");
  const canManage = can(admin, "settings.manage");
  const [{ data: rows, error }, { data: setting }] = await Promise.all([
    db.from("notifications").select("*").order("created_at", { ascending: false }).limit(100),
    db.from("site_settings").select("value").eq("key", "notifications").maybeSingle(),
  ]);
  const parsed = notificationSettingsSchema.safeParse(setting?.value);
  const settings = parsed.success ? parsed.data : defaultNotificationSettings;
  const email = emailConfigured();
  const cron = Boolean(process.env.CRON_SECRET);
  const items = (rows ?? []) as NotificationRow[];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Meldingen</h1>
        <p className="mt-2 max-w-3xl text-body">
          De website mailt u als er iets misgaat met een betaling, een orderbevestiging, een terugbetaling of het afrekenen,
          elke ochtend als bestellingen te laat zijn of logo&apos;s wachten, en op maandag een weekoverzicht. De e-mails bevatten
          bestelnummers en links naar /beheer, geen gegevens van klanten.
        </p>
      </div>

      <section aria-labelledby="status" className="rounded-card border border-line bg-paper p-5 sm:p-6">
        <h2 id="status" className="text-lg font-bold">Werkt het?</h2>
        <ul className="mt-3 flex flex-col gap-2 text-[15px]">
          <Check ok={email}>
            {email ? "E-mail (Resend) is ingesteld." : "E-mail (Resend) is nog niet ingesteld: meldingen worden alleen hieronder bewaard, niet gemaild."}
          </Check>
          <Check ok={cron}>
            {cron
              ? "De dagelijkse controle en het weekoverzicht zijn ingesteld (elke ochtend tussen 7 en 9 uur)."
              : "De dagelijkse controle en het weekoverzicht draaien nog niet: CRON_SECRET is nog niet ingesteld in Vercel."}
          </Check>
          <Check ok={!error}>
            {error ? "De meldingen konden niet worden geladen. Is 20261230100000_notifications.sql al uitgevoerd in Supabase?" : `Meldingen gaan naar ${settings.recipient}.`}
          </Check>
        </ul>
        {canManage && (
          <div className="mt-5 border-t border-line pt-5">
            <NotificationActions />
          </div>
        )}
      </section>

      <section aria-labelledby="settings" className="rounded-card border border-line bg-paper p-5 sm:p-6">
        <h2 id="settings" className="text-lg font-bold">Instellingen</h2>
        <div className="mt-4">
          {canManage ? (
            <NotificationSettingsForm recipient={settings.recipient} off={settings.off} />
          ) : (
            <div className="flex flex-col gap-2 text-[15px]">
              <p>Naar: {settings.recipient}</p>
              <ul className="flex flex-col gap-1">
                {switchableKinds.map((k) => (
                  <li key={k}>
                    {kindLabels[k]}: <span className="font-semibold">{settings.off.includes(k) ? "uit" : "aan"}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted">Alleen de eigenaar kan dit wijzigen.</p>
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="history">
        <h2 id="history" className="text-lg font-bold">Laatste meldingen</h2>
        {items.length === 0 ? (
          <p className="mt-3 text-body">{error ? "Nog niet beschikbaar." : "Nog geen meldingen. Dat is goed nieuws."}</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {items.map((n) => (
              <li key={n.id} className="rounded-card border border-line bg-paper p-4">
                <details>
                  <summary className="flex cursor-pointer list-none flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="min-w-0">
                      <span className="block text-sm text-muted">
                        {when(n.created_at)} · {kindLabels[n.kind]}
                        {n.repeat_count > 0 && ` · nog ${n.repeat_count}× herhaald`}
                      </span>
                      <span className="block font-semibold [overflow-wrap:anywhere]">{n.subject.replace(/^\[The Watch Cases\] /, "")}</span>
                    </span>
                    <Status row={n} />
                  </summary>
                  <pre className="mt-3 whitespace-pre-wrap rounded-card bg-sand p-3 font-sans text-sm leading-relaxed text-body [overflow-wrap:anywhere]">{n.body}</pre>
                  {n.recipient && <p className="mt-2 text-xs text-muted">Naar {n.recipient}</p>}
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
