"use client";

import { useId } from "react";
import { saveNotificationSettings, sendTest, sendWeeklyNow, type NotificationFormState } from "@/app/beheer/actions/notifications";
import { kindDescriptions, kindLabels, switchableKinds, type SwitchableKind } from "@/lib/notifications/messages";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const input =
  "min-h-11 w-full rounded-card border border-line-strong bg-paper px-3 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25";
const primary = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill bg-accent px-6 text-sm font-semibold text-paper hover:bg-accent-strong disabled:opacity-50";
const secondary = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink disabled:opacity-50";

function Feedback({ state }: { state: NotificationFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

export function NotificationSettingsForm({ recipient, off }: { recipient: string; off: SwitchableKind[] }) {
  const { state, pending, submit } = useFormAction(saveNotificationSettings);
  const id = useId();
  const error = state.fields?.recipient;
  return (
    <form onSubmit={submit()} className="flex flex-col gap-5" noValidate>
      <div className="flex max-w-md flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-semibold">Naar e-mailadres</label>
        <input
          id={id}
          name="recipient"
          type="email"
          defaultValue={recipient}
          autoComplete="off"
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          className={input}
        />
        {error && <p id={`${id}-error`} role="alert" className="text-sm text-accent-strong">{error}</p>}
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-semibold">Welke meldingen</legend>
        {switchableKinds.map((k) => (
          <label key={k} className="flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" name={`on_${k}`} defaultChecked={!off.includes(k)} className="mt-0.5 size-4 flex-none accent-accent" />
            <span>
              <span className="font-semibold">{kindLabels[k]}</span>
              <span className="block text-muted">{kindDescriptions[k]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-sm text-muted">Ook meldingen die uit staan worden hieronder bewaard, zodat u ze kunt teruglezen.</p>
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={pending} className={primary}>{pending ? "Bezig met opslaan..." : "Opslaan"}</button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

function ActionButton({ action, label, pendingLabel, style }: {
  action: (prev: NotificationFormState, form: FormData) => Promise<NotificationFormState>;
  label: string;
  pendingLabel: string;
  style: string;
}) {
  const { state, pending, submit } = useFormAction(action);
  return (
    <form onSubmit={submit()} className="flex flex-col gap-2">
      <button type="submit" disabled={pending} className={cn(style, "self-start")}>{pending ? pendingLabel : label}</button>
      <Feedback state={state} />
    </form>
  );
}

export function NotificationActions() {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
      <ActionButton action={sendTest} label="Testmelding sturen" pendingLabel="Bezig met versturen..." style={secondary} />
      <ActionButton action={sendWeeklyNow} label="Weekoverzicht nu sturen" pendingLabel="Bezig met versturen..." style={secondary} />
    </div>
  );
}
