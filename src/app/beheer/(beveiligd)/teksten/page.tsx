import type { Metadata } from "next";
import NextLink from "next/link";
import { can, requireAdmin } from "@/lib/admin/auth";
import { formatDateTime } from "@/lib/admin/audit-labels";
import {
  currentText,
  listSections,
  loadHistory,
  loadSection,
  searchTexts,
  textLocales,
  textState,
  type TextItem,
} from "@/lib/admin/texts";
import { MAX_PAGE_TEXT, MAX_SHORT_TEXT, sectionOf } from "@/lib/content/texts";
import { RestoreRevision, TextEditor } from "@/components/beheer/text-forms";
import nl from "@/i18n/dictionaries/nl";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Teksten" };

const localeLabels = { nl: "Nederlands", en: "Engels" } as const;
const actionLabels = { draft: "Concept opgeslagen", publish: "Gepubliceerd", unpublish: "Standaardtekst hersteld" } as const;

/** "titleLine1" → "Title line 1". */
function humanise(key: string): string {
  const words = key.replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Heading for a group of texts: the page title for pages, otherwise the key in words. */
function groupLabel(section: string, group: string): string {
  if (section === "pages") {
    const page = (nl.pages as Record<string, unknown>)[group];
    if (page && typeof page === "object" && "title" in page) return String(page.title);
    return "Algemeen";
  }
  return /^\d+$/.test(group) ? "Teksten" : humanise(group);
}

/** Groups texts by their second key part (e.g. "hero" in "home.hero.title"); single texts go under "Algemeen". */
function groupItems(items: TextItem[]) {
  const groups: { key: string; section: string; items: TextItem[] }[] = [];
  for (const item of items) {
    const parts = item.path.split(".");
    const section = parts[0];
    const key = parts.length > 2 ? parts[1] : parts.length === 2 && /^\d+$/.test(parts[1]) ? "0" : "";
    const id = `${section}.${key}`;
    let group = groups.find((g) => `${g.section}.${g.key}` === id);
    if (!group) groups.push((group = { key, section, items: [] }));
    group.items.push(item);
  }
  return groups;
}

function linkTo(params: Record<string, string | undefined>) {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
  return `/beheer/teksten${q.size ? `?${q}` : ""}`;
}

function TextCard({ item, canPublish, back }: { item: TextItem; canPublish: boolean; back: Record<string, string | undefined> }) {
  const label = item.path.split(".").slice(1).join(".") || item.path;
  return (
    <li className="rounded-card border border-line bg-paper p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-mono text-xs text-muted" title={item.path}>
          {humanise(label.split(".").pop() ?? label)} <span className="opacity-70">· {item.path}</span>
        </p>
        <NextLink
          href={linkTo({ ...back, geschiedenis: item.path })}
          prefetch={false}
          className="text-sm font-semibold text-accent underline-offset-4 hover:underline"
        >
          Geschiedenis
        </NextLink>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {textLocales.map((locale) => {
          const v = item[locale];
          return (
            <TextEditor
              key={locale}
              path={item.path}
              locale={locale}
              label={localeLabels[locale]}
              text={currentText(v)}
              original={v.original}
              published={v.published}
              state={textState(v)}
              long={item.long}
              max={item.long ? MAX_PAGE_TEXT : MAX_SHORT_TEXT}
              canPublish={canPublish}
            />
          );
        })}
      </div>
    </li>
  );
}

export default async function TextsPage({ searchParams }: PageProps<"/beheer/teksten">) {
  const { admin, db } = await requireAdmin("content.edit");
  const params = await searchParams;
  const canPublish = can(admin, "content.publish");
  const sections = await listSections(db);
  const search = typeof params.zoek === "string" ? params.zoek.trim().slice(0, 100) : "";
  const requested = typeof params.sectie === "string" ? params.sectie : "";
  const section = sections.find((s) => s.key === requested)?.key ?? (search ? "" : (sections[0]?.key ?? ""));
  const historyPath = typeof params.geschiedenis === "string" ? params.geschiedenis.slice(0, 200) : "";
  const back = { sectie: search ? undefined : section, zoek: search || undefined };

  const [result, history] = await Promise.all([
    search ? searchTexts(db, search) : section ? loadSection(db, section).then((items) => ({ items, more: false })) : null,
    historyPath ? loadHistory(db, historyPath) : null,
  ]);
  const labelOf = (key: string) => sections.find((s) => s.key === key)?.label ?? key;
  const items = (result?.items ?? []).filter((i) => sections.some((s) => s.key === sectionOf(i.path)));
  const drafts = items.reduce((n, i) => n + textLocales.filter((l) => textState(i[l]) === "draft").length, 0);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Teksten</h1>
        <p className="mt-2 max-w-3xl text-body">
          Pas de teksten van de website aan, in het Nederlands en het Engels. Een concept ziet alleen u; bezoekers zien
          een tekst pas na <strong>Publiceren</strong>. Met “Origineel herstellen” zet u de standaardtekst terug.
          {!canPublish && " U kunt concepten opslaan; een eigenaar of manager publiceert ze."}
        </p>
      </div>

      {sections.length === 0 ? (
        <p role="alert" className="rounded-card border border-line bg-paper p-5 text-body">
          De lijst met secties ontbreekt nog. Voer de SQL van stap 10 (20261224100000_content_sections.sql) uit in Supabase
          en laad deze pagina opnieuw.
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <aside className="flex min-w-0 flex-col gap-4">
            <form role="search" action="/beheer/teksten" className="flex flex-col gap-2">
              <label htmlFor="text-search" className="text-sm font-semibold">
                Zoek een tekst
              </label>
              <div className="flex gap-2 lg:flex-col">
                <input
                  id="text-search"
                  name="zoek"
                  type="search"
                  defaultValue={search}
                  placeholder="bijv. productietijd"
                  className="min-h-11 min-w-0 flex-1 rounded-card border border-line-strong bg-paper px-3.5 text-base outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
                />
                <button type="submit" className="min-h-11 cursor-pointer rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink">
                  Zoeken
                </button>
              </div>
            </form>
            <nav aria-label="Secties">
              <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
                {sections.map((s) => (
                  <li key={s.key} className="flex-none">
                    <NextLink
                      href={linkTo({ sectie: s.key })}
                      prefetch={false}
                      aria-current={!search && s.key === section ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 items-center rounded-card px-3 text-[15px] whitespace-nowrap lg:whitespace-normal",
                        !search && s.key === section ? "bg-sand font-semibold text-ink" : "text-body hover:bg-sand/60",
                      )}
                    >
                      {s.label}
                    </NextLink>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <div className="flex min-w-0 flex-col gap-6">
            {history && (
              <section aria-labelledby="history-title" className="rounded-card border border-line-strong bg-paper p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="history-title" className="text-lg font-bold">
                    Geschiedenis <span className="font-mono text-sm font-normal text-muted">{historyPath}</span>
                  </h2>
                  <NextLink href={linkTo(back)} prefetch={false} className="text-sm font-semibold text-accent underline-offset-4 hover:underline">
                    Sluiten
                  </NextLink>
                </div>
                {history.length === 0 ? (
                  <p className="mt-3 text-body">Deze tekst is nog niet aangepast.</p>
                ) : (
                  <ol className="mt-4 flex flex-col divide-y divide-line">
                    {history.map((r) => (
                      <li key={r.id} className="grid gap-2 py-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-start">
                        <div className="text-sm">
                          <p className="font-semibold">{actionLabels[r.action]}</p>
                          <p className="text-muted">
                            {localeLabels[r.locale]} · {formatDateTime(r.at)}
                            {r.by ? ` · ${r.by}` : ""}
                          </p>
                        </div>
                        <p className="text-sm whitespace-pre-line text-body">{r.value ?? "(standaardtekst)"}</p>
                        {r.value !== null && <RestoreRevision revision={r.id} />}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}

            {search && (
              <p className="text-body" role="status">
                {items.length === 0
                  ? `Geen teksten gevonden met “${search}”.`
                  : `${items.length}${result?.more ? "+" : ""} ${items.length === 1 ? "tekst" : "teksten"} met “${search}”${result?.more ? " (de eerste 40)" : ""}.`}{" "}
                <NextLink href={linkTo({ sectie: sections[0]?.key })} prefetch={false} className="font-semibold text-accent underline-offset-4 hover:underline">
                  Zoeken wissen
                </NextLink>
              </p>
            )}

            {!search && section && (
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-bold">{labelOf(section)}</h2>
                <span className="text-sm text-muted">
                  {items.length} {items.length === 1 ? "tekst" : "teksten"}
                  {drafts > 0 && ` · ${drafts} ${drafts === 1 ? "concept" : "concepten"} nog niet gepubliceerd`}
                </span>
              </div>
            )}

            {groupItems(items).map((group) => (
              <section key={`${group.section}.${group.key}`} aria-label={groupLabel(group.section, group.key)} className="flex flex-col gap-3">
                <h3 className="text-base font-bold text-muted">
                  {search && `${labelOf(group.section)} · `}
                  {group.key ? groupLabel(group.section, group.key) : "Algemeen"}
                </h3>
                <ul className="flex flex-col gap-3">
                  {group.items.map((item) => (
                    <TextCard key={item.path} item={item} canPublish={canPublish} back={back} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
