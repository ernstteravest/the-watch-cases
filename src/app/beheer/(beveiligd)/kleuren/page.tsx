import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/auth";
import type { ConfiguratorColorRow } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { ColorForm, DefaultButton, Swatch } from "@/components/beheer/color-forms";

export const metadata: Metadata = { title: "Kleuren" };

function Badge({ children, tone }: { children: string; tone: "ok" | "muted" | "accent" }) {
  return (
    <span
      className={cn(
        "rounded-pill px-2.5 py-0.5 text-xs font-semibold",
        tone === "ok" && "bg-[#e3f1e6] text-[#1d5e2c]",
        tone === "muted" && "bg-sand text-muted",
        tone === "accent" && "bg-ink text-paper",
      )}
    >
      {children}
    </span>
  );
}

export default async function ColorsPage() {
  const { db } = await requireAdmin("products.manage");
  const { data, error } = await db.from("configurator_colors").select("*").order("sort_order").order("id");
  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-bold">Kleuren</h1>
        <p role="alert" className="max-w-2xl text-body">
          De kleuren konden niet worden geladen. Is <code>20261229100000_configurator_colors.sql</code> al uitgevoerd in Supabase?
          Tot die tijd gebruikt de configurator de ingebouwde kleuren.
        </p>
      </div>
    );
  }
  const colors = (data ?? []) as ConfiguratorColorRow[];
  const side = (key: "exterior" | "interior") => colors.filter((c) => c.active && c[key]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Kleuren</h1>
        <p className="mt-2 max-w-3xl text-body">
          De leerkleuren die klanten in de configurator kiezen voor de buitenkant en de binnenkant. De kleine leren onderdelen
          (lipje, kussens, ritstrekker) volgen die keuze vanzelf. Wijzigingen staan direct online. Kleuren worden nooit
          verwijderd: zet een kleur uit als het leer op is.
        </p>
        <p className="mt-2 text-sm text-muted">
          Nu te kiezen: {side("exterior").length} voor de buitenkant, {side("interior").length} voor de binnenkant. De
          productfoto&apos;s op de rest van de website veranderen niet mee.
        </p>
      </div>

      <section aria-labelledby="new-color" className="rounded-card border border-line bg-paper p-5 sm:p-6">
        <details>
          <summary id="new-color" className="cursor-pointer text-lg font-bold">Nieuwe kleur</summary>
          <div className="mt-4"><ColorForm mode="new" /></div>
        </details>
      </section>

      <ul className="flex flex-col gap-3">
        {colors.map((c) => (
          <li key={c.id} className={cn("rounded-card border border-line bg-paper p-5 sm:p-6", !c.active && "opacity-80")}>
            <div className="flex flex-wrap items-start gap-4">
              <Swatch hex={c.hex} stitch={c.stitch} />
              {c.suede_hex && <Swatch hex={c.suede_hex} stitch={c.stitch} size="sm" label="Suède" />}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold">{c.name_nl}</span>
                  {c.name_en !== c.name_nl && <span className="text-sm text-muted">({c.name_en})</span>}
                  {!c.active ? (
                    <Badge tone="muted">Uit</Badge>
                  ) : (
                    <>
                      {c.exterior && <Badge tone={c.default_exterior ? "accent" : "ok"}>{c.default_exterior ? "Standaard buitenkant" : "Buitenkant"}</Badge>}
                      {c.interior && <Badge tone={c.default_interior ? "accent" : "ok"}>{c.default_interior ? "Standaard binnenkant" : "Binnenkant"}</Badge>}
                      {!c.exterior && !c.interior && <Badge tone="muted">Nergens aangeboden</Badge>}
                    </>
                  )}
                </p>
                <p className="mt-1 font-mono text-xs text-muted">{c.hex} · stiksel {c.stitch} · volgorde {c.sort_order}</p>
                {c.active && (
                  <div className="mt-1 flex flex-wrap gap-x-5">
                    {c.exterior && !c.default_exterior && <DefaultButton id={c.id} side="exterior">Standaard voor buitenkant</DefaultButton>}
                    {c.interior && !c.default_interior && <DefaultButton id={c.id} side="interior">Standaard voor binnenkant</DefaultButton>}
                  </div>
                )}
              </div>
            </div>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-semibold text-accent">Wijzigen</summary>
              <div className="mt-4">
                <ColorForm mode="edit" values={c} />
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
