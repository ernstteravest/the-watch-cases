/* eslint-disable @next/next/no-img-element -- /beheer shows the files as they are; the website itself uses next/image */
import type { Metadata } from "next";
import NextLink from "next/link";
import type { ReactNode } from "react";
import { can, requireAdmin } from "@/lib/admin/auth";
import { formatDateTime } from "@/lib/admin/audit-labels";
import { loadMediaHistory, loadSlots, type MediaFile, type SlotView } from "@/lib/admin/media";
import { getSlot } from "@/lib/content/media-slots";
import { AltForm, DeleteUpload, MediaUploader, RestoreMedia, SlotActions } from "@/components/beheer/media-forms";
import type { SessionDb } from "@/lib/supabase/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Foto's en film" };

const stateLabels = { standard: "Standaard", live: "Aangepast", draft: "Concept, nog niet gepubliceerd" } as const;
const stateStyles = {
  standard: "bg-sand text-muted",
  live: "bg-[#e7f0ea] text-[#1f5a35]",
  draft: "bg-[#fbf0dc] text-[#7a4b06]",
} as const;
const actionLabels = { draft: "Geüpload als concept", publish: "Gepubliceerd", unpublish: "Standaard hersteld" } as const;

const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
const describe = (f: MediaFile) => [f.width && f.height ? `${f.width} × ${f.height}` : null, size(f.size_bytes)].filter(Boolean).join(" · ");

function Preview({ kind, src, label }: { kind: "image" | "video"; src: string | null; label: string }) {
  if (!src) return <div className="grid aspect-[16/10] place-items-center rounded-card bg-sand text-sm text-muted">Niet beschikbaar</div>;
  return kind === "video" ? (
    <video src={src} controls muted playsInline preload="metadata" aria-label={label} className="aspect-[16/10] w-full rounded-card bg-walnut object-contain" />
  ) : (
    <img src={src} alt={label} loading="lazy" className="aspect-[16/10] w-full rounded-card bg-walnut object-contain" />
  );
}

function SlotCard({
  view,
  canUpload,
  canPublish,
  history,
}: {
  view: SlotView;
  canUpload: boolean;
  canPublish: boolean;
  history: ReactNode;
}) {
  const open = !!history;
  const { slot, draft, published, state } = view;
  const original = slot.kind === "image" ? slot.original.src : slot.original;
  const live = published?.url ?? original;
  const anchor = slot.key.replace(/\./g, "-");
  return (
    <li id={anchor} className="scroll-mt-20 rounded-card border border-line bg-paper p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold">
            {slot.label}
            <span className={cn("rounded-pill px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", stateStyles[state])}>{stateLabels[state]}</span>
            {slot.hidden && <span className="rounded-pill bg-sand px-2.5 py-0.5 text-xs font-semibold text-muted">Staat nu niet op de website</span>}
          </h3>
          <p className="mt-1 max-w-2xl text-sm text-body">{slot.hint}</p>
        </div>
        <NextLink
          href={open ? `/beheer/foto-en-film#${anchor}` : `/beheer/foto-en-film?geschiedenis=${encodeURIComponent(slot.key)}#${anchor}`}
          prefetch={false}
          scroll={false}
          className="text-sm font-semibold text-accent underline-offset-4 hover:underline"
        >
          {open ? "Geschiedenis sluiten" : "Geschiedenis"}
        </NextLink>
      </div>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">Nu op de website</p>
          <Preview kind={slot.kind} src={live} label={`${slot.label}: nu op de website`} />
          <p className="text-xs text-muted">{published ? `Upload · ${describe(published)}` : "Standaard (uit de websitecode)"}</p>
          {published && canUpload && slot.kind === "image" && <AltForm media={published.id} altNl={published.alt_nl} altEn={published.alt_en} />}
        </div>

        {state === "draft" && draft && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Concept (alleen zichtbaar in beheer)</p>
            <Preview kind={slot.kind} src={draft.url} label={`${slot.label}: concept`} />
            <p className="text-xs text-muted">
              {describe(draft)} · geüpload {formatDateTime(draft.created_at)}
            </p>
            {canUpload && slot.kind === "image" && <AltForm media={draft.id} altNl={draft.alt_nl} altEn={draft.alt_en} />}
          </div>
        )}

        <div className="flex flex-col gap-4">
          {canUpload ? (
            <MediaUploader slot={slot.key} kind={slot.kind} minWidth={slot.kind === "image" ? slot.minWidth : undefined} />
          ) : (
            <p className="text-sm text-muted">U kunt geen bestanden uploaden.</p>
          )}
          <SlotActions slot={slot.key} kind={slot.kind} state={state} canPublish={canPublish} />
          {!canPublish && state === "draft" && <p className="text-sm text-muted">Een eigenaar of manager publiceert het concept.</p>}
        </div>
      </div>
      {history}
    </li>
  );
}

