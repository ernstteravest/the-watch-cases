import type { Metadata } from "next";
import NextLink from "next/link";
import type { ReactNode } from "react";
import { can, requireAdmin } from "@/lib/admin/auth";
import { colorNames, label, loadDashboard, type Designs, type Sales, type Traffic } from "@/lib/admin/dashboard";
import { change, isPeriodKey, periods, toWeeks, type PeriodKey } from "@/lib/admin/dashboard-period";
import { formatEuro } from "@/lib/orders/admin-rules";
import { ColumnChart, formatDay, RankList, StatTile } from "@/components/beheer/charts";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Overzicht" };

const permissionLabels: Record<string, string> = {
  "dashboard.view": "Dashboard bekijken",
  "orders.read": "Bestellingen bekijken",
  "orders.manage": "Bestellingen bijwerken",
  "orders.refund": "Terugbetalingen doen",
  "customers.read": "Klanten bekijken",
  "customers.manage": "Klanten bijwerken",
  "customers.export": "Klantgegevens exporteren",
  "customers.delete": "Klantgegevens wissen",
  "products.manage": "Producten en prijzen beheren",
  "content.edit": "Website-inhoud bewerken",
  "content.publish": "Website-inhoud publiceren",
  "media.manage": "Mediabibliotheek beheren",
  "analytics.view": "Statistieken bekijken",
  "settings.read": "Instellingen bekijken",
  "settings.manage": "Instellingen wijzigen",
  "users.manage": "Beheerders beheren",
  "audit.read": "Logboek bekijken",
};

