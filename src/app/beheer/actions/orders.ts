"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/request-info";
import { orderShippedEmail } from "@/lib/email/order-shipped";
import { sendEmail } from "@/lib/email/send";
import {
  carrierLabel,
  moneySummary,
  orderErrorMessage,
  parseEuros,
  refundableStatuses,
  staffCanStep,
  statusAfterFullRefund,
} from "@/lib/orders/admin-rules";
import { notifyProblem } from "@/lib/notifications/notify";
import { checkoutPaymentIntent, createStripeRefund, stripeStatus } from "@/lib/payments/stripe";
import { createAdminClient, type Db } from "@/lib/supabase/server";
import type { Carrier, Json, OrderStatus, Permission } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type OrderFormState = { error?: string; message?: string };

const idSchema = z.guid();
const STALE = "De bestelling is intussen gewijzigd. Vernieuw de pagina.";

const orderPath = (id: string) => `/beheer/bestellingen/${id}`;
function refresh(id: string) {
  revalidatePath(orderPath(id));
  revalidatePath("/beheer/bestellingen");
}

/** Writes to the audit log as the signed-in administrator (the database fills in who). */
async function audit(db: SessionDb, action: string, orderId: string, details: Json = {}) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: "order", p_entity_id: orderId, p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

/** Same site, signed in with two-step login, and the given permission. Returns the order id from the form. */
async function authorise(form: FormData, permission: Permission) {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  const ctx = await requireAdmin(permission);
  const id = idSchema.safeParse(form.get("orderId"));
  if (!id.success) throw new Error("Ongeldige aanvraag.");
  return { ...ctx, orderId: id.data };
}

async function currentOrder(db: SessionDb, id: string) {
  const { data } = await db
    .from("orders")
    .select("id, order_number, status, locale, total_cents, payment_reference, carrier, tracking_code, tracking_url, customer_id")
    .eq("id", id)
    .maybeSingle();
  return data;
}

// ─────────────────────────── Status steps ───────────────────────────
const stepSchema = z.object({
  from: z.enum(["pending_payment", "paid", "in_production", "shipped", "delivered"]),
  to: z.enum(["paid", "in_production", "delivered", "cancelled"]),
  reason: z.string().trim().max(500).optional(),
});

/** Production steps and their undo (not shipping: that has its own form). */
export async function changeOrderStatus(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { db, orderId } = await authorise(form, "orders.manage");
  const parsed = stepSchema.safeParse({
    from: form.get("from"),
    to: form.get("to"),
    reason: form.get("reason") ?? undefined,
  });
  if (!parsed.success || !staffCanStep(parsed.data.from, parsed.data.to)) return { error: "Deze stap is niet mogelijk." };
  const { from, to, reason } = parsed.data;
  if (to === "cancelled" && !reason) return { error: "Vul een reden in." };

  const { data, error } = await db
    .from("orders")
    .update({ status: to, ...(to === "cancelled" ? { cancel_reason: reason } : {}) })
    .eq("id", orderId)
    .eq("status", from)
    .select("id");
  if (error) return { error: orderErrorMessage(error.message) };
  if (!data?.length) return { error: STALE };

  await audit(db, to === "cancelled" ? "order.cancelled" : "order.status_changed", orderId, { from, to, ...(reason ? { reason } : {}) });
  refresh(orderId);
  return { message: to === "cancelled" ? "Bestelling geannuleerd." : "Status bijgewerkt." };
}

// ─────────────────────────── Shipping ───────────────────────────
const trackingSchema = z
  .object({
    carrier: z.enum(["postnl", "dhl", "dpd", "ups", "gls", "other"], { message: "Kies een vervoerder." }),
    trackingCode: z
      .string()
      .trim()
      .max(60, "De track & trace-code is te lang.")
      .regex(/^[A-Za-z0-9 -]*$/, "Gebruik alleen letters, cijfers, spaties en streepjes in de code."),
    trackingUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "De link moet met https:// beginnen."),
  })
  .refine((v) => v.carrier === "other" || v.trackingCode.length >= 3, {
    message: "Vul de track & trace-code in.",
    path: ["trackingCode"],
  });

