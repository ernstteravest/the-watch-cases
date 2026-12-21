"use client";

import { startTransition, useActionState, useId, useState, type FormEvent, type ReactNode } from "react";
import {
  approveLogo,
  changeOrderStatus,
  refundOrder,
  resendShippedEmail,
  saveLogoNote,
  saveOrderNotes,
  saveTracking,
  shipOrder,
  type OrderFormState,
} from "@/app/beheer/actions/orders";
import { carriers, formatEuro } from "@/lib/orders/admin-rules";
import type { Carrier, OrderStatus } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { Field, FormAlert } from "./form";

type Action = (prev: OrderFormState, form: FormData) => Promise<OrderFormState>;

/**
 * Runs a server action from a form without React's automatic form reset,
 * so what was typed stays in place when the server returns an error.
 * After a success the page is refreshed with the saved values.
 */
function useOrderAction(action: Action) {
  const [state, run, pending] = useActionState<OrderFormState, FormData>(action, {});
  const submit = (confirmText?: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending || (confirmText && !window.confirm(confirmText))) return;
    const data = new FormData(e.currentTarget);
    startTransition(() => run(data));
  };
  return { state, pending, submit };
}

const buttonBase = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill px-5 text-sm font-semibold disabled:opacity-50";
const buttonStyles = {
  primary: "bg-accent text-paper hover:bg-accent-strong",
  normal: "border border-line-strong hover:border-ink",
  danger: "border border-accent/40 text-accent-strong hover:border-accent",
};

function Feedback({ state, className }: { state: OrderFormState; className?: string }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted", className)}>
      {state.error ?? state.message}
    </p>
  );
}

/** A one-button form with an optional confirmation question. */
export function OrderButton({
  action,
  orderId,
  fields,
  confirm,
  tone = "normal",
  children,
}: {
  action: Action;
  orderId: string;
  fields?: Record<string, string>;
  confirm?: string;
  tone?: keyof typeof buttonStyles;
  children: ReactNode;
}) {
  const { state, pending, submit } = useOrderAction(action);
  return (
    <form onSubmit={submit(confirm)} className="flex flex-col items-start gap-1.5">
      <input type="hidden" name="orderId" value={orderId} />
      {Object.entries(fields ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" disabled={pending} className={cn(buttonBase, buttonStyles[tone])}>
        {pending ? "Bezig…" : children}
      </button>
      <Feedback state={state} className="max-w-64" />
    </form>
  );
}

export function StepButton(props: {
  orderId: string;
  from: OrderStatus;
  to: OrderStatus;
  confirm?: string;
  tone?: keyof typeof buttonStyles;
  children: ReactNode;
}) {
  return (
    <OrderButton action={changeOrderStatus} orderId={props.orderId} fields={{ from: props.from, to: props.to }} confirm={props.confirm} tone={props.tone}>
      {props.children}
    </OrderButton>
  );
}

function TextArea({ label, name, defaultValue, maxLength, rows = 3, hint }: { label: string; name: string; defaultValue?: string; maxLength: number; rows?: number; hint?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <textarea
        id={id}
        name={name}
        defaultValue={defaultValue}
        maxLength={maxLength}
        rows={rows}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="rounded-card border border-line-strong bg-paper px-3.5 py-2.5 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

function SaveButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={pending} className={cn(buttonBase, buttonStyles.normal, "self-start")}>
      {pending ? "Bezig…" : children}
    </button>
  );
}

/** Internal notes (never shown to the customer). */
export function NotesForm({ orderId, notes }: { orderId: string; notes: string | null }) {
  const { state, pending, submit } = useOrderAction(saveOrderNotes);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-3">
      <input type="hidden" name="orderId" value={orderId} />
      <TextArea label="Interne notities" name="notes" defaultValue={notes ?? ""} maxLength={5000} rows={4} hint="Alleen zichtbaar in beheer." />
      <SaveButton pending={pending}>Notities opslaan</SaveButton>
      <Feedback state={state} />
    </form>
  );
}

export function LogoNoteForm({ orderId, note }: { orderId: string; note: string | null }) {
  const { state, pending, submit } = useOrderAction(saveLogoNote);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-3">
      <input type="hidden" name="orderId" value={orderId} />
      <TextArea
        label="Notitie bij het logo"
        name="note"
        defaultValue={note ?? ""}
        maxLength={1000}
        hint="Bijvoorbeeld wat er met de klant is afgesproken. Alleen zichtbaar in beheer."
      />
      <SaveButton pending={pending}>Notitie opslaan</SaveButton>
      <Feedback state={state} />
    </form>
  );
}

export function LogoApproval({ orderId, approved, canWithdraw }: { orderId: string; approved: boolean; canWithdraw: boolean }) {
  if (!approved) {
    return (
      <OrderButton action={approveLogo} orderId={orderId} fields={{ approve: "true" }} tone="primary">
        Logo goedkeuren
      </OrderButton>
    );
  }
  if (!canWithdraw) return null;
  return (
    <OrderButton action={approveLogo} orderId={orderId} fields={{ approve: "false" }} confirm="Goedkeuring van het logo intrekken?">
      Goedkeuring intrekken
    </OrderButton>
  );
}

