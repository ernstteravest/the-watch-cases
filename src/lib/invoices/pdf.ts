import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import type { InvoiceLine, InvoiceRow } from "@/lib/supabase/database.types";
import { invoiceAmounts } from "./amounts";

/**
 * The invoice or credit note as a PDF (A4), in the language of the order.
 * Everything comes from the invoice as issued (its own copy of buyer, seller
 * and amounts), so a PDF made later always shows the same.
 */

type Party = Record<string, string | null | undefined>;

const labels = {
  nl: {
    invoice: "Factuur", credit_note: "Creditnota", number: "Nummer", date: "Datum", order: "Bestelling", paid: "Betaald op",
    to: "Aan", description: "Omschrijving", quantity: "Aantal", price: "Prijs", amount: "Bedrag",
    excl: "Totaal excl. btw", vat: "Btw", total: "Totaal", kvk: "KvK", vatId: "Btw-nr.", iban: "IBAN",
    shipping: "Verzendkosten", discount: "Korting", credit: "Creditering",
    product: (name: string) => `${name}, leren horlogebox op maat`,
    reverse: (vat: string) => `Intracommunautaire levering, btw verlegd (art. 138 Btw-richtlijn 2006/112/EG). Btw-nummer afnemer: ${vat}.`,
    exempt: "Vrijgesteld van btw op grond van de kleineondernemersregeling (KOR).",
    credits: (n: string) => `Creditnota bij factuur ${n}.`,
    reason: "Reden",
    prices: "Alle bedragen in euro, inclusief btw tenzij anders vermeld.",
  },
  en: {
    invoice: "Invoice", credit_note: "Credit note", number: "Number", date: "Date", order: "Order", paid: "Paid on",
    to: "To", description: "Description", quantity: "Qty", price: "Price", amount: "Amount",
    excl: "Total excl. VAT", vat: "VAT", total: "Total", kvk: "Chamber of Commerce", vatId: "VAT no.", iban: "IBAN",
    shipping: "Shipping", discount: "Discount", credit: "Credit",
    product: (name: string) => `${name}, made-to-order leather watch box`,
    reverse: (vat: string) => `Intra-Community supply, VAT reverse charged (Art. 138 Directive 2006/112/EC). Customer VAT number: ${vat}.`,
    exempt: "Exempt from VAT under the Dutch small business scheme (KOR).",
    credits: (n: string) => `Credit note for invoice ${n}.`,
    reason: "Reason",
    prices: "All amounts in euros, including VAT unless stated otherwise.",
  },
} as const;

const countries: Record<string, { nl: string; en: string }> = {
  NL: { nl: "Nederland", en: "The Netherlands" },
  BE: { nl: "België", en: "Belgium" },
  DE: { nl: "Duitsland", en: "Germany" },
};

export function formatAmount(cents: number, locale: "nl" | "en"): string {
  return new Intl.NumberFormat(locale === "nl" ? "nl-NL" : "en-IE", { style: "currency", currency: "EUR" })
    .format(cents / 100)
    .replace(/\u00a0/g, " ");
}

