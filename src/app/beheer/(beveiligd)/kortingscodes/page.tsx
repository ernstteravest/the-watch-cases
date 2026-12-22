import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/auth";
import { dayInput, describeDiscount } from "@/lib/admin/discount-form";
import { formatEuro } from "@/lib/orders/admin-rules";
import type { DiscountCodeRow } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { EditDiscountForm, NewDiscountForm, ToggleDiscountButton } from "@/components/beheer/discount-forms";

export const metadata: Metadata = { title: "Kortingscodes" };

type Stats = { uses: number; holding: number; discount_cents: number; revenue_cents: number };
const noStats: Stats = { uses: 0, holding: 0, discount_cents: 0, revenue_cents: 0 };
const day = (iso: string, end = false) =>
  new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(new Date(iso).getTime() - (end ? 1 : 0)),
  );

function status(c: DiscountCodeRow, s: Stats, now: number): { label: string; tone: "ok" | "muted" | "warn" } {
  if (!c.active) return { label: "Gepauzeerd", tone: "muted" };
  if (c.ends_at && new Date(c.ends_at).getTime() <= now) return { label: "Verlopen", tone: "muted" };
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return { label: `Geldig vanaf ${day(c.starts_at)}`, tone: "warn" };
  if (c.max_uses !== null && s.uses + s.holding >= c.max_uses) return { label: "Op", tone: "warn" };
  return { label: "Actief", tone: "ok" };
}

const tones = {
  ok: "bg-[#e3f1e6] text-[#1d5e2c]",
  muted: "bg-sand text-muted",
  warn: "bg-[#fbf0dc] text-[#7a4b06]",
};

/** The moment of this request (a server page renders once per request). */
const requestTime = () => Date.now();

const euroInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export default async function DiscountsPage() {
  const { db } = await requireAdmin("discounts.manage");
  const [{ data: codes, error }, { data: stats }] = await Promise.all([
    db.from("discount_codes").select("*").order("created_at", { ascending: false }),
    db.rpc("discount_code_stats"),
  ]);
  if (error) throw new Error(`Could not load discount codes: ${error.message}`);
  const byCode = new Map((stats ?? []).map((s) => [s.code_id, s]));
  const now = requestTime();
  const list = (codes ?? []) as DiscountCodeRow[];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Kortingscodes</h1>
        <p className="mt-2 max-w-3xl text-body">
          Klanten vullen de code in bij het afrekenen. Eén code per bestelling. Een code telt als gebruikt zodra de bestelling
          betaald is; een onbetaalde bestelling houdt haar plek 1 uur vast.
        </p>
      </div>

      <section aria-labelledby="new-code" className="rounded-card border border-line bg-paper p-5 sm:p-6">
        <details open={list.length === 0}>
          <summary className="cursor-pointer text-lg font-bold" id="new-code">
            Nieuwe kortingscode
          </summary>
          <div className="mt-4">
            <NewDiscountForm />
          </div>
        </details>
      </section>

      {list.length === 0 ? (
        <p className="text-body">Nog geen kortingscodes.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((c) => {
            const s = byCode.get(c.id) ?? noStats;
            const st = status(c, s, now);
            const limits = [
              c.starts_at && `vanaf ${day(c.starts_at)}`,
              c.ends_at && `t/m ${day(c.ends_at, true)}`,
              c.max_uses !== null && `max. ${c.max_uses}×`,
              c.once_per_customer && "1× per klant",
              c.min_subtotal_cents > 0 && `vanaf ${formatEuro(c.min_subtotal_cents)} besteld`,
            ].filter(Boolean);
            return (
              <li key={c.id} className="rounded-card border border-line bg-paper p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-lg font-bold break-all">{c.code}</span>
                      <span className={cn("rounded-pill px-2.5 py-0.5 text-xs font-semibold", tones[st.tone])}>{st.label}</span>
                    </p>
                    <p className="mt-1 text-[15px]">
                      {describeDiscount(c.kind, c.value, formatEuro)}
                      {limits.length > 0 && <span className="text-muted"> · {limits.join(" · ")}</span>}
                    </p>
                    {c.note && <p className="mt-1 text-sm text-muted">{c.note}</p>}
                  </div>
                  <ToggleDiscountButton id={c.id} active={c.active} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-muted">Gebruikt</dt>
                    <dd className="text-base font-semibold tabular-nums">
                      {s.uses}
                      {c.max_uses !== null && <span className="font-normal text-muted"> van {c.max_uses}</span>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Wacht op betaling</dt>
                    <dd className="text-base font-semibold tabular-nums">{s.holding}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Korting gegeven</dt>
                    <dd className="text-base font-semibold tabular-nums">{formatEuro(Number(s.discount_cents))}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Omzet met code</dt>
                    <dd className="text-base font-semibold tabular-nums">{formatEuro(Number(s.revenue_cents))}</dd>
                  </div>
                </dl>
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-semibold text-accent">Voorwaarden wijzigen</summary>
                  <div className="mt-4">
                    <EditDiscountForm
                      id={c.id}
                      values={{
                        minOrder: c.min_subtotal_cents > 0 ? euroInput(c.min_subtotal_cents) : "",
                        starts: dayInput(c.starts_at),
                        ends: dayInput(c.ends_at, true),
                        maxUses: c.max_uses === null ? "" : String(c.max_uses),
                        oncePerCustomer: c.once_per_customer,
                        note: c.note ?? "",
                      }}
                    />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