function CarrierSelect({ defaultValue }: { defaultValue?: Carrier | null }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        Vervoerder
      </label>
      <select
        id={id}
        name="carrier"
        required
        defaultValue={defaultValue ?? ""}
        className="min-h-12 rounded-card border border-line-strong bg-paper px-3 text-base"
      >
        <option value="" disabled>
          Kies…
        </option>
        {carriers.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function TrackingFields({ carrier, code, url }: { carrier?: Carrier | null; code?: string | null; url?: string | null }) {
  return (
    <>
      <CarrierSelect defaultValue={carrier} />
      <Field label="Track & trace-code" name="trackingCode" defaultValue={code ?? ""} maxLength={60} autoComplete="off" />
      <Field
        label="Track & trace-link (optioneel)"
        name="trackingUrl"
        type="url"
        defaultValue={url ?? ""}
        maxLength={500}
        placeholder="https://"
        hint="Kopieer de volglink van de vervoerder; die komt in de e-mail aan de klant."
      />
    </>
  );
}

export function ShipForm({ orderId }: { orderId: string }) {
  const { state, pending, submit } = useOrderAction(shipOrder);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-4">
      <input type="hidden" name="orderId" value={orderId} />
      <FormAlert error={state.error} message={state.message} />
      <TrackingFields />
      <label className="flex items-start gap-3 text-[15px]">
        <input type="checkbox" name="notify" defaultChecked className="mt-1 size-4 accent-accent" />
        <span>Stuur de klant een e-mail dat de bestelling onderweg is</span>
      </label>
      <button type="submit" disabled={pending} className={cn(buttonBase, buttonStyles.primary, "self-start")}>
        {pending ? "Bezig…" : "Markeren als verzonden"}
      </button>
    </form>
  );
}

export function TrackingForm({ orderId, carrier, code, url }: { orderId: string; carrier: Carrier | null; code: string | null; url: string | null }) {
  const { state, pending, submit } = useOrderAction(saveTracking);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-4">
      <input type="hidden" name="orderId" value={orderId} />
      <FormAlert error={state.error} message={state.message} />
      <TrackingFields carrier={carrier} code={code} url={url} />
      <SaveButton pending={pending}>Verzendgegevens opslaan</SaveButton>
    </form>
  );
}

export function ResendShippedButton({ orderId, alreadySent }: { orderId: string; alreadySent: boolean }) {
  return (
    <OrderButton
      action={resendShippedEmail}
      orderId={orderId}
      confirm={alreadySent ? "De klant heeft deze e-mail al gekregen. Nogmaals versturen?" : undefined}
    >
      {alreadySent ? "Verzendmail opnieuw sturen" : "Verzendmail sturen"}
    </OrderButton>
  );
}

/**
 * Refund through Stripe. Each page load brings a new one-time key (attemptKey),
 * so a double click or a retried request refunds only once.
 * "cancel" makes it a full refund that also cancels the order.
 */
export function RefundForm({
  orderId,
  refundableCents,
  attemptKey,
  cancel = false,
}: {
  orderId: string;
  refundableCents: number;
  attemptKey: string;
  cancel?: boolean;
}) {
  const { state, pending, submit } = useOrderAction(refundOrder);
  const [full, setFull] = useState(true);

  const confirmText = cancel
    ? `De bestelling annuleren en ${formatEuro(refundableCents)} terugbetalen aan de klant?`
    : "Dit bedrag nu terugbetalen aan de klant? Dit kan niet ongedaan worden gemaakt.";
  return (
    <form onSubmit={submit(confirmText)} className="flex flex-col gap-4">
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="key" value={attemptKey} />
      <input type="hidden" name="cancel" value={String(cancel)} />
      <input type="hidden" name="full" value={String(cancel || full)} />
      <FormAlert error={state.error} message={state.message} />
      {!cancel && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold">Bedrag</legend>
          <label className="flex items-center gap-3 text-[15px]">
            <input type="radio" name="kind" checked={full} onChange={() => setFull(true)} className="size-4 accent-accent" />
            Volledig: {formatEuro(refundableCents)}
          </label>
          <label className="flex items-center gap-3 text-[15px]">
            <input type="radio" name="kind" checked={!full} onChange={() => setFull(false)} className="size-4 accent-accent" />
            Deelbedrag
          </label>
        </fieldset>
      )}
      {!cancel && !full && (
        <Field label="Bedrag in euro" name="amount" inputMode="decimal" placeholder="25,00" autoComplete="off" required />
      )}
      <TextArea
        label={cancel ? "Reden van annuleren" : "Reden van terugbetalen"}
        name="reason"
        maxLength={500}
        rows={2}
        hint="Alleen zichtbaar in beheer en in het logboek."
      />
      <button type="submit" disabled={pending} className={cn(buttonBase, buttonStyles.danger, "self-start")}>
        {pending ? "Bezig…" : cancel ? "Annuleren en terugbetalen" : "Terugbetalen"}
      </button>
    </form>
  );
}

export function CancelUnpaidForm({ orderId }: { orderId: string }) {
  const { state, pending, submit } = useOrderAction(changeOrderStatus);
  return (
    <form onSubmit={submit("Deze onbetaalde bestelling annuleren?")} className="flex flex-col gap-4">
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="from" value="pending_payment" />
      <input type="hidden" name="to" value="cancelled" />
      <FormAlert error={state.error} message={state.message} />
      <TextArea
        label="Reden van annuleren"
        name="reason"
        maxLength={500}
        rows={2}
        hint="Er is niet betaald, dus er hoeft niets terug."
      />
      <button type="submit" disabled={pending} className={cn(buttonBase, buttonStyles.danger, "self-start")}>
        {pending ? "Bezig…" : "Bestelling annuleren"}
      </button>
    </form>
  );
}
