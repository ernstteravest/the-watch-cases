"use client";

import { useId, type ReactNode } from "react";
import { saveBusiness, saveInvoicing, type SettingsFormState } from "@/app/beheer/actions/settings";
import type { BusinessSettings, InvoicingSettings } from "@/lib/invoices/settings-schema";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const input =
  "min-h-11 w-full rounded-card border border-line-strong bg-paper px-3 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25 disabled:bg-sand disabled:text-muted";
const button = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill bg-accent px-6 text-sm font-semibold text-paper hover:bg-accent-strong disabled:opacity-50";

function Field({
  name, label, hint, error, children,
}: { name: string; label: string; hint?: string; error?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5" data-field={name}>
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      {children(id, describedBy)}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-accent-strong">{error}</p>}
    </div>
  );
}

function Feedback({ state }: { state: SettingsFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

export function BusinessForm({ value, editable }: { value: BusinessSettings | null; editable: boolean }) {
  const { state, pending, submit } = useFormAction(saveBusiness);
  const f = state.fields ?? {};
  const text = (name: keyof BusinessSettings, label: string, o: { hint?: string; autoComplete?: string; placeholder?: string } = {}) => (
    <Field name={name} label={label} hint={o.hint} error={f[name]}>
      {(id, d) => (
        <input id={id} name={name} defaultValue={(value?.[name] as string | undefined) ?? ""} disabled={!editable}
          autoComplete={o.autoComplete ?? "off"} placeholder={o.placeholder} aria-invalid={!!f[name]} aria-describedby={d} className={input} />
      )}
    </Field>
  );
  return (
    <form onSubmit={submit()} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {text("legal_name", "Officiële bedrijfsnaam", { hint: "Zoals ingeschreven bij de KvK." })}
        {text("trade_name", "Handelsnaam (optioneel)", { hint: "Als die anders is, bijv. The Watch Cases Amsterdam." })}
        {text("street", "Straat en huisnummer")}
        <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-3">
          {text("postal_code", "Postcode")}
          {text("city", "Plaats")}
        </div>
        <Field name="country" label="Land" error={f.country}>
          {(id) => (
            <select id={id} name="country" defaultValue={value?.country ?? "NL"} disabled={!editable} className={input}>
              <option value="NL">Nederland</option>
              <option value="BE">België</option>
              <option value="DE">Duitsland</option>
            </select>
          )}
        </Field>
        {text("kvk", "KvK-nummer", { placeholder: "12345678" })}
        {text("vat_id", "Btw-identificatienummer", { hint: "Niet het omzetbelastingnummer: het nummer dat met NL begint en op facturen hoort.", placeholder: "NL123456789B01" })}
        {text("iban", "IBAN (optioneel)", { hint: "Alleen als u het op facturen wilt tonen." })}
        {text("email", "E-mailadres op facturen", { autoComplete: "email" })}
        {text("phone", "Telefoonnummer (optioneel)")}
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={button}>{pending ? "Bezig…" : "Opslaan"}</button>
          <Feedback state={state} />
        </div>
      )}
    </form>
  );
}

export function InvoicingForm({ value, editable }: { value: InvoicingSettings | null; editable: boolean }) {
  const { state, pending, submit } = useFormAction(saveInvoicing);
  const f = state.fields ?? {};
  const rates = value?.rates ?? { NL: 21, BE: 21, DE: 19 };
  return (
    <form onSubmit={submit()} className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2" disabled={!editable}>
        <legend className="mb-1 text-sm font-semibold">Btw</legend>
        <label className="flex items-start gap-3">
          <input type="radio" name="vat_mode" value="standard" defaultChecked={(value?.vat_mode ?? "standard") === "standard"} className="mt-1 size-4 accent-[var(--color-accent)]" />
          <span><strong>Btw berekenen</strong><span className="block text-sm text-body">De prijzen zijn inclusief btw; de factuur toont het btw-bedrag.</span></span>
        </label>
        <label className="flex items-start gap-3">
          <input type="radio" name="vat_mode" value="exempt" defaultChecked={value?.vat_mode === "exempt"} className="mt-1 size-4 accent-[var(--color-accent)]" />
          <span><strong>Kleineondernemersregeling (KOR)</strong><span className="block text-sm text-body">Geen btw op facturen; de factuur vermeldt de vrijstelling.</span></span>
        </label>
      </fieldset>

      <fieldset className="flex flex-col gap-2" disabled={!editable}>
        <legend className="mb-1 text-sm font-semibold">Btw-tarief per land van aflevering</legend>
        <div className="grid max-w-md grid-cols-3 gap-3">
          {(["NL", "BE", "DE"] as const).map((c) => (
            <Field key={c} name={`rates.${c}`} label={{ NL: "Nederland", BE: "België", DE: "Duitsland" }[c]} error={f[`rates.${c}`]}>
              {(id, d) => (
                <div className="relative">
                  <input id={id} name={`rate_${c}`} inputMode="decimal" defaultValue={String(rates[c]).replace(".", ",")} aria-describedby={d} className={cn(input, "pr-8 tabular-nums")} />
                  <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted">%</span>
                </div>
              )}
            </Field>
          ))}
        </div>
        <p className="max-w-2xl text-xs text-muted">
          Verkoopt u binnen de EU in totaal minder dan € 10.000 per jaar aan particulieren in het buitenland, dan geldt meestal
          overal het Nederlandse tarief (21%). Daarboven geldt het tarief van het land van de klant (OSS). Vraag uw boekhouder
          welke tarieven voor u gelden.
        </p>
      </fieldset>

      <label className="flex max-w-2xl items-start gap-3">
        <input type="checkbox" name="reverse_charge_eu_business" defaultChecked={value?.reverse_charge_eu_business ?? false} disabled={!editable} className="mt-1 size-4 accent-[var(--color-accent)]" />
        <span>
          <strong>Zakelijke klanten in België en Duitsland met een btw-nummer: btw verlegd</strong>
          <span className="block text-sm text-body">Intracommunautaire levering: 0% btw, met het btw-nummer van de klant op de factuur. Controleer het btw-nummer van de klant zo nodig in VIES.</span>
        </span>
      </label>

      <Field name="footer" label="Extra tekst onder elke factuur (optioneel)" hint="Bijv. betalingsvoorwaarden. Maximaal 300 tekens." error={f.footer}>
        {(id, d) => <textarea id={id} name="footer" rows={2} maxLength={300} defaultValue={value?.footer ?? ""} disabled={!editable} aria-describedby={d} className={cn(input, "py-2.5")} />}
      </Field>

      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={button}>{pending ? "Bezig…" : "Opslaan"}</button>
          <Feedback state={state} />
        </div>
      )}
    </form>
  );
}