const count = (n: number) => n.toLocaleString("nl-NL");
const euroShort = (cents: number) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(cents / 100);
const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toLocaleString("nl-NL", { maximumFractionDigits: 1 })}%` : "—");

function Panel({ title, children, intro }: { title: string; children: ReactNode; intro?: ReactNode }) {
  return (
    <section className="flex flex-col gap-5 rounded-card border border-line bg-paper p-5 sm:p-6">
      <div>
        <h2 className="text-lg font-bold">{title}</h2>
        {intro && <p className="mt-1 text-sm text-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

const Failed = () => <p className="text-sm text-accent-strong">Deze cijfers konden niet worden geladen. Vernieuw de pagina.</p>;

/** Long periods: weekly bars instead of 365 thin ones. */
function series<T extends { day: string }>(rows: T[], days: number, sum: (rows: T[]) => Omit<T, "day">) {
  return days > 90 ? { rows: toWeeks(rows, sum), unit: "per week" } : { rows, unit: "per dag" };
}

function SalesPanel({ sales, days }: { sales: Sales; days: number }) {
  const s = series(sales.by_day, days, (r) => ({
    orders: r.reduce((a, b) => a + b.orders, 0),
    revenue_cents: r.reduce((a, b) => a + b.revenue_cents, 0),
  }));
  return (
    <Panel title="Verkoop" intro="Betaalde bestellingen, op betaaldatum. Bedragen inclusief btw.">
      <ColumnChart
        title="Omzet"
        unit={s.unit}
        format={euroShort}
        points={s.rows.map((d) => ({ day: d.day, value: d.revenue_cents, label: days > 90 ? `Week van ${formatDay(d.day)}` : undefined }))}
      />
      <p className="text-sm text-body">
        {count(sales.boxes)} {sales.boxes === 1 ? "box" : "boxen"} verkocht
        {sales.refunded_cents > 0 ? ` · ${formatEuro(sales.refunded_cents)} terugbetaald in deze periode` : ""}.
      </p>
    </Panel>
  );
}

function TrafficPanel({ traffic, days }: { traffic: Traffic; days: number }) {
  const s = series(traffic.by_day, days, (r) => ({
    visitors: r.reduce((a, b) => a + b.visitors, 0),
    page_views: r.reduce((a, b) => a + b.page_views, 0),
  }));
  const f = traffic.funnel;
  const top = traffic.top;
  return (
    <Panel
      title="Bezoekers"
      intro="Zonder cookies geteld: één bezoeker per dag per apparaat. Robots en beheer tellen niet mee."
    >
      <ColumnChart
        title="Bezoekers"
        unit={s.unit}
        format={count}
        points={s.rows.map((d) => ({ day: d.day, value: d.visitors, label: days > 90 ? `Week van ${formatDay(d.day)}` : undefined }))}
      />
      <RankList
        title="Van bezoek naar bestelling"
        total={f.visitors}
        items={[
          { label: "Bezoekers", n: f.visitors },
          { label: "Configurator geopend", n: f.configurator },
          { label: "In winkelmand gelegd", n: f.cart },
          { label: "Afrekenen gestart", n: f.checkout },
          { label: "Betaald", n: f.paid },
        ]}
      />
      <div className="grid gap-6 md:grid-cols-2">
        <RankList title="Meest bekeken pagina’s" items={(top.pages ?? []).map((i) => ({ ...i, label: label.page(i.label) }))} />
        <RankList title="Waar bezoekers vandaan komen" items={(top.sources ?? []).map((i) => ({ ...i, label: label.source(i.label) }))} total={traffic.visitors} />
        <RankList title="Apparaat" items={(top.devices ?? []).map((i) => ({ ...i, label: label.device(i.label) }))} total={traffic.visitors} />
        <RankList title="Land" items={(top.countries ?? []).map((i) => ({ ...i, label: label.country(i.label) }))} total={traffic.visitors} />
        {(top.campaigns?.length ?? 0) > 0 && <RankList title="Campagnes (utm_campaign)" items={top.campaigns ?? []} />}
      </div>
    </Panel>
  );
}

async function DesignsPanel({ designs }: { designs: Designs }) {
  const top = designs.top;
  const color = await colorNames();
  return (
    <Panel
      title="Populaire ontwerpen"
      intro={
        designs.boxes > 0
          ? `${count(designs.boxes)} ${designs.boxes === 1 ? "box" : "boxen"} · ${pct(designs.engraved, designs.boxes)} met gravering · ${pct(designs.with_logo, designs.boxes)} met logo`
          : "Uit betaalde bestellingen in deze periode."
      }
    >
      <div className="grid gap-6 md:grid-cols-2">
        <RankList title="Modellen" items={top.models ?? []} total={designs.boxes} empty="Nog geen verkochte boxen in deze periode." />
        <RankList title="Combinaties" items={(top.combinations ?? []).map((i) => ({ ...i, label: label.combination(i.label, color) }))} total={designs.boxes} empty="—" />
        <RankList title="Kleur buitenkant" items={(top.exteriors ?? []).map((i) => ({ ...i, label: color(i.label) }))} total={designs.boxes} empty="—" />
        <RankList title="Kleur binnenkant" items={(top.interiors ?? []).map((i) => ({ ...i, label: color(i.label) }))} total={designs.boxes} empty="—" />
        {(top.logos?.length ?? 0) > 0 && (
          <RankList title="Logo" items={(top.logos ?? []).map((i) => ({ ...i, label: label.logo(i.label) }))} total={designs.boxes} />
        )}
      </div>
    </Panel>
  );
}

export default async function Dashboard({ searchParams }: PageProps<"/beheer">) {
  const { admin, db } = await requireAdmin("dashboard.view");
  const params = await searchParams;
  const period: PeriodKey = isPeriodKey(params.periode) ? params.periode : "30";
  const days = periods[period].days;
  const rights = { sales: can(admin, "orders.read"), traffic: can(admin, "analytics.view") };
  const { sales, traffic, designs } = await loadDashboard(db, period, rights);

  const salesData = sales?.ok ? sales.data : null;
  const trafficData = traffic?.ok ? traffic.data : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Overzicht</h1>
          <p className="mt-1 text-body">Welkom, {admin.name}.</p>
        </div>
        <nav aria-label="Periode" className="flex flex-wrap gap-2">
          {(Object.keys(periods) as PeriodKey[]).map((p) => (
            <NextLink
              key={p}
              href={`/beheer?periode=${p}`}
              prefetch={false}
              aria-current={p === period ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center rounded-pill border px-4 text-sm font-semibold",
                p === period ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink",
              )}
            >
              {periods[p].label}
            </NextLink>
          ))}
        </nav>
      </div>

      {(salesData || trafficData) && (
        <div className={cn("grid grid-cols-2 gap-3", salesData && trafficData ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
          {salesData && (
            <>
              <StatTile label="Omzet" value={formatEuro(salesData.revenue_cents)} change={change(salesData.revenue_cents, salesData.previous_revenue_cents)} />
              <StatTile label="Bestellingen" value={count(salesData.orders)} change={change(salesData.orders, salesData.previous_orders)} />
              <StatTile
                label="Gemiddelde bestelling"
                value={salesData.orders > 0 ? formatEuro(Math.round(salesData.revenue_cents / salesData.orders)) : "—"}
              />
            </>
          )}
          {trafficData && (
            <StatTile label="Bezoekers" value={count(trafficData.visitors)} change={change(trafficData.visitors, trafficData.previous_visitors)} />
          )}
          {salesData && trafficData && (
            <StatTile label="Conversie" value={pct(salesData.orders, trafficData.visitors)} note="Betaalde bestellingen per bezoeker" />
          )}
        </div>
      )}

      {sales && (sales.ok ? <SalesPanel sales={sales.data} days={days} /> : <Panel title="Verkoop"><Failed /></Panel>)}
      {traffic && (traffic.ok ? <TrafficPanel traffic={traffic.data} days={days} /> : <Panel title="Bezoekers"><Failed /></Panel>)}
      {designs && (designs.ok ? <DesignsPanel designs={designs.data} /> : <Panel title="Populaire ontwerpen"><Failed /></Panel>)}

      {!rights.sales && !rights.traffic && (
        <p className="rounded-card border border-line bg-paper p-6 text-body">Met uw rol zijn er geen cijfers om te tonen.</p>
      )}

      <details className="rounded-card border border-line bg-paper p-5 text-[15px] text-body">
        <summary className="cursor-pointer font-semibold text-ink">Uw rechten als {admin.roleName}</summary>
        <ul className="mt-3 grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
          {[...admin.permissions].sort().map((p) => (
            <li key={p}>✓ {permissionLabels[p] ?? p}</li>
          ))}
        </ul>
        <p className="mt-4">
          Wachtwoord wijzigen, inlogactiviteit en overal uitloggen vindt u onder{" "}
          <NextLink href="/beheer/account" prefetch={false} className="font-semibold text-accent underline-offset-4 hover:underline">
            Mijn account
          </NextLink>
          .
        </p>
      </details>
    </div>
  );
}
