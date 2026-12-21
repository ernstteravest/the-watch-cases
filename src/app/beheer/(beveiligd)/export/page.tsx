import type { Metadata } from "next";
import { can, requireAdmin } from "@/lib/admin/auth";
import { exportPresets, isExportPreset, presetRange, type ExportPreset } from "@/lib/admin/export-period";
import type { Permission } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Export" };

const exports: { kind: string; title: string; text: string; permission: Permission }[] = [
  { kind: "facturen", title: "Facturen en creditnota's", text: "Per factuur: nummer, datum, klant, btw-tarief, bedrag excl. btw, btw en incl. btw. Voor de btw-aangifte.", permission: "orders.read" },
  { kind: "betalingen", title: "Betalingen en terugbetalingen", text: "Alle betalingen via Stripe, met methode, status en kenmerk. Om af te stemmen met de bank.", permission: "orders.read" },
  { kind: "bestellingen", title: "Bestellingen", text: "Per bestelling: status, land, bedragen en factuurnummer. Zonder adressen of contactgegevens.", permission: "orders.read" },
  { kind: "klanten", title: "Klanten", text: "Naam, e-mail en telefoon van klanten die in de periode voor het eerst bestelden. Bevat persoonsgegevens: deel het bestand niet zomaar.", permission: "customers.export" },
];

const day = (d: Date) => new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric" }).format(d);

export default async function ExportPage({ searchParams }: PageProps<"/beheer/export">) {
  const { admin } = await requireAdmin();
  const allowed = exports.filter((e) => can(admin, e.permission));
  if (allowed.length === 0) return <p className="text-body">U heeft geen toegang tot exports.</p>;
  const params = await searchParams;
  const preset: ExportPreset = isExportPreset(params.periode) ? params.periode : "vorigkwartaal";
  const range = presetRange(preset);
  const last = new Date(range.to.getTime() - 1);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Export</h1>
        <p className="mt-2 max-w-3xl text-body">
          CSV-bestanden voor de boekhouding. Ze openen direct in Excel of Numbers (puntkomma&apos;s, bedragen met een komma).
          Elke download komt in het logboek.
        </p>
      </div>

      <section aria-labelledby="period-title" className="flex flex-col gap-3">
        <h2 id="period-title" className="text-lg font-bold">Periode</h2>
        <nav aria-label="Periode" className="flex flex-wrap gap-2">
          {(Object.keys(exportPresets) as ExportPreset[]).map((p) => (
            <a
              key={p}
              href={`/beheer/export?periode=${p}`}
              aria-current={p === preset ? "true" : undefined}
              className={cn("inline-flex min-h-11 items-center rounded-pill border px-4 text-sm font-semibold", p === preset ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink")}
            >
              {exportPresets[p]}
            </a>
          ))}
        </nav>
        <p className="text-sm text-body">
          {day(range.from)} t/m {day(last)}
        </p>
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-accent">Andere periode kiezen</summary>
          <form action="/beheer/export/facturen" method="get" className="mt-3 flex flex-wrap items-end gap-3" id="custom">
            <label className="flex flex-col gap-1">
              <span>Van</span>
              <input type="date" name="van" required className="min-h-11 rounded-card border border-line-strong bg-paper px-3" />
            </label>
            <label className="flex flex-col gap-1">
              <span>Tot en met</span>
              <input type="date" name="tot" required className="min-h-11 rounded-card border border-line-strong bg-paper px-3" />
            </label>
            {allowed.map((e) => (
              <button key={e.kind} type="submit" formAction={`/beheer/export/${e.kind}`} className="min-h-11 cursor-pointer rounded-pill border border-line-strong px-4 font-semibold hover:border-ink">
                {e.title}
              </button>
            ))}
          </form>
        </details>
      </section>

      <ul className="grid gap-3 md:grid-cols-2">
        {allowed.map((e) => (
          <li key={e.kind} className="flex flex-col gap-3 rounded-card border border-line bg-paper p-5 sm:p-6">
            <h2 className="text-lg font-bold">{e.title}</h2>
            <p className="flex-1 text-sm text-body">{e.text}</p>
            <div>
              <a
                href={`/beheer/export/${e.kind}?periode=${preset}`}
                download
                className="inline-flex min-h-11 items-center rounded-pill bg-accent px-5 text-sm font-semibold text-paper hover:bg-accent-strong"
              >
                Download CSV · {exportPresets[preset].toLowerCase()}
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