export function formatDate(iso: string, locale: "nl" | "en"): string {
  return new Intl.DateTimeFormat(locale === "nl" ? "nl-NL" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" }).format(new Date(iso));
}

/** The description shown for a line. */
export function lineDescription(line: InvoiceLine, locale: "nl" | "en"): string {
  const t = labels[locale];
  if (line.description === "shipping") return t.shipping;
  if (line.description === "discount") return t.discount;
  if (line.description === "credit") return t.credit;
  return t.product(line.description);
}

const ink = rgb(0.14, 0.1, 0.07);
const muted = rgb(0.42, 0.38, 0.34);
const accent = rgb(0.47, 0.25, 0.13);
const line = rgb(0.85, 0.82, 0.78);

export async function invoicePdf(invoice: InvoiceRow, credited?: { number: string } | null): Promise<Uint8Array> {
  const locale = invoice.locale;
  const t = labels[locale];
  const seller = (invoice.seller ?? {}) as Party;
  const buyer = (invoice.buyer ?? {}) as Party;
  const amounts = invoiceAmounts(invoice);

  const doc = await PDFDocument.create();
  doc.setTitle(`${t[invoice.kind]} ${invoice.number}`);
  doc.setAuthor(String(seller.legal_name ?? ""));
  doc.setCreator("The Watch Cases");
  const page = doc.addPage([595.28, 841.89]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Standard PDF fonts only know Western European letters: replace the rest.
  const safe = (font: PDFFont, s: string) =>
    [...s.normalize("NFC")]
      .map((ch) => {
        try {
          font.encodeText(ch);
          return ch;
        } catch {
          const plain = ch.normalize("NFD").replace(/\p{M}/gu, "");
          try {
            font.encodeText(plain);
            return plain;
          } catch {
            return "?";
          }
        }
      })
      .join("");
  const text = (p: PDFPage, s: string, x: number, y: number, o: { font?: PDFFont; size?: number; color?: typeof ink; right?: boolean } = {}) => {
    const font = o.font ?? regular;
    const size = o.size ?? 9.5;
    const value = safe(font, s);
    const width = font.widthOfTextAtSize(value, size);
    p.drawText(value, { x: o.right ? x - width : x, y, size, font, color: o.color ?? ink });
  };
  const wrap = (s: string, font: PDFFont, size: number, max: number) => {
    const words = safe(font, s).split(/\s+/);
    const out: string[] = [];
    let current = "";
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > max && current) {
        out.push(current);
        current = w;
      } else current = next;
    }
    if (current) out.push(current);
    return out;
  };

  const left = 56;
  const right = 539;
  let y = 790;

  // Seller
  text(page, String(seller.trade_name || seller.legal_name || ""), left, y, { font: bold, size: 14, color: accent });
  y -= 18;
  const sellerLines = [
    seller.trade_name ? String(seller.legal_name) : null,
    String(seller.street ?? ""),
    [seller.postal_code, seller.city].filter(Boolean).join(" "),
    countries[String(seller.country ?? "NL")]?.[locale] ?? null,
    seller.email ? String(seller.email) : null,
    seller.phone ? String(seller.phone) : null,
  ].filter((l): l is string => !!l);
  for (const l of sellerLines) {
    text(page, l, left, y, { color: muted });
    y -= 12.5;
  }
  let ry = 772;
  for (const [label, value] of [
    [t.kvk, seller.kvk],
    [t.vatId, seller.vat_mode === "exempt" ? null : seller.vat_id],
    [t.iban, seller.iban],
  ] as const) {
    if (!value) continue;
    text(page, `${label} ${value}`, right, ry, { color: muted, right: true });
    ry -= 12.5;
  }

  // Title and details
  y = Math.min(y, ry) - 26;
  text(page, t[invoice.kind], left, y, { font: bold, size: 22 });
  y -= 30;
  const details: [string, string][] = [
    [t.number, invoice.number],
    [t.date, formatDate(invoice.issued_at, locale)],
    [t.order, String(buyer.order_number ?? "")],
  ];
  if (invoice.kind === "invoice" && buyer.paid_at) details.push([t.paid, formatDate(String(buyer.paid_at), locale)]);
  const detailsTop = y;
  for (const [label, value] of details) {
    text(page, label, 340, y, { color: muted });
    text(page, value, right, y, { right: true });
    y -= 13;
  }

  // Buyer
  let by = detailsTop;
  text(page, t.to, left, by, { color: muted });
  by -= 13;
  const buyerLines = [
    buyer.company ? String(buyer.company) : null,
    buyer.name ? String(buyer.name) : null,
    buyer.line1 ? String(buyer.line1) : null,
    buyer.line2 ? String(buyer.line2) : null,
    [buyer.postal_code, buyer.city].filter(Boolean).join(" ") || null,
    buyer.country ? (countries[String(buyer.country)]?.[locale] ?? String(buyer.country)) : null,
    buyer.vat_number ? `${t.vatId} ${buyer.vat_number}` : null,
  ].filter((l): l is string => !!l);
  for (const l of buyerLines) {
    text(page, l, left, by);
    by -= 12.5;
  }

  // Lines
  y = Math.min(y, by) - 28;
  const cols = { qty: 360, price: 450, amount: right };
  text(page, t.description, left, y, { font: bold, size: 9 });
  text(page, t.quantity, cols.qty, y, { font: bold, size: 9, right: true });
  text(page, t.price, cols.price, y, { font: bold, size: 9, right: true });
  text(page, t.amount, cols.amount, y, { font: bold, size: 9, right: true });
  y -= 7;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.7, color: line });
  y -= 15;
  for (const l of invoice.lines) {
    for (const [i, part] of wrap(lineDescription(l, locale), regular, 9.5, 270).entries()) {
      text(page, part, left, y);
      if (i === 0) {
        text(page, String(l.quantity), cols.qty, y, { right: true });
        text(page, formatAmount(l.unit_cents, locale), cols.price, y, { right: true });
        text(page, formatAmount(l.total_cents, locale), cols.amount, y, { right: true });
      }
      y -= 13;
    }
    y -= 3;
  }
  page.drawLine({ start: { x: left, y: y + 4 }, end: { x: right, y: y + 4 }, thickness: 0.7, color: line });
  y -= 14;

  // Totals
  const totals: [string, string, boolean][] = [
    [t.excl, formatAmount(amounts.excl, locale), false],
    [`${t.vat} ${String(amounts.rate).replace(".", locale === "nl" ? "," : ".")}%`, formatAmount(amounts.vat, locale), false],
    [t.total, formatAmount(amounts.incl, locale), true],
  ];
  for (const [label, value, strong] of totals) {
    text(page, label, cols.price - 10, y, { right: true, font: strong ? bold : regular, color: strong ? ink : muted, size: strong ? 11 : 9.5 });
    text(page, value, right, y, { right: true, font: strong ? bold : regular, size: strong ? 11 : 9.5 });
    y -= strong ? 16 : 13.5;
  }

  // Notes
  y -= 14;
  const notes: string[] = [];
  if (invoice.kind === "credit_note" && credited) notes.push(t.credits(credited.number));
  if (invoice.kind === "credit_note" && invoice.reason) notes.push(`${t.reason}: ${invoice.reason}`);
  if (invoice.vat_treatment === "reverse_charge") notes.push(t.reverse(String(buyer.vat_number ?? "")));
  if (invoice.vat_treatment === "exempt") notes.push(t.exempt);
  notes.push(t.prices);
  if (seller.footer) notes.push(String(seller.footer));
  for (const n of notes) {
    for (const part of wrap(n, regular, 9, right - left)) {
      text(page, part, left, y, { size: 9, color: muted });
      y -= 12;
    }
    y -= 3;
  }

  return doc.save();
}
