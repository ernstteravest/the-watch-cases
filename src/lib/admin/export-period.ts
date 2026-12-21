/**
 * Periods for the CSV exports, as whole days in Amsterdam time. `to` is
 * exclusive (the first moment after the period).
 */

export const exportPresets = {
  maand: "Deze maand",
  vorigemaand: "Vorige maand",
  kwartaal: "Dit kwartaal",
  vorigkwartaal: "Vorig kwartaal",
  jaar: "Dit jaar",
  vorigjaar: "Vorig jaar",
} as const;
export type ExportPreset = keyof typeof exportPresets;
export const isExportPreset = (v: unknown): v is ExportPreset => typeof v === "string" && v in exportPresets;

/** Minutes Amsterdam is ahead of UTC at this moment (60 or 120). */
function offsetMinutes(date: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** Midnight at the start of this day in Amsterdam (month may overflow, e.g. 13 → January next year). */
export function amsterdamStart(year: number, month: number, day: number): Date {
  const guess = Date.UTC(year, month - 1, day);
  let t = guess - offsetMinutes(new Date(guess)) * 60000;
  t = guess - offsetMinutes(new Date(t)) * 60000;
  return new Date(t);
}

/** Today's date in Amsterdam. */
function amsterdamToday(now: Date) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(now).split("-").map(Number);
  return { y, m, d };
}

export type ExportRange = { from: Date; to: Date; label: string };

export function presetRange(preset: ExportPreset, now = new Date()): ExportRange {
  const { y, m } = amsterdamToday(now);
  const q = Math.floor((m - 1) / 3);
  const label = exportPresets[preset];
  switch (preset) {
    case "maand":
      return { from: amsterdamStart(y, m, 1), to: amsterdamStart(y, m + 1, 1), label };
    case "vorigemaand":
      return { from: amsterdamStart(y, m - 1, 1), to: amsterdamStart(y, m, 1), label };
    case "kwartaal":
      return { from: amsterdamStart(y, q * 3 + 1, 1), to: amsterdamStart(y, q * 3 + 4, 1), label };
    case "vorigkwartaal":
      return { from: amsterdamStart(y, q * 3 - 2, 1), to: amsterdamStart(y, q * 3 + 1, 1), label };
    case "jaar":
      return { from: amsterdamStart(y, 1, 1), to: amsterdamStart(y + 1, 1, 1), label };
    case "vorigjaar":
      return { from: amsterdamStart(y - 1, 1, 1), to: amsterdamStart(y, 1, 1), label };
  }
}

const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A chosen period "van" to "tot" (both included), at most 3 years; null when invalid. */
export function customRange(from: string, to: string): ExportRange | null {
  const a = isoDate.exec(from);
  const b = isoDate.exec(to);
  if (!a || !b) return null;
  const start = amsterdamStart(+a[1], +a[2], +a[3]);
  const end = amsterdamStart(+b[1], +b[2], +b[3] + 1);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  if (end.getTime() - start.getTime() > 3 * 366 * 864e5) return null;
  return { from: start, to: end, label: `${from} t/m ${to}` };
}

/** Period from the query string: ?periode=… or ?van=…&tot=… */
export function rangeFromParams(params: URLSearchParams, now = new Date()): ExportRange | null {
  const preset = params.get("periode");
  if (isExportPreset(preset)) return presetRange(preset, now);
  return customRange(params.get("van") ?? "", params.get("tot") ?? "");
}