function readTracking(form: FormData) {
  return trackingSchema.safeParse({
    carrier: form.get("carrier"),
    trackingCode: form.get("trackingCode") ?? "",
    trackingUrl: form.get("trackingUrl") ?? "",
  });
}

/** Sends "your order is on its way" and notes when it was sent. */
async function sendShippedEmail(db: SessionDb, orderId: string): Promise<"sent" | "skipped" | "failed"> {
  const order = await currentOrder(db, orderId);
  if (!order) return "failed";
  const { data: customer } = await db.from("customers").select("email, first_name").eq("id", order.customer_id).maybeSingle();
  if (!customer) return "failed";
  const result = await sendEmail(
    orderShippedEmail({
      locale: order.locale,
      to: customer.email,
      firstName: customer.first_name ?? "",
      orderNumber: order.order_number,
      carrier: carrierLabel(order.carrier as Carrier | null),
      trackingCode: order.tracking_code,
      trackingUrl: order.tracking_url,
    }),
  );
  if (result === "sent") {
    // Not an administrator column: noted by the server.
    await createAdminClient()?.from("orders").update({ shipped_email_sent_at: new Date().toISOString() }).eq("id", orderId);
  }
  return result;
}

const emailNote = { sent: "De klant heeft een e-mail gekregen.", skipped: "E-mail staat nog uit; de klant heeft geen e-mail gekregen.", failed: "De e-mail aan de klant kon niet worden verstuurd." };

