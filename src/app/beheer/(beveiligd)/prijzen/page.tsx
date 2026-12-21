import type { Metadata } from "next";
import { isProductEnabled } from "@/catalog/availability";
import { requireAdmin } from "@/lib/admin/auth";
import { formatDateTime } from "@/lib/admin/audit-labels";
import { formatEuro } from "@/lib/orders/admin-rules";
import { ProductAvailability, ProductPriceForm, ShippingAvailability, ShippingPriceForm } from "@/components/beheer/price-forms";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Prijzen" };

const countryNames: Record<string, string> = { NL: "Nederland", BE: "België", DE: "Duitsland" };
const countryOrder = ["NL", "BE", "DE"];

function Badge({ on, children }: { on: boolean; children: string }) {
  return (
    <span
      className={cn(
        "rounded-pill px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        on ? "bg-[#e7f0ea] text-[#1f5a35]" : "bg-sand text-muted",
      )}
    >
      {children}
    </span>
  );
}

export default async function PricesPage() {
  // Read with the administrator's own rights: products.manage also shows offline models.
  const { db } = await requireAdmin("products.manage");
  const [{ data: products }, { data: rates }] = await Promise.all([
    db.from("products").select("slug, name, capacity, price_from_cents, active, updated_at").order("sort_order"),
    db.from("shipping_rates").select("country, price_cents, active, updated_at"),
  ]);
  const shipping = [...(rates ?? [])].sort((a, b) => countryOrder.indexOf(a.country) - countryOrder.indexOf(b.country));

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-bold">Prijzen en beschikbaarheid</h1>
        <p className="mt-2 max-w-2xl text-body">
          Alle bedragen zijn inclusief btw. Wijzigingen staan direct op de website. Bestellingen die al geplaatst zijn
          houden altijd de prijs waarvoor ze besteld zijn.
        </p>
      </div>

      <section aria-labelledby="models-title" className="flex flex-col gap-3">
        <h2 id="models-title" className="text-lg font-bold">
          Modellen
        </h2>
        <ul className="flex flex-col gap-3">
          {(products ?? []).map((p) => {
            const codeOff = !isProductEnabled(p.slug);
            const online = p.active && !codeOff;
            return (
              <li key={p.slug} className="grid gap-5 rounded-card border border-line bg-paper p-5 sm:p-6 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,14rem)]">
                <div className="flex flex-col gap-1.5">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-bold">{p.name}</span>
                    <Badge on={online}>{online ? "Online" : "Offline"}</Badge>
                  </p>
                  <p className="text-sm text-body">Voor {p.capacity} horloges</p>
                  <p className="text-sm text-body">
                    Nu: <strong>{p.price_from_cents === null ? "nog niet vastgesteld" : formatEuro(p.price_from_cents)}</strong>
                  </p>
                  <p className="text-xs text-muted">Gewijzigd {formatDateTime(p.updated_at)}</p>
                </div>
                <ProductPriceForm slug={p.slug} name={p.name} cents={p.price_from_cents} />
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-semibold">Beschikbaarheid</p>
                  {codeOff ? (
                    <p className="text-sm text-body">
                      Dit model staat uit in de websitecode. Aanzetten gaat via de ontwikkelaar, omdat er ook pagina’s,
                      foto’s en teksten mee verschijnen. De prijs kunt u alvast instellen.
                    </p>
                  ) : (
                    <ProductAvailability slug={p.slug} name={p.name} active={p.active} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="shipping-title" className="flex flex-col gap-3">
        <h2 id="shipping-title" className="text-lg font-bold">
          Verzending
        </h2>
        <p className="max-w-2xl text-sm text-body">
          Let op: de tekst bij het afrekenen zegt nu “Gratis in Nederland”. Wijzigt u de verzendkosten voor Nederland,
          pas die tekst dan ook aan (dat kan straks onder Teksten).
        </p>
        <ul className="flex flex-col gap-3">
          {shipping.map((r) => (
            <li key={r.country} className="grid gap-5 rounded-card border border-line bg-paper p-5 sm:p-6 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,14rem)]">
              <div className="flex flex-col gap-1.5">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold">{countryNames[r.country] ?? r.country}</span>
                  <Badge on={r.active && r.price_cents !== null}>
                    {!r.active ? "Uit" : r.price_cents === null ? "Nog geen prijs" : "Aan"}
                  </Badge>
                </p>
                <p className="text-sm text-body">
                  Nu: <strong>{r.price_cents === null ? "nog niet vastgesteld" : r.price_cents === 0 ? "gratis" : formatEuro(r.price_cents)}</strong>
                </p>
                <p className="text-xs text-muted">Gewijzigd {formatDateTime(r.updated_at)}</p>
              </div>
              <ShippingPriceForm country={r.country} name={countryNames[r.country] ?? r.country} cents={r.price_cents} />
              <div className="flex flex-col gap-2">
                <p className="text-sm font-semibold">Beschikbaarheid</p>
                <ShippingAvailability country={r.country} name={countryNames[r.country] ?? r.country} active={r.active} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
