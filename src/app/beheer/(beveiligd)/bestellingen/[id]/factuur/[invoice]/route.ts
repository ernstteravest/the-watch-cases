import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { invoicePdf } from "@/lib/invoices/pdf";
import type { InvoiceRow } from "@/lib/supabase/database.types";

/** The invoice or credit note as a PDF (orders.read), always generated from the invoice as issued. */
export async function GET(_req: Request, { params }: RouteContext<"/beheer/bestellingen/[id]/factuur/[invoice]">) {
  const { db } = await requireAdmin("orders.read");
  const { id, invoice: invoiceId } = await params;
  if (!z.guid().safeParse(id).success || !z.guid().safeParse(invoiceId).success) return new Response("Niet gevonden", { status: 404 });
  const { data } = await db.from("invoices").select("*").eq("id", invoiceId).eq("order_id", id).maybeSingle();
  if (!data) return new Response("Niet gevonden", { status: 404 });
  const invoice = data as InvoiceRow;
  const credited = invoice.credits_invoice_id
    ? (await db.from("invoices").select("number").eq("id", invoice.credits_invoice_id).maybeSingle()).data
    : null;
  const pdf = await invoicePdf(invoice, credited);
  const name = `${invoice.kind === "invoice" ? "factuur" : "creditnota"}-${invoice.number}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${name}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
