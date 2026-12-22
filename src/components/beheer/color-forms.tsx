"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createColor, setDefaultColor, updateColor, type ColorFormState } from "@/app/beheer/actions/colors";
import { normalizeHex } from "@/lib/admin/color-form";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const input =
  "min-h-11 w-full rounded-card border border-line-strong bg-paper px-3 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25";
const primary = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill bg-accent px-6 text-sm font-semibold text-paper hover:bg-accent-strong disabled:opacity-50";
const secondary = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink disabled:opacity-50";

export type ColorValues = {
  id?: string;
  name_nl: string;
  name_en: string;
  hex: string;
  stitch: string;
  suede_hex: string | null;
  nappa_hex: string | null;
  exterior: boolean;
  interior: boolean;
  active: boolean;
  sort_order: number;
};

function Feedback({ state }: { state: ColorFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

/** A leather sample: the colour, with a stitched edge in the thread colour. */
export function Swatch({ hex, stitch, label, size = "md" }: { hex: string; stitch: string; label?: string; size?: "sm" | "md" }) {
  return (
    <span className="inline-flex flex-col items-center gap-1">
      <span
        aria-hidden
        className={cn("grid place-items-center rounded-[6px] shadow-[inset_0_0_0_1px_rgba(0,0,0,.08)]", size === "sm" ? "size-10" : "size-16")}
        style={{ background: hex }}
      >
        <span className={cn("rounded-[3px] border-2 border-dashed", size === "sm" ? "size-7" : "size-12")} style={{ borderColor: stitch }} />
      </span>
      {label && <span className="text-xs text-muted">{label}</span>}
    </span>
  );
}

function ColorField({
  name, label, hint, value, onChange, optional, error, fallback = "#000000",
}: { name: string; label: string; hint?: string; value: string; onChange: (v: string) => void; optional?: boolean; error?: string; fallback?: string }) {
  const id = useId();
  const valid = normalizeHex(value);
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-field={name}>
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <div className="flex gap-2">
        <input
          type="color"
          aria-label={`${label}: kiezen`}
          value={valid ?? fallback}
          onChange={(e) => onChange(e.target.value)}
          className="h-11 w-12 shrink-0 cursor-pointer rounded-card border border-line-strong bg-paper p-1"
        />
        <input
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={optional ? "Leeg = zelfde als leer" : "#5a1a24"}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={cn(input, "font-mono")}
        />
      </div>
      {hint && !error && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-accent-strong">{error}</p>}
    </div>
  );
}

function TextField({ name, label, value, error }: { name: string; label: string; value: string | number; error?: string }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-field={name}>
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <input id={id} name={name} defaultValue={value} maxLength={40} autoComplete="off" aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined} className={input} />
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-accent-strong">{error}</p>}
    </div>
  );
}

function Check({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 size-4 accent-accent" />
      <span>
        <span className="font-semibold">{label}</span>
        {hint && <span className="block text-muted">{hint}</span>}
      </span>
    </label>
  );
}

const blank: ColorValues = {
  name_nl: "", name_en: "", hex: "#5a1a24", stitch: "#e0c9a8", suede_hex: null, nappa_hex: null,
  exterior: true, interior: true, active: true, sort_order: 100,
};

export function ColorForm({ values = blank, mode }: { values?: ColorValues; mode: "new" | "edit" }) {
  const { state, pending, submit } = useFormAction(mode === "new" ? createColor : updateColor);
  const [hex, setHex] = useState(values.hex);
  const [stitch, setStitch] = useState(values.stitch);
  const [suede, setSuede] = useState(values.suede_hex ?? "");
  const [nappa, setNappa] = useState(values.nappa_hex ?? "");
  const formRef = useRef<HTMLFormElement>(null);
  // A new colour: start the next one from an empty form.
  useEffect(() => {
    if (mode === "new" && state.message) formRef.current?.reset();
  }, [state, mode]);
  const f = state.fields ?? {};
  const leather = normalizeHex(hex) ?? "#cccccc";
  const thread = normalizeHex(stitch) ?? "#999999";

  return (
    <form
      ref={formRef}
      onSubmit={submit()}
      onReset={() => {
        setHex(blank.hex);
        setStitch(blank.stitch);
        setSuede("");
        setNappa("");
      }}
      className="flex flex-col gap-4"
    >
      {values.id && <input type="hidden" name="id" value={values.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="name_nl" label="Naam (Nederlands)" value={values.name_nl} error={f.name_nl} />
        <TextField name="name_en" label="Naam (Engels)" value={values.name_en} error={f.name_en} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <ColorField name="hex" label="Kleur van het leer" value={hex} onChange={setHex} error={f.hex} />
        <ColorField name="stitch" label="Kleur van de stiksels" value={stitch} onChange={setStitch} error={f.stitch} />
        <ColorField name="suede_hex" label="Tint voor suède (optioneel)" hint="Suède oogt vaak iets lichter. Binnenkant en kussens." value={suede} onChange={setSuede} optional error={f.suede_hex} fallback={leather} />
        <ColorField name="nappa_hex" label="Tint voor glad nappaleer (optioneel)" hint="Voor het lipje en de drukknoop." value={nappa} onChange={setNappa} optional error={f.nappa_hex} fallback={leather} />
      </div>
      <div className="flex flex-wrap items-end gap-4" aria-label="Voorbeeld">
        <Swatch hex={leather} stitch={thread} label="Leer" />
        <Swatch hex={normalizeHex(suede) ?? leather} stitch={thread} label="Suède" />
        <Swatch hex={normalizeHex(nappa) ?? leather} stitch={thread} label="Nappa" />
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-1">
        <Check name="exterior" label="Buitenkant" hint="Aanbieden voor de buitenkant." defaultChecked={values.exterior} />
        <Check name="interior" label="Binnenkant" hint="Aanbieden voor de binnenkant." defaultChecked={values.interior} />
        <Check name="active" label="Beschikbaar" hint="Uit = tijdelijk niet te kiezen." defaultChecked={values.active} />
      </div>
      <div className="max-w-40">
        <TextField name="sort_order" label="Volgorde" value={values.sort_order} error={f.sort_order} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={mode === "new" ? primary : secondary}>
          {pending ? "Bezig…" : mode === "new" ? "Kleur toevoegen" : "Opslaan"}
        </button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function DefaultButton({ id, side, children }: { id: string; side: "exterior" | "interior"; children: ReactNode }) {
  const { state, pending, submit } = useFormAction(setDefaultColor);
  return (
    <form onSubmit={submit()} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="side" value={side} />
      <button type="submit" disabled={pending} className="min-h-11 cursor-pointer text-sm font-semibold text-accent underline underline-offset-4 disabled:opacity-50">
        {pending ? "Bezig…" : children}
      </button>
      <Feedback state={state} />
    </form>
  );
}
