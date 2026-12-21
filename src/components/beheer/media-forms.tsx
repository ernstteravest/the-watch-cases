"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import {
  changeSlot,
  deleteUpload,
  finishUpload,
  restoreMediaRevision,
  saveMediaAlt,
  startUpload,
  type MediaFormState,
} from "@/app/beheer/actions/media";
import { cn } from "@/lib/utils";
import { useFormAction } from "./use-form-action";

const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-pill px-4 text-sm font-semibold disabled:cursor-default disabled:opacity-50";
const quiet = cn(button, "text-muted underline-offset-4 hover:text-ink hover:underline");
const field =
  "min-h-11 w-full rounded-card border border-line-strong bg-paper px-3 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25";

const MB = 1024 * 1024;
const limits = {
  image: { types: ["image/jpeg", "image/png", "image/webp", "image/avif"], max: 10 * MB, accept: "image/jpeg,image/png,image/webp,image/avif" },
  video: { types: ["video/mp4"], max: 50 * MB, accept: "video/mp4" },
} as const;

function Feedback({ state }: { state: MediaFormState }) {
  if (!state.error && !state.message) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("text-sm", state.error ? "text-accent-strong" : "text-muted")}>
      {state.error ?? state.message}
    </p>
  );
}

/** Sends the file straight to Supabase with the one-time link, reporting progress. */
function putFile(url: string, file: File, onProgress: (share: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", file.type);
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(file);
  });
}

/** Width of a photo as the browser shows it (upright), or null if it can't be read here. */
async function photoWidth(url: string): Promise<number | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img.naturalWidth;
  } catch {
    return null;
  }
}

/** Choose a file, check it, upload it and put it in the slot as a draft. */
export function MediaUploader({ slot, kind, minWidth }: { slot: string; kind: "image" | "video"; minWidth?: number }) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [state, setState] = useState<MediaFormState>({});
  const limit = limits[kind];
  const busy = progress !== null;

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const reset = () => {
    setFile(null);
    setPreview(null);
    if (input.current) input.current.value = "";
  };

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0] ?? null;
    setState({});
    if (!chosen) return reset();
    if (!(limit.types as readonly string[]).includes(chosen.type)) {
      reset();
      return setState({ error: kind === "video" ? "Kies een film in MP4-formaat." : "Kies een foto in JPG, PNG, WebP of AVIF." });
    }
    if (chosen.size > limit.max) {
      reset();
      return setState({ error: `Dit bestand is te groot (${Math.round(chosen.size / MB)} MB). Het maximum is ${limit.max / MB} MB.` });
    }
    const url = URL.createObjectURL(chosen);
    if (kind === "image" && minWidth) {
      const width = await photoWidth(url);
      if (width !== null && width < minWidth) {
        URL.revokeObjectURL(url);
        reset();
        return setState({ error: `Deze foto is ${width} pixels breed. Voor deze plek is hij minstens ${minWidth} pixels breed.` });
      }
    }
    setFile(chosen);
    setPreview(url);
  };

  const upload = async (form: HTMLFormElement) => {
    if (!file || busy) return;
    const data = new FormData(form);
    setState({});
    setProgress(0);
    try {
      const start = await startUpload({ slot, type: file.type, size: file.size });
      if (!start.ok) return setState({ error: start.error });
      const sent = await putFile(start.signedUrl, file, setProgress);
      if (!sent) return setState({ error: "Uploaden is niet gelukt. Controleer uw verbinding en probeer het opnieuw." });
      setProgress(1);
      const result = await finishUpload({
        slot,
        path: start.path,
        altNl: String(data.get("alt_nl") ?? ""),
        altEn: String(data.get("alt_en") ?? ""),
      });
      setState(result);
      if (!result.error) {
        reset();
        router.refresh();
      }
    } catch {
      setState({ error: "Uploaden is niet gelukt. Probeer het opnieuw." });
    } finally {
      setProgress(null);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void upload(e.currentTarget);
      }}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-semibold">
          {kind === "video" ? "Nieuwe film kiezen" : "Nieuwe foto kiezen"}
        </label>
        <input
          ref={input}
          id={id}
          type="file"
          accept={limit.accept}
          onChange={choose}
          disabled={busy}
          className="text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-pill file:border file:border-line-strong file:bg-paper file:px-4 file:font-semibold"
        />
      </div>
      {preview && file && (
        <div className="flex flex-col gap-3 rounded-card border border-dashed border-line-strong p-3">
          {kind === "video" ? (
            <video src={preview} controls muted playsInline className="max-h-56 w-full rounded-card bg-walnut object-contain" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen file
            <img src={preview} alt="" className="max-h-56 w-full rounded-card bg-walnut object-contain" />
          )}
          <p className="text-xs text-muted">
            {file.name} · {(file.size / MB).toFixed(1).replace(".", ",")} MB
          </p>
          {kind === "image" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">Omschrijving (Nederlands)</span>
                <input name="alt_nl" maxLength={300} className={field} placeholder="Wat staat er op de foto?" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">Omschrijving (Engels)</span>
                <input name="alt_en" maxLength={300} lang="en" className={field} placeholder="What does the photo show?" />
              </label>
              <p className="text-xs text-muted sm:col-span-2">
                Voor schermlezers en zoekmachines. Leeg laten? Dan blijft de huidige omschrijving staan.
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className={cn(button, "bg-accent text-paper hover:bg-accent-strong")}>
              {busy ? "Bezig…" : "Uploaden als concept"}
            </button>
            {!busy && (
              <button type="button" onClick={reset} className={quiet}>
                Annuleren
              </button>
            )}
          </div>
          {busy && (
            <div className="flex flex-col gap-1">
              <progress value={progress ?? 0} max={1} className="h-2 w-full accent-[var(--color-accent)]" aria-label="Voortgang uploaden" />
              <p role="status" className="text-xs text-muted">
                {progress !== null && progress < 1 ? `Uploaden… ${Math.round(progress * 100)}%` : "Controleren en opslaan…"}
              </p>
            </div>
          )}
        </div>
      )}
      <Feedback state={state} />
    </form>
  );
}

