import { can, requireAdmin } from "@/lib/admin/auth";
import { rangeFromParams, type ExportRange } from "@/lib/admin/export-period";
import { invoiceAmounts } from "@/lib/invoices/amounts";
import { csvAmount, csvDate, toCsv, type Cell } from "@/lib/invoices/csv";
import { statusLabels } from "@/lib/orders/admin-rules";
import type { InvoiceRow, OrderStatus } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

/**
 * CSV exports for the accountant (orders.read) and the customer list
 * (customers.export). Read with the administrator's own rights.
 */

const kinds = {
  facturen: "orders.read",
  betalingen: "orders.read",
  bestellingen: "orders.read",
  klanten: "customers.export",
} as const;
type Kind = keyof typeof kinds;

const PAGE = 1000;
const MAX = 50_000;

/** Supabase returns at most 1000 rows per request: fetch page by page. */
async function all<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

const treatments = { standard: "Btw", reverse_charge: "Btw verlegd (ICL)", exempt: "Vrijgesteld (KOR)" } as const;
const paymentStatus: Record<string, string> = { pending: "In behandeling", succeeded: "Gelukt", failed: "Mislukt", cancelled: "Geannuleerd" };
const name = (p: Record<string, unknown> | null) => (p ? String(p.name ?? "") : "");

async function invoicesCsv(db: SessionDb, r: ExportRange) {
  const rows = await all<InvoiceRow>((a, b) =>
    db.from("invoices").select("*").gte("issued_at", r.from.toISOString()).lt("issued_at", r.to.toISOString()).order("number").range(a, b) as never,
  );
  const numbers = new Map(rows.map((i) => [i.id, i.number]));
  const missing = rows.filter((i) => i.credits_invoice_id && !numbers.has(i.credits_invoice_id)).map((i) => i.credits_invoice_id!);
  if (missing.length) {
    const { data } = await db.from("invoices").select("id, number").in("id", missing);
    for (const i of data ?? []) numbers.set(i.id, i.number);
  }
  return toCsv(
    ["Nummer", "Soort", "Datum", "Bestelling", "Klant", "Bedrijf", "Btw-nummer klant", "Land", "Btw-behandeling", "Btw-tarief", "Excl. btw", "Btw", "Incl. btw", "Bij factuur", "Reden"],
    rows.map((i): Cell[] => {
      const buyer = (i.buyer ?? {}) as Record<string, unknown>;
      const a = invoiceAmounts(i);
      return [
        i.number, i.kind === "invoice" ? "Factuur" : "Creditnota", csvDate(i.issued_at), String(buyer.order_number ?? ""),
        name(buyer), String(buyer.company ?? ""), String(buyer.vat_number ?? ""), String(buyer.country ?? ""),
        treatments[i.vat_treatment], `${String(a.rate).replace(".", ",")}%`, csvAmount(a.excl), csvAmount(a.vat), csvAmount(a.incl),
        i.credits_invoice_id ? (numbers.get(i.credits_invoice_id) ?? "") : "", i.reason ?? "",
      ];
    }),
  );
}

async function paymentsCsv(db: SessionDb, r: ExportRange) {
  const rows = await all<{ created_at: string; order_id: string; kind: string; method: string | null; status: string; amount_cents: number; provider_ref: string; reason: string | null }>((a, b) =>
    db.from("payments").select("created_at, order_id, kind, method, status, amount_cents, provider_ref, reason")
      .gte("created_at", r.from.toISOString()).lt("created_at", r.to.toISOString()).order("created_at").range(a, b) as never,
  );
  const orderIds = [...new Set(rows.map((p) => p.order_id))];
  const numbers = new Map<string, string>();
  for (let i = 0; i < orderIds.length; i += 200) {
    const { data } = await db.from("orders").select("id, order_number").in("id", orderIds.slice(i, i + 200));
    for (const o of data ?? []) numbers.set(o.id, o.order_number);
  }
  return toCsv(
    ["Datum", "Bestelling", "Soort", "Methode", "Status", "Bedrag", "Kenmerk", "Reden"],
    rows.map((p): Cell[] => [
      csvDate(p.created_at), numbers.get(p.order_id) ?? "", p.kind === "payment" ? "Betaling" : "Terugbetaling", p.method ?? "",
      paymentStatus[p.status] ?? p.status, csvAmount(p.kind === "refund" ? -p.amount_cents : p.amount_cents), p.provider_ref, p.reason ?? "",
    ]),
  );
}

