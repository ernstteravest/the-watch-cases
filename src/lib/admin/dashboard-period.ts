/**
 * Dashboard periods, counted in whole days in Amsterdam time
 * ("7 days" = today and the 6 days before). Pure, so it can be tested.
 */
export const periods = {
  "7": { label: "7 dagen", days: 7 },
  "30": { label: "30 dagen", days: 30 },
  "90": { label: "90 dagen", days: 90 },
  "365": { label: "12 maanden", days: 365 },
} as const;
export type PeriodKey = keyof typeof periods;
export const isPeriodKey = (v: unknown): v is PeriodKey => typeof v === "string" && v in periods;

const TZ = "Europe/Amsterdam";

/** Minutes Amsterdam is ahead of UTC at a given moment (60 in winter, 120 in summer). */
function offsetMinutes(at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!);
  return Math.round((wall - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

/** Midnight in Amsterdam, `daysAgo` days before today's date there. */
export function amsterdamMidnight(daysAgo: number, now = new Date()): Date {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now).split("-").map(Number);
  const utcMidnight = Date.UTC(y!, m! - 1, d! - daysAgo);
  // Use the offset at that moment, so periods across summer/winter time stay correct.
  return new Date(utcMidnight - offsetMinutes(new Date(utcMidnight)) * 60000);
}

/** From the start of the first day up to now. */
export function periodRange(key: PeriodKey, now = new Date()): { from: Date; to: Date } {
  return { from: amsterdamMidnight(periods[key].days - 1, now), to: now };
}

/** Percentage change, or null when there is nothing to compare with. */
export function change(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Daily values → weekly totals (for long periods), labelled by the first day of each week. */
export function toWeeks<T extends { day: string }>(days: T[], sum: (rows: T[]) => Omit<T, "day">): T[] {
  const weeks: T[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const chunk = days.slice(i, i + 7);
    weeks.push({ day: chunk[0]!.day, ...sum(chunk) } as T);
  }
  return weeks;
}
