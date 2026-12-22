"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createDiscount, setDiscountActive, updateDiscount, type DiscountFormState } from "@/app/beheer/actions/discounts";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const input =
  "min-h-11 w-full rounded-card border border-line-strong bg-paper px-3 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25";
const primary = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill bg-accent px-6 text-sm font-semibold text-paper hover:bg-accent-strong disabled:opacity-50";
const secondary = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink disabled:opacity-50";

function Field({ name, label, hint, error, children }: { name: string; label: string; hint?: string; error?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-field={name}>
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      {children(id, describedBy)}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-accent-strong">{error}</p>}
    </div>
  );
}

function Feedback({ state }: { state: DiscountFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

export type LimitValues = { minOrder: string; starts: string; ends: string; maxUses: string; oncePerCustomer: boolean; note: string };
const emptyLimits: LimitValues = { minOrder: "", starts: "", ends: "", maxUses: "", oncePerCustomer: false, note: "" };

function LimitFields({ v, f }: { v: LimitValues; f: Record<string, string> }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="starts" label="Geldig vanaf (optioneel)" error={f.starts}>
          {(id, d) => <input id={id} type="date" name="starts" defaultValue={v.starts} aria-invalid={!!f.starts} aria-describedby={d} className={input} />}
        </Field>
        <Field name="ends" label="Geldig tot en met (optioneel)" error={f.ends}>
          {(id, d) => <input id={id} type="date" name="ends" defaultValue={v.ends} aria-invalid={!!f.ends} aria-describedby={d} className={input} />}
        </Field>
        <Field name="max_uses" label="Maximaal aantal keer (optioneel)" hint="Leeg = onbeperkt." error={f.max_uses}>
          {(id, d) => <input id={id} name="max_uses" inputMode="numeric" defaultValue={v.maxUses} autoComplete="off" aria-invalid={!!f.max_uses} aria-describedby={d} className={input} />}
        </Field>
        <Field name="min_order" label="Minimaal bestelbedrag (optioneel)" hint="Producten, zonder verzendkosten." error={f.min_order}>
          {(id, d) => <input id={id} name="min_order" inputMode="decimal" defaultValue={v.minOrder} placeholder="Bijv. 100,00" autoComplete="off" aria-invalid={!!f.min_order} aria-describedby={d} className={input} />}
        </Field>
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input type="checkbox" name="once_per_customer" defaultChecked={v.oncePerCustomer} className="mt-0.5 size-4 accent-accent" />
        <span>
          <span className="font-semibold">Eén keer per klant</span>
          <span className="block text-muted">Herkend aan het e-mailadres.</span>
        </span>
      </label>
      <Field name="note" label="Interne notitie (optioneel)" hint="Alleen zichtbaar in /beheer, bijv. waar de code voor is." error={f.note}>
        {(id, d) => <input id={id} name="note" maxLength={300} defaultValue={v.note} autoComplete="off" aria-describedby={d} className={input} />}
      </Field>
    </>
  );
}

export function NewDiscountForm() {
  const { state, pending, submit } = useFormAction(createDiscount);
  const [kind, setKind] = useState<"percent" | "amount" | "free_shipping">("percent");
  const formRef = useRef<HTMLFormElement>(null);
  // After a code is created, start the next one from an empty form.
  useEffect(() => {
    if (state.message) formRef.current?.reset();
  }, [state]);
  const f = state.fields ?? {};
  return (
    <form ref={formRef} onSubmit={submit()} onReset={() => setKind("percent")} className="flex flex-col gap-4">
      <Field name="code" label="Code" hint="Wat de klant intypt. Letters, cijfers en streepjes; hoofdletters maken niet uit." error={f.code}>
        {(id, d) => (
          <input id={id} name="code" required maxLength={30} autoComplete="off" spellCheck={false} placeholder="Bijv. WELKOM10"
            aria-invalid={!!f.code} aria-describedby={d} className={cn(input, "uppercase sm:max-w-xs")} />
        )}
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-semibold">Soort korting</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
          {([["percent", "Percentage"], ["amount", "Vast bedrag"], ["free_shipping", "Gratis verzending"]] as const).map(([k, label]) => (
            <label key={k} className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="radio" name="kind" value={k} defaultChecked={k === "percent"} onChange={() => setKind(k)} className="size-4 accent-accent" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {kind === "percent" && (
        <Field name="percent" label="Percentage" hint="Van de producten; verzendkosten blijven gelijk." error={f.percent}>
          {(id, d) => (
            <div className="flex items-center gap-2">
              <input id={id} name="percent" inputMode="numeric" required autoComplete="off" placeholder="10" aria-invalid={!!f.percent} aria-describedby={d} className={cn(input, "max-w-28")} />
              <span aria-hidden>%</span>
            </div>
          )}
        </Field>
      )}
      {kind === "amount" && (
        <Field name="amount" label="Bedrag" hint="Van de producten, inclusief btw. Nooit meer dan het bestelbedrag." error={f.amount}>
          {(id, d) => <input id={id} name="amount" inputMode="decimal" required autoComplete="off" placeholder="25,00" aria-invalid={!!f.amount} aria-describedby={d} className={cn(input, "max-w-40")} />}
        </Field>
      )}
      <LimitFields v={emptyLimits} f={f} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={primary}>{pending ? "Bezig…" : "Kortingscode aanmaken"}</button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function EditDiscountForm({ id, values }: { id: string; values: LimitValues }) {
  const { state, pending, submit } = useFormAction(updateDiscount);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-4">
      <input type="hidden" name="id" value={id} />
      <LimitFields v={values} f={state.fields ?? {}} />
      <p className="text-xs text-muted">De code, het soort en de hoogte van de korting liggen vast. Wilt u die anders? Maak een nieuwe code en pauzeer deze.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={secondary}>{pending ? "Bezig…" : "Wijzigingen opslaan"}</button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function ToggleDiscountButton({ id, active }: { id: string; active: boolean }) {
  const { state, pending, submit } = useFormAction(setDiscountActive);
  return (
    <form onSubmit={submit()} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      <button type="submit" disabled={pending} className={secondary}>{pending ? "Bezig…" : active ? "Pauzeren" : "Weer activeren"}</button>
      <Feedback state={state} />
    </form>
  );
}