export async function shipOrder(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { db, orderId } = await authorise(form, "orders.manage");
  const parsed = readTracking(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Controleer de velden." };
  const { carrier, trackingCode, trackingUrl } = parsed.data;

  const { data, error } = await db
    .from("orders")
    .update({ status: "shipped", carrier, tracking_code: trackingCode || null, tracking_url: trackingUrl || null })
    .eq("id", orderId)
    .eq("status", "in_production")
    .select("id");
  if (error) return { error: orderErrorMessage(error.message) };
  if (!data?.length) return { error: STALE };

  const email = form.get("notify") === "on" ? await sendShippedEmail(db, orderId) : null;
  await audit(db, "order.shipped", orderId, { carrier, tracking_code: trackingCode || null, email: email ?? "not_requested" });
  refresh(orderId);
  return { message: ["Gemarkeerd als verzonden.", email ? emailNote[email] : ""].filter(Boolean).join(" ") };
}

export async function saveTracking(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { db, orderId } = await authorise(form, "orders.manage");
  const parsed = readTracking(form);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Controleer de velden." };
  const { carrier, trackingCode, trackingUrl } = parsed.data;
  const { data, error } = await db
    .from("orders")
    .update({ carrier, tracking_code: trackingCode || null, tracking_url: trackingUrl || null })
    .eq("id", orderId)
    .select("id");
  if (error) return { error: orderErrorMessage(error.message) };
  if (!data?.length) return { error: STALE };
  await audit(db, "order.tracking_updated", orderId, { carrier, tracking_code: trackingCode || null });
  refresh(orderId);
  return { message: "Verzendgegevens opgeslagen." };
}

export async function resendShippedEmail(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { db, orderId } = await authorise(form, "orders.manage");
  const order = await currentOrder(db, orderId);
  if (!order || !["shipped", "delivered"].includes(order.status)) return { error: STALE };
  const result = await sendShippedEmail(db, orderId);
  await audit(db, "order.shipped_email_sent", orderId, { result });
  refresh(orderId);
  return result === "sent" ? { message: emailNote.sent } : { error: emailNote[result] };
}

// ─────────────────────────── Logo check ───────────────────────────
export async function approveLogo(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { db, orderId } = await authorise(form, "orders.manage");
  const approve = form.get("approve") === "true";
  const { data, error } = await db
    .from("orders")
    .update({ logo_approved_at: approve ? new Date().toISOString() : null })
    .eq("id", orderId)
    .select("id");
  if (error) return { error: orderErrorMessage(error.message) };
  if (!data?.length) return { error: STALE };
  await audit(db, approve ? "order.logo_approved" : "order.logo_approval_withdrawn", orderId);
  refresh(orderId);
  return { message: approve ? "Logo goedgekeurd." : "Goedkeuring ingetrokken." };
}

export async function saveLogoNote(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { db, orderId } = await authorise(form, "orders.manage");
  const note = z.string().trim().max(1000, "Maximaal 1000 tekens.").safeParse(form.get("note") ?? "");
  if (!note.success) return { error: note.error.issues[0]?.message };
  const { data, error } = await db
    .from("orders")
    .update({ logo_review_note: note.data || null })
    .eq("id", orderId)
    .select("id");
  if (error) return { error: orderErrorMessage(error.message) };
  if (!data?.length) return { error: STALE };
  await audit(db, "order.logo_note_saved", orderId);
  refresh(orderId);
  return { message: "Notitie bij het logo opgeslagen." };
}

// ─────────────────────────── Internal notes ───────────────────────────
export async function saveOrderNotes(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { db, orderId } = await authorise(form, "orders.manage");
  const notes = z.string().trim().max(5000, "Maximaal 5000 tekens.").safeParse(form.get("notes") ?? "");
  if (!notes.success) return { error: notes.error.issues[0]?.message };
  const { data, error } = await db
    .from("orders")
    .update({ notes: notes.data || null })
    .eq("id", orderId)
    .select("id");
  if (error) return { error: orderErrorMessage(error.message) };
  if (!data?.length) return { error: STALE };
  await audit(db, "order.notes_saved", orderId);
  refresh(orderId);
  return { message: "Notities opgeslagen." };
}

// ─────────────────────────── Refunds ───────────────────────────
/** The Stripe payment to refund: from our payment records, or looked up from the Checkout Session. */
async function paymentIntentFor(service: Db, orderId: string, checkoutSession: string | null): Promise<string | null> {
  const { data } = await service
    .from("payments")
    .select("provider_ref")
    .eq("order_id", orderId)
    .eq("kind", "payment")
    .eq("status", "succeeded")
    .like("provider_ref", "pi_%")
    .limit(1)
    .maybeSingle();
  if (data) return data.provider_ref;
  return checkoutSession ? checkoutPaymentIntent(checkoutSession) : null;
}

const refundSchema = z.object({
  amount: z.string().trim().min(1, "Vul een bedrag in."),
  reason: z.string().trim().min(3, "Vul een reden in.").max(500, "Maximaal 500 tekens."),
  key: z.guid(),
  full: z.enum(["true", "false"]),
  cancel: z.enum(["true", "false"]),
});

/**
 * Returns money through Stripe. A full refund before shipping cancels the
 * order; after shipping it marks the order as refunded (a return).
 * Partial refunds leave the status as it is.
 */
export async function refundOrder(_prev: OrderFormState, form: FormData): Promise<OrderFormState> {
  const { admin, db, orderId } = await authorise(form, "orders.refund");
  const parsed = refundSchema.safeParse({
    amount: form.get("amount") ?? "",
    reason: form.get("reason"),
    key: form.get("key"),
    full: form.get("full") ?? "false",
    cancel: form.get("cancel") ?? "false",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Controleer de velden." };
  if (!stripeStatus().available) return { error: "Terugbetalen kan zodra Stripe is gekoppeld." };
  const service = createAdminClient();
  if (!service) return { error: "Beheer is nog niet gekoppeld aan de database." };

  const order = await currentOrder(db, orderId);
  if (!order || !refundableStatuses.includes(order.status)) return { error: "Deze bestelling kan niet worden terugbetaald." };
  const { data: payments } = await service.from("payments").select("kind, status, amount_cents").eq("order_id", orderId);
  const { refundableCents } = moneySummary(payments ?? [], order.total_cents);

  const amountCents = parsed.data.full === "true" ? refundableCents : parseEuros(parsed.data.amount);
  if (!amountCents) return { error: "Vul een geldig bedrag in, bijvoorbeeld 25,00." };
  if (amountCents > refundableCents) return { error: "Dit is meer dan er nog terugbetaald kan worden." };
  if (parsed.data.cancel === "true" && (amountCents !== refundableCents || !["paid", "in_production"].includes(order.status))) {
    return { error: "Annuleren kan alleen met een volledige terugbetaling, vóór verzending." };
  }

  let paymentIntent: string | null;
  try {
    paymentIntent = await paymentIntentFor(service, orderId, order.payment_reference);
  } catch (e) {
    console.error("[refund] payment lookup failed", e);
    return { error: "De betaling kon niet worden gevonden bij Stripe. Probeer het later opnieuw." };
  }
  if (!paymentIntent) return { error: "Er is geen Stripe-betaling gevonden voor deze bestelling." };

  let refund: Awaited<ReturnType<typeof createStripeRefund>>;
  try {
    refund = await createStripeRefund({
      paymentIntent,
      amountCents,
      orderId,
      orderNumber: order.order_number,
      idempotencyKey: parsed.data.key,
    });
  } catch (e) {
    console.error("[refund] Stripe refused", e);
    await notifyProblem({
      kind: "refund_problem",
      key: `refused:${orderId}`,
      summary: `Stripe heeft een terugbetaling van ${(amountCents / 100).toFixed(2).replace(".", ",")} euro geweigerd. Er is geen geld teruggestuurd.`,
      order: { id: orderId, number: order.order_number },
      error: e,
    });
    await audit(db, "order.refund_failed", orderId, { amount_cents: amountCents });
    refresh(orderId); // a fresh one-time key for the next attempt
    return { error: "Stripe heeft de terugbetaling geweigerd. Er is geen geld teruggestuurd." };
  }

  const { error: recordError } = await service.from("payments").upsert(
    {
      order_id: orderId,
      provider: "stripe",
      kind: "refund",
      provider_ref: refund.id,
      amount_cents: amountCents,
      status: refund.status,
      reason: parsed.data.reason,
      created_by: admin.id,
    },
    { onConflict: "provider_ref", ignoreDuplicates: true },
  );
  if (recordError) {
    console.error("[refund] Refund done at Stripe but not recorded", refund.id, recordError.message);
    await notifyProblem({
      kind: "refund_problem",
      key: refund.id,
      summary: "Stripe heeft geld teruggestuurd, maar de terugbetaling kon niet worden opgeslagen in /beheer. De bestelpagina laat hem dus niet zien.",
      order: { id: orderId, number: order.order_number },
      reference: refund.id,
      error: recordError,
    });
    return { error: `Stripe heeft het geld teruggestuurd (${refund.id}), maar dit kon niet worden opgeslagen. Noteer dit en neem contact op met de ontwikkelaar.` };
  }

  let newStatus: OrderStatus | null = null;
  if (amountCents === refundableCents && refund.status !== "failed") {
    newStatus = parsed.data.cancel === "true" ? "cancelled" : statusAfterFullRefund(order.status);
    if (newStatus) {
      const { error } = await service
        .from("orders")
        .update({ status: newStatus, ...(newStatus === "cancelled" ? { cancel_reason: parsed.data.reason } : {}) })
        .eq("id", orderId)
        .eq("status", order.status);
      if (error) console.error("[refund] status update failed", error.message);
    }
  }

  await audit(db, newStatus === "cancelled" ? "order.cancelled" : "order.refunded", orderId, {
    amount_cents: amountCents,
    refund: refund.id,
    stripe_status: refund.status,
    reason: parsed.data.reason,
    ...(newStatus ? { to: newStatus } : {}),
  });
  refresh(orderId);
  if (refund.status === "failed") return { error: "Stripe meldt dat de terugbetaling is mislukt." };
  const pending = refund.status === "pending" ? " Stripe verwerkt de terugbetaling nog." : "";
  return { message: (newStatus === "cancelled" ? "Bestelling geannuleerd en terugbetaald." : "Terugbetaling verstuurd.") + pending };
}
