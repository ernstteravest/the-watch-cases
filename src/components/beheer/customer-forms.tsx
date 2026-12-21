"use client";

import {
  anonymizeCustomer,
  registerRequest,
  updateCustomer,
  updateRequest,
  type CustomerFormState,
} from "@/app/beheer/actions/customers";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const input =
  "min-h-11 w-full rounded-card border border-line-strong bg-paper px-3 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25";
const button = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill px-5 text-sm font-semibold disabled:opacity-50";

function Feedback({ state }: { state: CustomerFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

export function CustomerForm({ id, firstName, lastName, phone }: { id: string; firstName: string; lastName: string; phone: string }) {
  const { state, pending, submit } = useFormAction(updateCustomer);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Voornaam</span>
          <input name="first_name" defaultValue={firstName} maxLength={60} autoComplete="off" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Achternaam</span>
          <input name="last_name" defaultValue={lastName} maxLength={80} autoComplete="off" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Telefoon</span>
          <input name="phone" defaultValue={phone} maxLength={30} autoComplete="off" inputMode="tel" className={input} />
        </label>
      </div>
      <p className="text-xs text-muted">Het e-mailadres is de sleutel van de klant en wordt hier niet gewijzigd.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={cn(button, "border border-line-strong hover:border-ink")}>
          {pending ? "Bezig…" : "Opslaan"}
        </button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function RegisterRequestForm({ customerId, types, today }: { customerId: string; types: Record<string, string>; today: string }) {
  const { state, pending, submit } = useFormAction(registerRequest);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-3">
      <input type="hidden" name="customer" value={customerId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Soort verzoek</span>
          <select name="type" required defaultValue="" className={input}>
            <option value="" disabled>Kies…</option>
            {Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Ontvangen op</span>
          <input type="date" name="received" defaultValue={today} max={today} className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold">Notitie (optioneel)</span>
        <textarea name="notes" rows={2} maxLength={5000} className={cn(input, "py-2.5")} placeholder="Bijv. hoe het verzoek binnenkwam" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={cn(button, "border border-line-strong hover:border-ink")}>
          {pending ? "Bezig…" : "Verzoek registreren"}
        </button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function RequestStatusForm({ id, customerId, status, notes, statuses }: { id: string; customerId: string; status: string; notes: string; statuses: Record<string, string> }) {
  const { state, pending, submit } = useFormAction(updateRequest);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="customer" value={customerId} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="sr-only">Status</span>
          <select name="status" defaultValue={status} className={cn(input, "w-auto")}>
            {Object.entries(statuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button type="submit" disabled={pending} className={cn(button, "border border-line-strong hover:border-ink")}>
          {pending ? "Bezig…" : "Bijwerken"}
        </button>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Notitie</span>
        <textarea name="notes" rows={2} maxLength={5000} defaultValue={notes} className={cn(input, "py-2")} />
      </label>
      <Feedback state={state} />
    </form>
  );
}

export function AnonymizeForm({ customerId }: { customerId: string }) {
  const { state, pending, submit } = useFormAction(anonymizeCustomer);
  return (
    <form onSubmit={submit("Weet u het zeker? De persoonsgegevens van deze klant worden definitief verwijderd. Dit kan niet ongedaan worden gemaakt.")} className="flex flex-col gap-3">
      <input type="hidden" name="customer" value={customerId} />
      <label className="flex max-w-sm flex-col gap-1 text-sm">
        <span className="font-semibold">Typ ANONIMISEREN om te bevestigen</span>
        <input name="confirm" autoComplete="off" spellCheck={false} className={input} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={cn(button, "bg-accent-strong text-paper hover:bg-ink")}>
          {pending ? "Bezig…" : "Persoonsgegevens verwijderen"}
        </button>
        <Feedback state={state} />
      </div>
    </form>
  );
}
