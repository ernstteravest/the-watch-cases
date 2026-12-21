import type { Metadata } from "next";
import NextLink from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { auditLabel, formatDateTime, warningActions } from "@/lib/admin/audit-labels";
import { IDLE_TIMEOUT_MINUTES, MAX_SESSION_HOURS } from "@/lib/admin/session-rules";
import { createAdminClient } from "@/lib/supabase/server";
import { SignOutEverywhereButton } from "@/components/beheer/sign-out-buttons";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Mijn account" };

export default async function AccountPage() {
  const { admin, db } = await requireAdmin();

  // The signed-in user's own sign-in history. Read with the server key but
  // strictly limited to their own id (taken from the verified session), so
  // every role can see its own history without access to the full log.
  const service = createAdminClient();
  const [{ data: history }, { data: factors }] = await Promise.all([
    service
      ? service
          .from("audit_logs")
          .select("id, created_at, action")
          .eq("actor_id", admin.id)
          .like("action", "auth.%")
          .order("id", { ascending: false })
          .limit(15)
      : Promise.resolve({ data: [] as { id: number; created_at: string; action: string }[] }),
    db.auth.mfa.listFactors(),
  ]);
  const app = (factors?.totp ?? []).find((f) => f.status === "verified");

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-bold">Mijn account</h1>

      <section className="rounded-card border border-line bg-paper p-6">
        <h2 className="text-lg font-bold">Gegevens</h2>
        <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-[15px]">
          <dt className="text-muted">Naam</dt>
          <dd>{admin.name}</dd>
          <dt className="text-muted">E-mailadres</dt>
          <dd>{admin.email}</dd>
          <dt className="text-muted">Rol</dt>
          <dd>{admin.roleName}</dd>
          <dt className="text-muted">Tweestaps</dt>
          <dd>{app ? `Ingesteld (${app.friendly_name ?? "authenticator-app"})` : "Ingesteld"}</dd>
        </dl>
      </section>

      <section className="rounded-card border border-line bg-paper p-6">
        <h2 className="text-lg font-bold">Beveiliging</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-body">
          U wordt automatisch uitgelogd na {IDLE_TIMEOUT_MINUTES} minuten zonder activiteit en uiterlijk {MAX_SESSION_HOURS} uur na
          het inloggen. Nieuwe telefoon? Vraag de eigenaar om uw tweestapsverificatie te resetten; daarna stelt u de app
          opnieuw in bij het inloggen.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <NextLink
            href="/beheer/wachtwoord-instellen"
            prefetch={false}
            className="inline-flex min-h-10 items-center rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink"
          >
            Wachtwoord wijzigen
          </NextLink>
          <SignOutEverywhereButton />
        </div>
      </section>

      <section className="rounded-card border border-line bg-paper p-6">
        <h2 className="text-lg font-bold">Recente inlogactiviteit</h2>
        <p className="mt-1 text-sm text-muted">Ziet u iets wat u niet herkent? Log overal uit, wijzig uw wachtwoord en meld het de eigenaar.</p>
        {!history || history.length === 0 ? (
          <p className="mt-3 text-[15px] text-body">Nog geen activiteit.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line text-[15px]">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-x-6 py-2">
                <span className={cn(warningActions.has(h.action) && "font-semibold text-accent-strong")}>{auditLabel(h.action)}</span>
                <span className="text-body">{formatDateTime(h.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
