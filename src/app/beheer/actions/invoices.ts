"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/request-info";
import { formatEuro, parseEuros } from "@/lib/orders/admin-rules";
import type { SessionDb } from "@/lib/supabase/session";

export type InvoiceFormState = { error?: string; message?: string };

const failed = { error: "Dat is niet gelukt. Probeer het opnieuw." };
const page = (orderId: string) => `/beheer/bestellingen/${orderId}`;

async function audit(db: SessionDb, action: string, orderId: string, details: Record<string, string | number>) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: "order", p_entity_id: orderId, p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

/** Issues the invoice for a paid order that doesn't have one yet (orders.manage). */
export async function issueInvoice(_prev: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  const { db } = await requireAdmin("orders.manage");
  const orderId = z.guid().safeParse(form.get("order"));
  if (!orderId.success) return { error: "Ongeldige aanvraag." };
  const { data: id, error } = await db.rpc("issue_invoice", { p_order: orderId.data });
  if (error || !id) {
    console.error("issue invoice failed", error?.code, error?.message);
    if (error?.message.includes("Business details")) return { error: "Vul eerst de bedrijfsgegevens en btw-instellingen in (Instellingen)." };
    if (error?.message.includes("paid")) return { error: "Alleen betaalde bestellingen krijgen een factuur." };
    if (error?.message.includes("add up")) return { error: "De bedragen van deze bestelling kloppen niet; neem contact op met de ontwikkelaar." };
    return failed;
  }
  const { data: invoice } = await db.from("invoices").select("number").eq("id", id).maybeSingle();
  await audit(db, "invoice.issued", orderId.data, { invoice: invoice?.number ?? "" });
  revalidatePath(page(orderId.data));
  return { message: `Factuur ${invoice?.number ?? ""} gemaakt.` };
}

/** A credit note for (part of) an invoice, e.g. after a refund (orders.refund). */
export async function issueCreditNote(_prev: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  const { db } = await requireAdmin("orders.refund");
  const invoiceId = z.guid().safeParse(form.get("invoice"));
  if (!invoiceId.success) return { error: "Ongeldige aanvraag." };
  const cents = parseEuros(String(form.get("amount") ?? ""));
  if (cents === null || cents <= 0) return { error: "Vul een geldig bedrag in, bijvoorbeeld 49,95." };
  const reason = String(form.get("reason") ?? "").replace(/\s+/g, " ").trim();
  if (!reason) return { error: "Vul een reden in; die staat op de creditnota." };
  if (reason.length > 300) return { error: "De reden mag maximaal 300 tekens zijn." };

  const { data: invoice } = await db.from("invoices").select("order_id, number").eq("id", invoiceId.data).maybeSingle();
  if (!invoice) return { error: "Factuur niet gevonden." };
  const { data: id, error } = await db.rpc("issue_credit_note", { p_invoice: invoiceId.data, p_amount_cents: cents, p_reason: reason });
  if (error || !id) {
    console.error("credit note failed", error?.code, error?.message);
    if (error?.code === "23514") return { error: "Het bedrag is hoger dan wat nog gecrediteerd kan worden." };
    if (error?.code === "42501") return { error: "U mag geen creditnota's maken." };
    return failed;
  }
  const { data: credit } = await db.from("invoices").select("number").eq("id", id).maybeSingle();
  await audit(db, "invoice.credit_note", invoice.order_id, { invoice: credit?.number ?? "", amount_cents: cents });
  revalidatePath(page(invoice.order_id));
  return { message: `Creditnota ${credit?.number ?? ""} van ${formatEuro(cents)} gemaakt.` };
}
