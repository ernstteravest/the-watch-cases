import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { InvoiceRow } from "@/lib/supabase/database.types";
import { creditable, invoiceAmounts, vatIncluded } from "./amounts";
import { csvAmount, csvCell, csvDate, toCsv } from "./csv";
import { formatAmount, invoicePdf, lineDescription } from "./pdf";
import { businessSchema, invoicingSchema, settingsProblem } from "./settings-schema";

const invoice: InvoiceRow = {
  id: "i1", number: "2026-0001", kind: "invoice", order_id: "o1", credits_invoice_id: null,
  issued_at: "2026-12-21T10:00:00Z", locale: "nl", currency: "EUR",
  lines: [
    { description: "Duo", quantity: 1, unit_cents: 34900, total_cents: 34900 },
    { description: "shipping", quantity: 1, unit_cents: 1295, total_cents: 1295 },
  ],
  total_cents: 36195, vat_rate: 21, vat_cents: 6282, vat_treatment: "standard",
  buyer: { name: "Zoë Łukasz", line1: "Damrak 1", postal_code: "1012 LG", city: "Amsterdam", country: "NL", order_number: "TWC-2026-0001", paid_at: "2026-12-21T09:00:00Z" },
  seller: { legal_name: "The Watch Cases Amsterdam", street: "Teststraat 1", postal_code: "1000 AA", city: "Amsterdam", country: "NL", kvk: "12345678", vat_id: "NL000000000B01", vat_mode: "standard" },
  reason: null, created_by: null,
};

describe("amounts", () => {
  it("splits VAT out of amounts incl. VAT", () => {
    expect(vatIncluded(34900, 21)).toBe(6057);
    expect(vatIncluded(34900, 19)).toBe(5572);
    expect(vatIncluded(34900, 0)).toBe(0);
    expect(invoiceAmounts(invoice)).toEqual({ incl: 36195, vat: 6282, excl: 29913, rate: 21 });
    expect(invoiceAmounts({ total_cents: -12100, vat_cents: -2100, vat_rate: 21 }).excl).toBe(-10000);
  });

  it("knows what is left to credit", () => {
    expect(creditable(invoice, [])).toBe(36195);
    expect(creditable(invoice, [{ total_cents: -10000 }, { total_cents: -26195 }])).toBe(0);
  });
});

describe("csv", () => {
  it("writes Dutch amounts", () => {
    expect(csvAmount(34900)).toBe("349,00");
    expect(csvAmount(-1295)).toBe("-12,95");
    expect(csvAmount(5)).toBe("0,05");
  });

  it("quotes cells and blocks spreadsheet formulas", () => {
    expect(csvCell('Jansen; "BV"')).toBe('"Jansen; ""BV"""');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+31 6 1234")).toBe("'+31 6 1234");
    expect(csvCell("@sum")).toBe("'@sum");
    expect(csvCell(csvAmount(-1250))).toBe("-12,50");
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell(null)).toBe("");
    expect(csvCell(-5)).toBe("-5");
  });

  it("starts with a byte-order mark and uses semicolons", () => {
    expect(toCsv(["a", "b"], [["x", 1]])).toBe("\ufeffa;b\r\nx;1\r\n");
  });

  it("dates in Amsterdam time", () => {
    expect(csvDate("2026-12-31T23:30:00Z")).toBe("01-01-2027");
    expect(csvDate(null)).toBe("");
  });
});

describe("settings", () => {
  const business = { legal_name: "TWC", street: "Teststraat 1", postal_code: "1000 AA", city: "Amsterdam", country: "NL", kvk: "12345678", email: "a@b.nl" };

  it("checks business details", () => {
    expect(businessSchema.safeParse(business).success).toBe(true);
    expect(businessSchema.safeParse({ ...business, kvk: "1234" }).success).toBe(false);
    const vat = businessSchema.safeParse({ ...business, vat_id: "nl 0000.00000 b01", iban: "nl91 abna 0417 1643 00" });
    expect(vat.success && vat.data.vat_id).toBe("NL000000000B01");
    expect(vat.success && vat.data.iban).toBe("NL91ABNA0417164300");
    expect(businessSchema.safeParse({ ...business, vat_id: "123" }).success).toBe(false);
  });

  it("checks VAT settings and asks for a VAT number unless exempt", () => {
    const inv = invoicingSchema.parse({ vat_mode: "standard", rates: { NL: "21", BE: 21, DE: 19 }, reverse_charge_eu_business: false });
    expect(inv.rates.NL).toBe(21);
    expect(invoicingSchema.safeParse({ ...inv, rates: { ...inv.rates, DE: 40 } }).success).toBe(false);
    const b = businessSchema.parse(business);
    expect(settingsProblem(b, inv)).toContain("btw-nummer");
    expect(settingsProblem(b, { ...inv, vat_mode: "exempt" })).toBeNull();
    expect(settingsProblem(null, inv)).not.toBeNull();
  });
});

describe("pdf", () => {
  it("describes lines in the order's language", () => {
    expect(lineDescription(invoice.lines[1], "nl")).toBe("Verzendkosten");
    expect(lineDescription(invoice.lines[0], "en")).toContain("watch box");
    expect(formatAmount(-1295, "nl")).toBe("€ -12,95");
  });

  it("makes a one-page PDF, also with letters the PDF font doesn't have", async () => {
    const bytes = await invoicePdf(invoice);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Factuur 2026-0001");
    const credit = await invoicePdf({ ...invoice, kind: "credit_note", locale: "en", total_cents: -1000, vat_cents: -174, reason: "Scratch", vat_treatment: "reverse_charge" }, { number: "2026-0001" });
    expect((await PDFDocument.load(credit)).getTitle()).toBe("Credit note 2026-0001");
  });
});