/** Publish the draft, throw it away, or go back to the file in the website code. */
export function SlotActions({
  slot,
  kind,
  state,
  canPublish,
}: {
  slot: string;
  kind: "image" | "video";
  state: "standard" | "live" | "draft";
  canPublish: boolean;
}) {
  const { state: result, pending, submit } = useFormAction(changeSlot);
  const what = kind === "video" ? "film" : "foto";
  if (state === "standard" && !result.message && !result.error) return null;
  return (
    <form
      onSubmit={submit((data) => {
        const intent = data.get("intent");
        if (intent === "reset") return `De standaard${what} weer op de website zetten? De upload blijft in de geschiedenis.`;
        if (intent === "discard") return `Het concept weggooien? Wat nu op de website staat blijft staan.`;
        return null;
      })}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="slot" value={slot} />
      <div className="flex flex-wrap gap-2">
        {canPublish && state === "draft" && (
          <button type="submit" name="intent" value="publish" disabled={pending} className={cn(button, "bg-accent text-paper hover:bg-accent-strong")}>
            Publiceren
          </button>
        )}
        {state === "draft" && (
          <button type="submit" name="intent" value="discard" disabled={pending} className={quiet}>
            Concept weggooien
          </button>
        )}
        {canPublish && state !== "standard" && (
          <button type="submit" name="intent" value="reset" disabled={pending} className={quiet}>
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

/** Edit the descriptions of an uploaded photo. */
export function AltForm({ media, altNl, altEn }: { media: string; altNl: string; altEn: string }) {
  const { state, pending, submit } = useFormAction(saveMediaAlt);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold text-accent">Omschrijving wijzigen</summary>
      <form onSubmit={submit()} className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="media" value={media} />
        <label className="flex flex-col gap-1">
          <span>Nederlands</span>
          <input name="alt_nl" defaultValue={altNl} key={altNl} maxLength={300} className={field} />
        </label>
        <label className="flex flex-col gap-1">
          <span>Engels</span>
          <input name="alt_en" defaultValue={altEn} key={altEn} maxLength={300} lang="en" className={field} />
        </label>
        <div>
          <button type="submit" disabled={pending} className={cn(button, "border border-line-strong hover:border-ink")}>
            {pending ? "Bezig…" : "Opslaan"}
          </button>
        </div>
        <Feedback state={state} />
      </form>
    </details>
  );
}

/** Put an earlier upload back as the draft. */
export function RestoreMedia({ revision }: { revision: number }) {
  const { state, pending, submit } = useFormAction(restoreMediaRevision);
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

/** Delete an upload that isn't used any more. */
export function DeleteUpload({ media, slot }: { media: string; slot: string }) {
  const { state, pending, submit } = useFormAction(deleteUpload);
  return (
    <form onSubmit={submit("Dit bestand definitief verwijderen? Dit kan niet ongedaan worden gemaakt.")} className="flex flex-col items-start gap-1">
      <input type="hidden" name="media" value={media} />
      <input type="hidden" name="slot" value={slot} />
      <button type="submit" disabled={pending} className={cn(quiet, "min-h-9 px-0")}>
        {pending ? "Bezig…" : "Verwijderen"}
      </button>
      <Feedback state={state} />
    </form>
  );
}
