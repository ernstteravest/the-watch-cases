import type { InvoiceRow } from "@/lib/supabase/database.types";

/** Amounts on an invoice: incl. VAT, VAT and excl. VAT (negative on a credit note). */
export function invoiceAmounts(inv: Pick<InvoiceRow, "total_cents" | "vat_cents" | "vat_rate">) {
  return { incl: inv.total_cents, vat: inv.vat_cents, excl: inv.total_cents - inv.vat_cents, rate: Number(inv.vat_rate) };
}

/** VAT contained in an amount incl. VAT, rounded to the cent. */
export function vatIncluded(cents: number, rate: number): number {
  return Math.round((cents * rate) / (100 + rate));
}

/** What is left to credit on an invoice after earlier credit notes. */
export function creditable(invoice: Pick<InvoiceRow, "total_cents">, creditNotes: Pick<InvoiceRow, "total_cents">[]): number {
  return Math.max(0, invoice.total_cents + creditNotes.reduce((sum, c) => sum + c.total_cents, 0));
}
