import "server-only";
import { businessSchema, invoicingSchema, type BusinessSettings, type InvoicingSettings } from "@/lib/invoices/settings-schema";
import type { SessionDb } from "@/lib/supabase/session";

export type InvoiceSettings = { business: BusinessSettings | null; invoicing: InvoicingSettings | null };

/** Business details and VAT settings as saved (null when missing or no longer valid). Needs settings.read. */
export async function loadInvoiceSettings(db: SessionDb): Promise<InvoiceSettings> {
  const { data, error } = await db.from("site_settings").select("key, value").in("key", ["business", "invoicing"]);
  if (error) console.error("settings failed", error.code);
  const value = (key: string) => data?.find((r) => r.key === key)?.value;
  const business = businessSchema.safeParse(value("business"));
  const invoicing = invoicingSchema.safeParse(value("invoicing"));
  return { business: business.success ? business.data : null, invoicing: invoicing.success ? invoicing.data : null };
}
