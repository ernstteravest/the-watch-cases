import type { Metadata } from "next";
import NextLink from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { listRoles } from "@/lib/admin/admins";
import { auditLabel, describeDetails, formatDateTime, warningActions } from "@/lib/admin/audit-labels";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Logboek" };

const PAGE_SIZE = 50;
const filters = {
  alles: { label: "Alles" },
  inloggen: { label: "Inloggen" },
  beheer: { label: "Wijzigingen" },
  waarschuwingen: { label: "Waarschuwingen" },
} as const;
type Filter = keyof typeof filters;

export default async function AuditLogPage({ searchParams }: PageProps<"/beheer/logboek">) {
  const { db } = await requireAdmin("audit.read");
  const params = await searchParams;
  const filter: Filter = typeof params.soort === "string" && params.soort in filters ? (params.soort as Filter) : "alles";
  const page = Math.max(1, Math.min(1000, Number(params.pagina) || 1));

  // Read with the administrator's own rights: the database allows it only with audit.read.
  let query = db
    .from("audit_logs")
    .select("id, created_at, actor_email, action, entity, entity_id, details", { count: "exact" })
    .order("id", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (filter === "inloggen") query = query.like("action", "auth.%");
  if (filter === "beheer") query = query.not("action", "like", "auth.%");
  if (filter === "waarschuwingen") query = query.in("action", [...warningActions]);
  const [{ data: entries, count }, roles] = await Promise.all([query, listRoles()]);
  const roleNames = Object.fromEntries(roles.map((r) => [r.id, r.name]));
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const link = (f: Filter, p = 1) => `/beheer/logboek?soort=${f}${p > 1 ? `&pagina=${p}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Logboek</h1>
        <p className="mt-2 max-w-2xl text-body">
          Alle inlogpogingen en wijzigingen in beheer. Het logboek kan door niemand worden aangepast of gewist. In
          plaats van IP-adressen wordt een onherleidbare code bewaard.
        </p>
      </div>

      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        {(Object.keys(filters) as Filter[]).map((f) => (
          <NextLink
            key={f}
            href={link(f)}
            prefetch={false}
            aria-current={f === filter ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 items-center rounded-pill border px-4 text-sm font-semibold",
              f === filter ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink",
            )}
          >
            {filters[f].label}
          </NextLink>
        ))}
      </nav>

      {!entries || entries.length === 0 ? (
        <p className="rounded-card border border-line bg-paper p-6 text-body">Geen meldingen gevonden.</p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-line bg-paper">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Tijd</th>
                <th scope="col" className="px-4 py-3 font-semibold">Wie</th>
                <th scope="col" className="px-4 py-3 font-semibold">Gebeurtenis</th>
                <th scope="col" className="px-4 py-3 font-semibold">Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 whitespace-nowrap text-body">{formatDateTime(e.created_at)}</td>
                  <td className="px-4 py-3">{e.actor_email ?? <span className="text-muted">onbekend</span>}</td>
                  <td className={cn("px-4 py-3", warningActions.has(e.action) && "font-semibold text-accent-strong")}>
                    {auditLabel(e.action)}
                  </td>
                  <td className="px-4 py-3 text-body">
                    {describeDetails(e.details, roleNames)}
                    {e.entity === "order" && e.entity_id && (
                      <NextLink href={`/beheer/bestellingen/${e.entity_id}`} prefetch={false} className="ml-2 font-semibold text-accent hover:underline">
                        Bestelling →
                      </NextLink>
                    )}
                    {e.entity === "color" && (
                      <NextLink href="/beheer/kleuren" prefetch={false} className="ml-2 font-semibold text-accent hover:underline">
                        Kleuren →
                      </NextLink>
                    )}
                    {e.entity === "discount_code" && (
                      <NextLink href="/beheer/kortingscodes" prefetch={false} className="ml-2 font-semibold text-accent hover:underline">
                        Kortingscodes →
                      </NextLink>
                    )}
                    {e.entity === "customer" && e.entity_id && (
                      <NextLink href={`/beheer/klanten/${e.entity_id}`} prefetch={false} className="ml-2 font-semibold text-accent hover:underline">
                        Klant →
                      </NextLink>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pagina's" className="flex items-center justify-between text-sm">
          {page > 1 ? (
            <NextLink href={link(filter, page - 1)} prefetch={false} className="font-semibold text-accent hover:underline">
              ← Nieuwer
            </NextLink>
          ) : (
            <span />
          )}
          <span className="text-muted">
            Pagina {page} van {pages}
          </span>
          {page < pages ? (
            <NextLink href={link(filter, page + 1)} prefetch={false} className="font-semibold text-accent hover:underline">
              Ouder →
            </NextLink>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