async function ordersCsv(db: SessionDb, r: ExportRange) {
  const rows = await all<{ id: string; order_number: string; created_at: string; status: OrderStatus; paid_at: string | null; subtotal_cents: number; shipping_cents: number; discount_cents: number; discount_code: string | null; total_cents: number; shipping_country: string }>((a, b) =>
    db.from("orders").select("id, order_number, created_at, status, paid_at, subtotal_cents, shipping_cents, discount_cents, discount_code, total_cents, shipping_country")
      .gte("created_at", r.from.toISOString()).lt("created_at", r.to.toISOString()).neq("status", "pending_payment").order("created_at").range(a, b) as never,
  );
  const invoiceNumbers = new Map<string, string>();
  const ids = rows.map((o) => o.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("invoices").select("order_id, number").eq("kind", "invoice").in("order_id", ids.slice(i, i + 200));
    for (const inv of data ?? []) invoiceNumbers.set(inv.order_id, inv.number);
  }
  return toCsv(
    ["Bestelnummer", "Besteld op", "Status", "Betaald op", "Land", "Subtotaal", "Verzending", "Korting", "Kortingscode", "Totaal", "Factuur"],
    rows.map((o): Cell[] => [
      o.order_number, csvDate(o.created_at), statusLabels[o.status], csvDate(o.paid_at), o.shipping_country,
      csvAmount(o.subtotal_cents), csvAmount(o.shipping_cents), csvAmount(-o.discount_cents), o.discount_code ?? "", csvAmount(o.total_cents), invoiceNumbers.get(o.id) ?? "",
    ]),
  );
}

async function customersCsv(db: SessionDb, r: ExportRange) {
  const rows = await all<{ id: string; email: string; first_name: string | null; last_name: string | null; phone: string | null; created_at: string }>((a, b) =>
    db.from("customers").select("id, email, first_name, last_name, phone, created_at").is("anonymized_at", null)
      .gte("created_at", r.from.toISOString()).lt("created_at", r.to.toISOString()).order("created_at").range(a, b) as never,
  );
  return toCsv(
    ["E-mail", "Voornaam", "Achternaam", "Telefoon", "Klant sinds"],
    rows.map((c): Cell[] => [c.email, c.first_name ?? "", c.last_name ?? "", c.phone ?? "", csvDate(c.created_at)]),
  );
}

export async function GET(request: Request, { params }: RouteContext<"/beheer/export/[soort]">) {
  const { soort } = await params;
  if (!(soort in kinds)) return new Response("Niet gevonden", { status: 404 });
  const kind = soort as Kind;
  const { admin, db } = await requireAdmin(kinds[kind]);
  if (!can(admin, kinds[kind])) return new Response("Geen toegang", { status: 403 });
  const range = rangeFromParams(new URL(request.url).searchParams);
  if (!range) return new Response("Kies een geldige periode (maximaal 3 jaar).", { status: 400 });

  let csv: string;
  try {
    csv =
      kind === "facturen" ? await invoicesCsv(db, range)
      : kind === "betalingen" ? await paymentsCsv(db, range)
      : kind === "bestellingen" ? await ordersCsv(db, range)
      : await customersCsv(db, range);
  } catch (e) {
    console.error("export failed", kind, e instanceof Error ? e.message : e);
    return new Response("De export is niet gelukt. Probeer het opnieuw.", { status: 500 });
  }

  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(d);
  const last = new Date(range.to.getTime() - 1);
  await db.rpc("log_admin_action", {
    p_action: "export.downloaded",
    p_entity: "export",
    p_entity_id: kind,
    p_details: { export: kind, period: `${day(range.from)} t/m ${day(last)}` },
  });
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${kind}-${day(range.from)}-tm-${day(last)}.csv"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
