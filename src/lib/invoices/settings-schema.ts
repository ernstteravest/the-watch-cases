import { z } from "zod";

/**
 * Business details and VAT settings for invoices (/beheer/instellingen),
 * stored in site_settings under 'business' and 'invoicing'. The database
 * checks again that the required details are there before issuing an invoice.
 */

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || undefined).optional();

export const businessSchema = z
  .object({
    legal_name: text(120).min(2, "Vul de naam van het bedrijf in."),
    trade_name: optional(120),
    street: text(120).min(3, "Vul straat en huisnummer in."),
    postal_code: text(12).min(4, "Vul de postcode in."),
    city: text(80).min(2, "Vul de plaats in."),
    country: z.enum(["NL", "BE", "DE"]).default("NL"),
    kvk: text(8).regex(/^\d{8}$/, "Een KvK-nummer heeft 8 cijfers."),
    vat_id: optional(20)
      .transform((v) => v?.replace(/[\s.]/g, "").toUpperCase())
      .refine((v) => !v || /^[A-Z]{2}[0-9A-Z]{8,12}$/.test(v), "Vul een geldig btw-nummer in, bijv. NL123456789B01."),
    iban: optional(40)
      .transform((v) => v?.replace(/\s/g, "").toUpperCase())
      .refine((v) => !v || /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v), "Vul een geldig IBAN in."),
    email: text(254).email("Vul een geldig e-mailadres in."),
    phone: optional(30),
  });

const rate = z.coerce.number().min(0, "Tussen 0 en 30.").max(30, "Tussen 0 en 30.").multipleOf(0.5, "In stappen van 0,5.");

export const invoicingSchema = z.object({
  vat_mode: z.enum(["standard", "exempt"]),
  rates: z.object({ NL: rate, BE: rate, DE: rate }),
  reverse_charge_eu_business: z.boolean(),
  footer: optional(300),
});

export type BusinessSettings = z.output<typeof businessSchema>;
export type InvoicingSettings = z.output<typeof invoicingSchema>;

/** A btw-nummer is needed unless the business uses the small-business scheme (KOR). */
export function settingsProblem(business: BusinessSettings | null, invoicing: InvoicingSettings | null): string | null {
  if (!business) return "De bedrijfsgegevens zijn nog niet ingevuld.";
  if (!invoicing) return "De btw-instellingen zijn nog niet ingevuld.";
  if (invoicing.vat_mode === "standard" && !business.vat_id) return "Vul het btw-nummer in (of kies de kleineondernemersregeling).";
  return null;
}
