"use client";

import { useId, type ReactNode } from "react";
import {
  saveProductPrice,
  saveShippingRate,
  setProductAvailable,
  setShippingAvailable,
  type PriceFormState,
} from "@/app/beheer/actions/prices";
import { formatEuro } from "@/lib/orders/admin-rules";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const button = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill px-5 text-sm font-semibold disabled:opacity-50";

function Feedback({ state }: { state: PriceFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

const toInput = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", ","));

/** Euro field + save, with a confirmation that shows the old and new amount. */
function PriceForm({
  action,
  hidden,
  label,
  cents,
  hint,
  describe,
}: {
  action: (prev: PriceFormState, form: FormData) => Promise<PriceFormState>;
  hidden: Record<string, string>;
  label: string;
  cents: number | null;
  hint: ReactNode;
  describe: (value: string) => string;
}) {
  const id = useId();
  const { state, pending, submit } = useFormAction(action);
  return (
    <form
      onSubmit={submit((data) => {
        const value = String(data.get("price") ?? "").trim();
        if (value === toInput(cents)) return null;
        return describe(value);
      })}
      className="flex flex-col gap-2"
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <span aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted">
            €
          </span>
          <input
            id={id}
            name="price"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={toInput(cents)}
            placeholder="leeg"
            aria-describedby={`${id}-hint`}
            className="min-h-11 w-44 rounded-card border border-line-strong bg-paper pr-3 pl-8 text-base tabular-nums outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
          />
        </div>
        <button type="submit" disabled={pending} className={cn(button, "border border-line-strong hover:border-ink")}>
          {pending ? "Bezig…" : "Opslaan"}
        </button>
      </div>
      <p id={`${id}-hint`} className="text-sm text-muted">
        {hint}
      </p>
      <Feedback state={state} />
    </form>
  );
}

function ToggleForm({
  action,
  hidden,
  on,
  onLabel,
  offLabel,
  confirmOff,
}: {
  action: (prev: PriceFormState, form: FormData) => Promise<PriceFormState>;
  hidden: Record<string, string>;
  on: boolean;
  onLabel: string;
  offLabel: string;
  confirmOff: string;
}) {
  const { state, pending, submit } = useFormAction(action);
  return (
    <form onSubmit={submit(on ? confirmOff : undefined)} className="flex flex-col items-start gap-1.5">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input type="hidden" name="active" value={String(!on)} />
      <button
        type="submit"
        disabled={pending}
        className={cn(button, on ? "border border-accent/40 text-accent-strong hover:border-accent" : "bg-accent text-paper hover:bg-accent-strong")}
      >
        {pending ? "Bezig…" : on ? offLabel : onLabel}
      </button>
      <Feedback state={state} />
    </form>
  );
}

const shown = (value: string) => (value === "" ? "leeg (nog niet vastgesteld)" : `€ ${value}`);

export function ProductPriceForm({ slug, name, cents }: { slug: string; name: string; cents: number | null }) {
  return (
    <PriceForm
      action={saveProductPrice}
      hidden={{ slug }}
      label={`Prijs ${name} (incl. btw)`}
      cents={cents}
      hint="Leeg laten = nog niet vastgesteld: de website toont dan €xxx.xx en het model kan niet worden besteld."
      describe={(v) =>
        `Prijs van ${name} wijzigen van ${cents === null ? "niet vastgesteld" : formatEuro(cents)} naar ${shown(v)}? Dit is direct zichtbaar op de website; bestaande bestellingen houden hun prijs.`
      }
    />
  );
}

export function ProductAvailability({ slug, name, active }: { slug: string; name: string; active: boolean }) {
  return (
    <ToggleForm
      action={setProductAvailable}
      hidden={{ slug }}
      on={active}
      onLabel="Online zetten"
      offLabel="Offline halen"
      confirmOff={`${name} offline halen? De pagina's, de configurator en bestellen voor dit model verdwijnen dan van de website.`}
    />
  );
}

export function ShippingPriceForm({ country, name, cents }: { country: string; name: string; cents: number | null }) {
  return (
    <PriceForm
      action={saveShippingRate}
      hidden={{ country }}
      label={`Verzendkosten ${name} (incl. btw)`}
      cents={cents}
      hint="0 = gratis. Leeg laten = nog niet vastgesteld: bestellen naar dit land kan dan niet."
      describe={(v) =>
        `Verzendkosten naar ${name} wijzigen naar ${v === "" ? "leeg (niet vastgesteld)" : /^0+([.,]0+)?$/.test(v) ? "gratis" : `€ ${v}`}?`
      }
    />
  );
}

export function ShippingAvailability({ country, name, active }: { country: string; name: string; active: boolean }) {
  return (
    <ToggleForm
      action={setShippingAvailable}
      hidden={{ country }}
      on={active}
      onLabel="Verzending aanzetten"
      offLabel="Verzending uitzetten"
      confirmOff={`Verzending naar ${name} uitzetten? Klanten kunnen dit land dan niet meer kiezen bij het afrekenen.`}
    />
  );
}