async function History({ db, view, canUpload }: { db: SessionDb; view: SlotView; canUpload: boolean }) {
  const slot = view.slot;
  const revisions = await loadMediaHistory(db, slot.key);
  const inUse = new Set([view.draft?.id, view.published?.id].filter(Boolean));
  const seen = new Set<string>();
  return (
    <section aria-label={`Geschiedenis van ${slot.label}`} className="mt-6 border-t border-line pt-5">
      <h4 className="text-base font-bold">Geschiedenis</h4>
      {revisions.length === 0 ? (
        <p className="mt-3 text-body">Hier is nog niets geüpload.</p>
      ) : (
        <ol className="mt-4 flex flex-col divide-y divide-line">
          {revisions.map((r) => {
            const first = r.file && !seen.has(r.file.id);
            if (r.file) seen.add(r.file.id);
            return (
              <li key={r.id} className="grid gap-3 py-3 sm:grid-cols-[12rem_10rem_minmax(0,1fr)] sm:items-start">
                <div className="text-sm">
                  <p className="font-semibold">{actionLabels[r.action]}</p>
                  <p className="text-muted">
                    {formatDateTime(r.at)}
                    {r.by ? ` · ${r.by}` : ""}
                  </p>
                </div>
                {r.file ? (
                  <Preview kind={slot.kind} src={r.file.url} label={`${slot.label}, versie van ${formatDateTime(r.at)}`} />
                ) : (
                  <p className="text-sm text-muted">{r.action === "unpublish" ? "Standaard" : "Bestand verwijderd"}</p>
                )}
                <div className="flex flex-wrap items-start gap-3">
                  {r.file && r.action !== "unpublish" && <RestoreMedia revision={r.id} />}
                  {r.file && first && canUpload && !inUse.has(r.file.id) && <DeleteUpload media={r.file.id} slot={slot.key} />}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default async function MediaPage({ searchParams }: PageProps<"/beheer/foto-en-film">) {
  const { admin, db } = await requireAdmin("content.edit");
  const params = await searchParams;
  const canUpload = can(admin, "media.manage");
  const canPublish = can(admin, "content.publish");
  const historyKey = typeof params.geschiedenis === "string" && getSlot(params.geschiedenis) ? params.geschiedenis : null;
  const views = await loadSlots(db);
  const groups = [...new Set(views.map((v) => v.slot.group))];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Foto&apos;s en film</h1>
        <p className="mt-2 max-w-3xl text-body">
          Vervang de foto&apos;s en de film van de website. Een upload komt eerst als <strong>concept</strong> klaar te staan;
          bezoekers zien hem pas na <strong>Publiceren</strong>. Met “Origineel herstellen” zet u de standaardfoto of -film terug.
          Foto&apos;s: JPG, PNG, WebP of AVIF tot 10 MB (locatiegegevens worden verwijderd). Films: MP4 tot 50 MB.
        </p>
        <p className="mt-3 max-w-3xl rounded-card border border-line bg-sand px-4 py-3 text-sm text-body">
          <strong>Let op bij films:</strong> een geüploade film wordt rechtstreeks vanuit Supabase afgespeeld. Het gratis
          Supabase-abonnement heeft ongeveer 5 GB dataverkeer per maand; met een film van 2 MB is dat zo&apos;n 2.500 keer
          afspelen. Houd films kort en klein. De standaardfilm telt hier niet mee.
        </p>
      </div>

      {groups.map((group) => (
        <section key={group} aria-labelledby={`g-${group}`} className="flex flex-col gap-3">
          <h2 id={`g-${group}`} className="text-xl font-bold">
            {group}
          </h2>
          <ul className="flex flex-col gap-3">
            {views
              .filter((v) => v.slot.group === group)
              .map((view) => (
                <SlotCard
                  key={view.slot.key}
                  view={view}
                  canUpload={canUpload}
                  canPublish={canPublish}
                  history={historyKey === view.slot.key ? <History db={db} view={view} canUpload={canUpload} /> : null}
                />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
