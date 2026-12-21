import type { Metadata } from "next";
import NextLink from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { formatDateTime } from "@/lib/admin/audit-labels";
import { isOrderFilter, listOrders, orderCounts, orderFilters, ORDERS_PER_PAGE, type OrderFilter } from "@/lib/admin/orders";
import { formatEuro } from "@/lib/orders/admin-rules";
import { OrderStatusBadge } from "@/components/beheer/order-status";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bestellingen" };

export default async function OrdersPage({ searchParams }: PageProps<"/beheer/bestellingen">) {
  const { db } = await requireAdmin("orders.read");
  const params = await searchParams;
  const filter: OrderFilter = isOrderFilter(params.filter) ? params.filter : "todo";
  const search = typeof params.zoek === "string" ? params.zoek.slice(0, 100) : "";
  const page = Math.max(1, Math.min(1000, Number(params.pagina) || 1));

  const [{ rows, total }, counts] = await Promise.all([listOrders(db, filter, search, page), orderCounts(db)]);
  const pages = Math.max(1, Math.ceil(total / ORDERS_PER_PAGE));
  const link = (f: OrderFilter, p = 1) => {
    const q = new URLSearchParams({ filter: f });
    if (search) q.set("zoek", search);
    if (p > 1) q.set("pagina", String(p));
    return `/beheer/bestellingen?${q}`;
  };
  const badge = (f: OrderFilter) => (f === "todo" ? counts.todo : f === "logo" ? counts.logo : 0);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Bestellingen</h1>
        <p className="mt-2 max-w-2xl text-body">
          Nieuwe betaalde bestellingen staan onder “Te doen”. Bestellingen met een logo gaan pas in productie nadat het
          logo is goedgekeurd.
        </p>
      </div>

      <form role="search" action="/beheer/bestellingen" className="flex max-w-xl gap-2">
        <input type="hidden" name="filter" value={filter} />
        <label htmlFor="order-search" className="sr-only">
          Zoeken op bestelnummer, naam of e-mailadres
        </label>
        <input
          id="order-search"
          name="zoek"
          type="search"
          defaultValue={search}
          placeholder="Bestelnummer, naam of e-mailadres"
          className="min-h-11 flex-1 rounded-card border border-line-strong bg-paper px-3.5 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
        />
        <button type="submit" className="min-h-11 cursor-pointer rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink">
          Zoeken
        </button>
      </form>

      <nav aria-label="Filter" className="flex flex-wrap gap-2">
        {(Object.keys(orderFilters) as OrderFilter[]).map((f) => (
          <NextLink
            key={f}
            href={link(f)}
            prefetch={false}
            aria-current={f === filter ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 rounded-pill border px-4 text-sm font-semibold",
              f === filter ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink",
            )}
          >
            {orderFilters[f].label}
            {badge(f) > 0 && (
              <span className={cn("rounded-pill px-2 text-xs", f === filter ? "bg-paper text-ink" : "bg-accent text-paper")}>{badge(f)}</span>
            )}
          </NextLink>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-card border border-line bg-paper p-6 text-body">
          {search ? `Geen bestellingen gevonden voor “${search}”.` : "Geen bestellingen in deze lijst."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((o) => {
            const name = [o.customer?.first_name, o.customer?.last_name].filter(Boolean).join(" ");
            const logoWaiting = o.requires_logo_review && !o.logo_approved_at && o.status === "paid";
            return (
              <li key={o.id}>
                <NextLink
                  href={`/beheer/bestellingen/${o.id}`}
                  prefetch={false}
                  className="grid gap-x-6 gap-y-1 rounded-card border border-line bg-paper p-4 hover:border-ink sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center"
                >
                  <span className="flex flex-col">
                    <span className="font-semibold">{o.order_number}</span>
                    <span className="text-sm text-muted">{formatDateTime(o.created_at)}</span>
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{name || o.customer?.email || "Onbekende klant"}</span>
                    <span className="truncate text-sm text-muted">
                      {o.itemCount} {o.itemCount === 1 ? "box" : "boxen"} · {o.shipping_country}
                      {name && o.customer?.email ? ` · ${o.customer.email}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2 sm:justify-end">
                    {logoWaiting && (
                      <span className="rounded-pill bg-[#fbeee8] px-2.5 py-0.5 text-xs font-semibold text-accent-strong">Logo controleren</span>
                    )}
                    <OrderStatusBadge status={o.status} />
                    <span className="min-w-24 text-right font-semibold tabular-nums">{formatEuro(o.total_cents)}</span>
                  </span>
                </NextLink>
              </li>
            );
          })}
        </ul>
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
