"use client";

import { useId } from "react";
import { restoreRevision, saveText, type TextFormState } from "@/app/beheer/actions/texts";
import { placeholders } from "@/lib/content/texts";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill px-4 text-sm font-semibold disabled:cursor-default disabled:opacity-50";

type State = "standard" | "live" | "draft";
const stateLabels: Record<State, string> = { standard: "Standaardtekst", live: "Aangepast", draft: "Concept, nog niet gepubliceerd" };
const stateStyles: Record<State, string> = {
  standard: "bg-sand text-muted",
  live: "bg-[#e7f0ea] text-[#1f5a35]",
  draft: "bg-[#fbf0dc] text-[#7a4b06]",
};

function Feedback({ state }: { state: TextFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

export function TextStateBadge({ state }: { state: State }) {
  return <span className={cn("rounded-pill px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", stateStyles[state])}>{stateLabels[state]}</span>;
}

/** Editor for one text in one language: save as draft, publish, discard the draft, or reset. */
export function TextEditor({
  path,
  locale,
  label,
  text,
  original,
  published,
  state,
  long,
  max,
  canPublish,
}: {
  path: string;
  locale: "nl" | "en";
  label: string;
  /** What the editor starts with: the draft, else what's live, else the built-in text. */
  text: string;
  original: string;
  published: string | null;
  state: State;
  long: boolean;
  max: number;
  canPublish: boolean;
}) {
  const id = useId();
  const { state: result, pending, submit } = useFormAction(saveText);
  const needed = placeholders(original);
  const rows = long ? Math.min(18, Math.max(6, Math.ceil(text.length / 70) + 2)) : Math.min(5, Math.max(2, Math.ceil(text.length / 60)));
  const changed = state !== "standard";

  return (
    <form
      onSubmit={submit((data) => {
        const intent = data.get("intent");
        if (intent === "reset") return "De standaardtekst weer op de website zetten? Uw aangepaste tekst en concept vervallen (ze blijven in de geschiedenis).";
        if (intent === "discard") return "Het concept weggooien? De tekst die nu op de website staat blijft staan.";
        return null;
      })}
      className="flex min-w-0 flex-col gap-2"
    >
      <input type="hidden" name="path" value={path} />
      <input type="hidden" name="locale" value={locale} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        <TextStateBadge state={state} />
      </div>
      <textarea
        key={text}
        id={id}
        name="text"
        defaultValue={text}
        rows={rows}
        maxLength={max}
        lang={locale}
        spellCheck
        aria-describedby={needed.length || long ? `${id}-hint` : undefined}
        className="w-full rounded-card border border-line-strong bg-paper px-3 py-2.5 text-base leading-relaxed outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
      />
      {(needed.length > 0 || long) && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {needed.length > 0 && <>Laat {needed.join(", ")} staan: daar vult de website zelf een waarde in. </>}
          {long && <>Een lege regel begint een nieuwe alinea.</>}
        </p>
      )}
      {state === "draft" && published !== null && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer">Nu op de website</summary>
          <p className="mt-1 whitespace-pre-line">{published}</p>
        </details>
      )}
      {changed && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer">Standaardtekst</summary>
          <p className="mt-1 whitespace-pre-line">{original || "(leeg)"}</p>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {canPublish && (
          <button type="submit" name="intent" value="publish" disabled={pending} className={cn(button, "bg-accent text-paper hover:bg-accent-strong")}>
            Publiceren
          </button>
        )}
        <button type="submit" name="intent" value="draft" disabled={pending} className={cn(button, "border border-line-strong hover:border-ink")}>
          Concept opslaan
        </button>
        {state === "draft" && (
          <button type="submit" name="intent" value="discard" disabled={pending} className={cn(button, "text-muted underline-offset-4 hover:text-ink hover:underline")}>
            Concept weggooien
          </button>
        )}
        {canPublish && changed && (
          <button type="submit" name="intent" value="reset" disabled={pending} className={cn(button, "text-muted underline-offset-4 hover:text-ink hover:underline")}>
            Origineel herstellen
          </button>
        )}
      </div>
      {pending ? (
        <p role="status" className="text-sm text-muted">
          Bezig…
        </p>
      ) : (
        <Feedback state={result} />
      )}
    </form>
  );
}

/** Puts an older version back as a draft. */
export function RestoreRevision({ revision }: { revision: number }) {
  const { state, pending, submit } = useFormAction(restoreRevision);
  return (
    <form onSubmit={submit()} className="flex flex-col items-start gap-1">
      <input type="hidden" name="revision" value={revision} />
      <button type="submit" disabled={pending} className={cn(button, "min-h-9 border border-line-strong px-3 hover:border-ink")}>
        {pending ? "Bezig…" : "Terugzetten als concept"}
      </button>
      <Feedback state={state} />
    </form>
  );
}
