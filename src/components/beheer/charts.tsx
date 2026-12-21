import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Simple, accessible charts for the dashboard, rendered on the server.
 * One series each, so one colour and no legend; every bar has a tooltip
 * (hover or long-press) and each chart has a table view for exact numbers.
 */

const day = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" });
export const formatDay = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));

export function ColumnChart({
  title,
  points,
  format,
  unit,
}: {
  title: string;
  points: { day: string; value: number; label?: string }[];
  format: (n: number) => string;
  /** e.g. "per week" for long periods. */
  unit?: string;
}) {
  const max = Math.max(...points.map((p) => p.value), 0);
  const ticks = points.length > 1 ? [points[0]!, points[Math.floor(points.length / 2)]!, points.at(-1)!] : points;
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">{title}</span>
        {unit && <span className="text-muted">{unit}</span>}
      </figcaption>
      <div className="relative">
        <span className="absolute top-0 left-0 text-xs text-muted tabular-nums">{max > 0 ? format(max) : ""}</span>
        <div className="flex h-40 items-end gap-[2px] border-b border-line-strong pt-5" aria-hidden>
          {points.map((p) => (
            <div key={p.day} className="group relative flex h-full flex-1 items-end" title={`${p.label ?? formatDay(p.day)}: ${format(p.value)}`}>
              <div
                className="w-full rounded-t-[4px] bg-accent transition-colors group-hover:bg-accent-strong"
                style={{ height: max > 0 ? `${Math.max((p.value / max) * 100, p.value > 0 ? 2 : 0)}%` : "0%" }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted" aria-hidden>
          {ticks.map((t, i) => (
            <span key={`${t.day}-${i}`}>{t.label ?? formatDay(t.day)}</span>
          ))}
        </div>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">Als tabel</summary>
        <table className="mt-2 w-full text-left">
          <thead className="text-muted">
            <tr>
              <th scope="col" className="py-1 font-semibold">{unit?.includes("week") ? "Week vanaf" : "Dag"}</th>
              <th scope="col" className="py-1 text-right font-semibold">{title}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.day} className="border-t border-line">
                <td className="py-1">{p.label ?? formatDay(p.day)}</td>
                <td className="py-1 text-right tabular-nums">{format(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Ranked list with a proportional bar behind each row; shares are of `total` (or of the largest). */
export function RankList({
  title,
  items,
  total,
  empty = "Nog geen gegevens.",
  format = (n) => n.toLocaleString("nl-NL"),
}: {
  title: string;
  items: { label: string; n: number }[];
  total?: number;
  empty?: string;
  format?: (n: number) => string;
}) {
  const base = total && total > 0 ? total : Math.max(...items.map((i) => i.n), 1);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ol className="flex flex-col gap-1">
          {items.map((item) => {
            const share = Math.min(item.n / base, 1);
            return (
              <li key={item.label} className="relative overflow-hidden rounded-[4px] px-2.5 py-1.5 text-sm">
                <span aria-hidden className="absolute inset-y-0 left-0 bg-sand" style={{ width: `${share * 100}%` }} />
                <span className="relative flex justify-between gap-3">
                  <span className="min-w-0 truncate" title={item.label}>
                    {item.label}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {format(item.n)}
                    {total ? <span className="ml-1.5 text-muted">{Math.round(share * 100)}%</span> : null}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** One headline number with its change against the previous period. */
export function StatTile({ label, value, change, note }: { label: string; value: string; change?: number | null; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-line bg-paper p-4 sm:p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
      {change !== undefined && (
        <p className={cn("text-sm", change === null ? "text-muted" : change >= 0 ? "text-[#1f5a35]" : "text-accent-strong")}>
          {change === null ? "Geen vergelijking" : `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}% t.o.v. vorige periode`}
        </p>
      )}
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}
