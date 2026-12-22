import type { Metadata } from "next";
import NextLink from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { formatDateTime } from "@/lib/admin/audit-labels";
import { CUSTOMERS_PER_PAGE, listCustomers } from "@/lib/admin/customers";
import { formatEuro } from "@/lib/orders/admin-rules";

export const metadata: Metadata = { title: "Klanten" };

const date = (iso: string | null) => (iso ? formatDateTime(iso).replace(/,.*$/, "") : "—");

export default async function CustomersPage({ searchParams }: PageProps<"/beheer/klanten">) {
  const { db } = await requireAdmin("customers.read");
  const params = await searchParams;
  const search = typeof params.zoek === "string" ? params.zoek.slice(0, 100) : "";
  const page = Math.max(1, Math.min(1000, Number(params.pagina) || 1));
  const { rows, total } = await listCustomers(db, search, page);
  const pages = Math.max(1, Math.ceil(total / CUSTOMERS_PER_PAGE));
  const link = (p: number) => `/beheer/klanten?${new URLSearchParams({ ...(search ? { zoek: search } : {}), ...(p > 1 ? { pagina: String(p) } : {}) })}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Klanten</h1>
        <p className="mt-2 max-w-2xl text-body">
          Iedereen die een bestelling plaatste. Per klant ziet u de bestellingen en privacyverzoeken, en kunt u de gegevens
          downloaden of verwijderen (AVG).
        </p>
      </div>

      <form role="search" action="/beheer/klanten" className="flex max-w-xl gap-2">
        <label htmlFor="customer-search" className="sr-only">Zoeken op naam of e-mailadres</label>
        <input id="customer-search" name="zoek" type="search" defaultValue={search} placeholder="Naam of e-mailadres"
          className="min-h-11 flex-1 rounded-card border border-line-strong bg-paper px-3.5 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25" />
        <button type="submit" className="min-h-11 cursor-pointer rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink">Zoeken</button>
      </form>

      {rows.length === 0 ? (
        <p className="text-body">{search ? `Geen klanten gevonden met “${search}”.` : "Nog geen klanten."}</p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-line bg-paper">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Klant</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Bestellingen</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Besteed</th>
                <th scope="col" className="px-4 py-3 font-semibold">Laatste bestelling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((c) => {
                const name = [c.first_name, c.last_name].filter(Boolean).join(" ");
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <NextLink href={`/beheer/klanten/${c.id}`} prefetch={false} className="font-semibold text-accent hover:underline">
                        {c.anonymized_at ? "Geanonimiseerde klant" : name || c.email}
                      </NextLink>
                      {!c.anonymized_at && name && <span className="block text-sm break-all text-muted">{c.email}</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.orders}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatEuro(c.paidCents)}</td>
                    <td className="px-4 py-3">{date(c.lastOrderAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pagina's" className="flex items-center gap-3 text-sm">
          {page > 1 && <NextLink href={link(page - 1)} prefetch={false} className="font-semibold text-accent hover:underline">← Vorige</NextLink>}
          <span className="text-muted">Pagina {page} van {pages}</span>
          {page < pages && <NextLink href={link(page + 1)} prefetch={false} className="font-semibold text-accent hover:underline">Volgende →</NextLink>}
        </nav>
      )}
    </div>
  );
}
