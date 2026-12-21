/**
 * CSV for the accountant: semicolons and decimal commas (how Dutch Excel
 * opens it), UTF-8 with a byte-order mark so accents show correctly.
 */

export type Cell = string | number | null | undefined;

/** Cents as an amount with a decimal comma: 34900 → "349,00", -1295 → "-12,95". */
export function csvAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/** One cell: quoted when needed, and never read as a formula by a spreadsheet. */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "number" ? String(value) : value;
  // Spreadsheet formula injection: =, +, -, @, tab or carriage return at the start.
  // A plain amount such as -12,50 is safe and must stay a number in Excel.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s) && !/^-\d+(,\d+)?$/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: Cell[][]): string {
  return "\ufeff" + [header, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";
}

/** Date in Amsterdam time as dd-mm-jjjj. */
export function csvDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
}
