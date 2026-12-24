import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/auth";
import { listAdministrators, listRoles, type AdminStatus } from "@/lib/admin/admins";
import { formatDateTime } from "@/lib/admin/audit-labels";
import { AdminActions, InviteAdminForm } from "@/components/beheer/admin-forms";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Beheerders" };

const statusLabel: Record<AdminStatus, string> = {
  active: "Actief",
  invited: "Uitgenodigd",
  unfinished: "Niet afgerond",
  deactivated: "Geblokkeerd",
};

export default async function AdminsPage() {
  const { admin: me } = await requireAdmin("users.manage");
  const [admins, roles] = await Promise.all([listAdministrators(), listRoles()]);
  const roleName = Object.fromEntries(roles.map((r) => [r.id, r.name]));

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-bold">Beheerders</h1>
        <p className="mt-2 max-w-2xl text-body">
          Iedereen met toegang tot beheer. Nieuwe beheerders krijgen een uitnodiging per e-mail, kiezen zelf een
          wachtwoord en stellen verplicht tweestapsverificatie in.
        </p>
      </div>

      <section className="rounded-card border border-line bg-paper p-6">
        <h2 className="text-lg font-bold">Nieuwe beheerder uitnodigen</h2>
        <div className="mt-4">
          <InviteAdminForm roles={roles} />
        </div>
        <details className="mt-5 text-sm text-body">
          <summary className="cursor-pointer font-semibold text-accent">Wat mag elke rol?</summary>
          <ul className="mt-2 space-y-1">
            {roles.map((r) => (
              <li key={r.id}>
                <strong>{r.name}</strong>: {r.description}
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section aria-labelledby="admins-heading" className="flex flex-col gap-3">
        <h2 id="admins-heading" className="text-lg font-bold">
          {admins.length} {admins.length === 1 ? "beheerder" : "beheerders"}
        </h2>
        <ul className="flex flex-col gap-3">
          {admins.map((a) => (
            <li key={a.id} className="grid gap-4 rounded-card border border-line bg-paper p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
              <div className="flex flex-col gap-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold">{a.name}</span>
                  {a.id === me.id && <span className="text-sm text-muted">(uzelf)</span>}
                  <span
                    className={cn(
                      "rounded-pill px-2.5 py-0.5 text-xs font-semibold",
                      a.status === "active" && "bg-[#e7f0ea] text-[#1f5a35]",
                      (a.status === "invited" || a.status === "unfinished") && "bg-sand text-body",
                      a.status === "deactivated" && "bg-[#fbeee8] text-accent-strong",
                    )}
                  >
                    {statusLabel[a.status]}
                  </span>
                </p>
                <p className="text-[15px] text-body">{a.email}</p>
                <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-0.5 text-sm">
                  <dt className="text-muted">Rol</dt>
                  <dd>{roleName[a.roleId] ?? a.roleId}</dd>
                  <dt className="text-muted">Tweestaps</dt>
                  <dd className={a.hasMfa ? "" : "font-semibold text-accent-strong"}>
                    {a.hasMfa ? "Ingesteld" : "Nog niet ingesteld"}
                  </dd>
                  <dt className="text-muted">Laatst ingelogd</dt>
                  <dd>{formatDateTime(a.lastLoginAt)}</dd>
                  {a.status === "unfinished" && (
                    <div className="col-span-2">
                      <dt className="sr-only">Toelichting</dt>
                      <dd className="text-muted">
                        Heeft nog geen wachtwoord of tweestapsverificatie ingesteld. Stuur een nieuwe link, of laat {a.name} op de
                        inlogpagina &quot;Wachtwoord vergeten?&quot; gebruiken.
                      </dd>
                    </div>
                  )}
                  {a.status === "invited" && (
                    <>
                      <dt className="text-muted">Uitgenodigd</dt>
                      <dd>{formatDateTime(a.invitedAt)}</dd>
                    </>
                  )}
                </dl>
              </div>
              {a.id === me.id ? (
                <p className="self-center text-sm text-muted">
                  Uw eigen rol en toegang kunt u niet zelf wijzigen; zo sluit u zichzelf nooit per ongeluk buiten.
                </p>
              ) : (
                <AdminActions admin={a} roles={roles} />
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
