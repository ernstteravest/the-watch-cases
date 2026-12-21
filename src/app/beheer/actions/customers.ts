"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/request-info";
import type { Json } from "@/lib/supabase/database.types";
import { createAdminClient } from "@/lib/supabase/server";
import type { SessionDb } from "@/lib/supabase/session";

export type CustomerFormState = { error?: string; message?: string };

const failed = { error: "Dat is niet gelukt. Probeer het opnieuw." };
const page = (id: string) => `/beheer/klanten/${id}`;
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null);

async function authorise(permission: "customers.manage" | "customers.delete") {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin(permission);
}

/** The log names the customer by id only: no personal data in the audit log. */
async function audit(db: SessionDb, action: string, customerId: string, details: Json = {}) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: "customer", p_entity_id: customerId, p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

export async function updateCustomer(_prev: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { db } = await authorise("customers.manage");
  const parsed = z
    .object({
      id: z.guid(),
      first_name: optionalText(60),
      last_name: optionalText(80),
      phone: optionalText(30).refine((v) => !v || /^[+()\d\s-]{6,30}$/.test(v), "phone"),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return parsed.error.issues.some((i) => i.message === "phone") ? { error: "Vul een geldig telefoonnummer in." } : { error: "Controleer de velden." };
  }
  const { id, ...change } = parsed.data;
  const { data, error } = await db.from("customers").update(change).eq("id", id).is("anonymized_at", null).select("id");
  if (error || !data?.length) return failed;
  await audit(db, "customer.updated", id);
  revalidatePath(page(id));
  return { message: "Klantgegevens opgeslagen. Bestaande bestellingen en facturen veranderen niet." };
}

export async function registerRequest(_prev: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { db } = await authorise("customers.manage");
  const parsed = z
    .object({
      customer: z.guid(),
      type: z.enum(["access", "erasure", "rectification", "objection", "restriction", "portability"]),
      notes: optionalText(5000),
      received: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Kies het soort verzoek." };
  const { data: customer } = await db.from("customers").select("email").eq("id", parsed.data.customer).maybeSingle();
  if (!customer) return { error: "Klant niet gevonden." };
  // The answer period is one month from receipt.
  const received = parsed.data.received ? new Date(`${parsed.data.received}T12:00:00Z`) : new Date();
  if (received.getTime() > Date.now() + 864e5) return { error: "De ontvangstdatum ligt in de toekomst." };
  const due = new Date(received);
  due.setUTCMonth(due.getUTCMonth() + 1);
  const { error } = await db.from("data_requests").insert({
    customer_id: parsed.data.customer,
    email: customer.email,
    type: parsed.data.type,
    notes: parsed.data.notes,
    received_at: received.toISOString(),
    due_at: due.toISOString(),
  });
  if (error) return failed;
  await audit(db, "privacy.request_registered", parsed.data.customer, { request: parsed.data.type });
  revalidatePath(page(parsed.data.customer));
  return { message: "Verzoek geregistreerd. Beantwoord het binnen een maand." };
}

export async function updateRequest(_prev: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { admin, db } = await authorise("customers.manage");
  const parsed = z
    .object({ id: z.guid(), customer: z.guid(), status: z.enum(["open", "in_progress", "completed", "rejected"]), notes: optionalText(5000) })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Ongeldige aanvraag." };
  const done = parsed.data.status === "completed" || parsed.data.status === "rejected";
  const { data, error } = await db
    .from("data_requests")
    .update({ status: parsed.data.status, notes: parsed.data.notes, completed_at: done ? new Date().toISOString() : null, handled_by: admin.id })
    .eq("id", parsed.data.id)
    .select("id");
  if (error || !data?.length) return failed;
  await audit(db, "privacy.request_updated", parsed.data.customer, { status: parsed.data.status });
  revalidatePath(page(parsed.data.customer));
  return { message: "Verzoek bijgewerkt." };
}

/** GDPR erasure (customers.delete): personal data removed, invoices kept as issued. */
export async function anonymizeCustomer(_prev: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { admin, db } = await authorise("customers.delete");
  const id = z.guid().safeParse(form.get("customer"));
  if (!id.success) return { error: "Ongeldige aanvraag." };
  if (String(form.get("confirm") ?? "").trim().toUpperCase() !== "ANONIMISEREN") return { error: "Typ ANONIMISEREN om te bevestigen." };

  const { data: logos, error } = await db.rpc("anonymize_customer", { p_customer: id.data });
  if (error) {
    console.error("anonymize failed", error.code);
    if (error.message.includes("open order")) return { error: "Deze klant heeft nog een lopende bestelling. Rond die eerst af (afgeleverd, geannuleerd of terugbetaald)." };
    if (error.code === "42501") return { error: "U mag klanten niet anonimiseren." };
    return failed;
  }
  // Logo files are in a private bucket only the server can reach.
  let logoProblem = false;
  if (logos?.length) {
    const service = createAdminClient();
    const { error: removeError } = service ? await service.storage.from("order-logos").remove(logos) : { error: new Error("no secret key") };
    if (removeError) {
      logoProblem = true;
      // The paths are no longer in the database: keep them in the server log so they can be removed by hand.
      console.error("could not remove logos after anonymising", removeError.message, logos);
    }
  }
  // Open erasure requests for this customer are now done.
  await db
    .from("data_requests")
    .update({ status: "completed", completed_at: new Date().toISOString(), handled_by: admin.id })
    .eq("customer_id", id.data)
    .eq("type", "erasure")
    .in("status", ["open", "in_progress"]);
  await audit(db, "customer.anonymized", id.data, { logos: logos?.length ?? 0 });
  revalidatePath(page(id.data));
  revalidatePath("/beheer/klanten");
  return logoProblem
    ? { error: "De gegevens zijn verwijderd, maar de logobestanden konden niet worden gewist. Meld dit de ontwikkelaar: de bestandsnamen staan in het serverlogboek van Vercel." }
    : { message: "De persoonsgegevens van deze klant zijn verwijderd. Facturen blijven 7 jaar bewaard (wettelijke plicht)." };
}
