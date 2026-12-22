"use client";

import { issueCreditNote, issueInvoice, type InvoiceFormState } from "@/app/beheer/actions/invoices";
import { formatEuro } from "@/lib/orders/admin-rules";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const button = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill px-5 text-sm font-semibold disabled:opacity-50";
const input =
  "min-h-11 w-full rounded-card border border-line-strong bg-paper px-3 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25";

function Feedback({ state }: { state: InvoiceFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

export function IssueInvoiceButton({ orderId }: { orderId: string }) {
  const { state, pending, submit } = useFormAction(issueInvoice);
  return (
    <form onSubmit={submit("De factuur maken? Een factuur krijgt een vast nummer en kan daarna niet meer worden gewijzigd.")} className="flex flex-col gap-2">
      <input type="hidden" name="order" value={orderId} />
      <div>
        <button type="submit" disabled={pending} className={cn(button, "bg-accent text-paper hover:bg-accent-strong")}>
          {pending ? "Bezig…" : "Factuur maken"}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

const toInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export function CreditNoteForm({ invoiceId, maxCents, suggestedCents }: { invoiceId: string; maxCents: number; suggestedCents: number }) {
  const { state, pending, submit } = useFormAction(issueCreditNote);
  return (
    <form
      onSubmit={submit((data) => `Creditnota van € ${String(data.get("amount") ?? "").trim()} maken? Deze krijgt een vast nummer en kan niet meer worden gewijzigd.`)}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="invoice" value={invoiceId} />
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold">Bedrag (incl. btw)</span>
        <div className="relative max-w-44">
          <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">€</span>
          <input name="amount" inputMode="decimal" defaultValue={suggestedCents > 0 ? toInput(suggestedCents) : ""} className={cn(input, "pl-7 tabular-nums")} />
        </div>
        <span className="text-xs text-muted">Maximaal {formatEuro(maxCents)}.</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold">Reden (staat op de creditnota)</span>
        <input name="reason" maxLength={300} className={input} placeholder="Bijv. terugbetaling na annulering" />
      </label>
      <div>
        <button type="submit" disabled={pending} className={cn(button, "border border-line-strong hover:border-ink")}>
          {pending ? "Bezig…" : "Creditnota maken"}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}
