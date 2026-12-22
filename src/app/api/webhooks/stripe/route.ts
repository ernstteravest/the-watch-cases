import type { Configuration } from "@/configurator/catalog";
import { getLiveCatalog } from "@/lib/catalog/colors";
import { createLabels } from "@/configurator/labels";
import { getDictionary } from "@/i18n/get-dictionary";
import { orderConfirmationEmail } from "@/lib/email/order-confirmation";
import { sendEmail } from "@/lib/email/send";
import { notifyProblem } from "@/lib/notifications/notify";
import { getOrderForConfirmation, markOrderPaid, recordPayment, updateRefundStatus } from "@/lib/orders/repository";
import { refundStatus, verifyStripeSignature } from "@/lib/payments/stripe";
import { createAdminClient } from "@/lib/supabase/server";
import { describeDesign } from "@/components/configurator/describe";

/**
 * Stripe webhook. The ONLY place an order becomes "paid": after the
 * signature is verified and Stripe reports the Checkout Session as paid.
 * Configure in Stripe: endpoint https://<site>/api/webhooks/stripe with the
 * events checkout.session.completed, checkout.session.async_payment_succeeded
 * and refund.updated (keeps refunds made in /beheer up to date).
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Payments not configured", { status: 503 });

  const payload = await request.text();
  if (!verifyStripeSignature(payload, request.headers.get("stripe-signature"), secret)) {
    return new Response("Invalid signature", { status: 400 });
  }

  const event = JSON.parse(payload) as {
    type: string;
    data: {
      object: {
        id: string;
        object: string;
        payment_status?: string;
        payment_intent?: string | null;
        amount_total?: number | null;
        status?: string;
        failure_reason?: string | null;
      };
    };
  };

  if (event.type === "refund.updated" || event.type === "charge.refund.updated") {
    const db = createAdminClient();
    if (!db) return new Response("Database not configured", { status: 503 });
    const refund = event.data.object;
    const status = refundStatus(refund.status ?? "");
    try {
      await updateRefundStatus(db, refund.id, status, refund.failure_reason ?? null);
    } catch (e) {
      await notifyProblem({
        kind: "refund_problem",
        key: refund.id,
        summary: "Stripe meldde een wijziging van een terugbetaling, maar die kon niet worden opgeslagen.",
        reference: refund.id,
        error: e,
      });
      return new Response("Could not update refund", { status: 500 });
    }
    if (status === "failed") {
      await notifyProblem({
        kind: "refund_problem",
        key: `failed:${refund.id}`,
        summary: "Stripe meldt dat een terugbetaling is mislukt: de klant heeft het geld niet teruggekregen.",
        order: await orderOfRefund(db, refund.id),
        reference: refund.id,
        error: refund.failure_reason ? `Reden bij Stripe: ${refund.failure_reason}` : undefined,
      });
    }
    return Response.json({ received: true });
  }

  const paidEvent =
    event.type === "checkout.session.async_payment_succeeded" ||
    (event.type === "checkout.session.completed" && event.data.object.payment_status === "paid");
  if (!paidEvent) return Response.json({ received: true });

  const sessionId = event.data.object.id;
  const db = createAdminClient();
  if (!db) {
    await notifyProblem({
      kind: "payment_unprocessed",
      key: sessionId,
      summary: "Stripe meldde een betaling, maar de website kon de database niet bereiken. Stripe probeert het later opnieuw.",
      reference: sessionId,
    });
    return new Response("Database not configured", { status: 503 });
  }

  // Idempotent: null when the order was already paid (Stripe retries webhooks).
  let paid: Awaited<ReturnType<typeof markOrderPaid>>;
  try {
    paid = await markOrderPaid(db, sessionId);
  } catch (e) {
    await notifyProblem({
      kind: "payment_unprocessed",
      key: sessionId,
      summary: "Een klant heeft betaald, maar de bestelling kon niet als betaald worden opgeslagen. Stripe probeert het later opnieuw.",
      reference: sessionId,
      error: e,
    });
    return new Response("Could not process payment", { status: 500 });
  }
  if (!paid) {
    // Already paid (a repeated webhook), or no order for this payment at all.
    const { data: known, error } = await db.from("orders").select("id").eq("payment_reference", sessionId).maybeSingle();
    if (!error && !known) {
      await notifyProblem({
        kind: "payment_unprocessed",
        key: sessionId,
        summary: "Stripe meldde een betaling waarvoor geen bestelling bestaat. Zoek de betaling op in Stripe en neem zo nodig contact op met de klant.",
        reference: sessionId,
      });
    }
  }
  if (paid) {
    const session = event.data.object;
    await recordPayment(db, {
      orderId: paid.id,
      providerRef: session.payment_intent ?? sessionId,
      amountCents: session.amount_total ?? 0,
    }).catch(async (e) => {
      console.error("[webhook] payment record:", e);
      await notifyProblem({
        kind: "payment_unprocessed",
        key: `record:${sessionId}`,
        summary: "De bestelling staat op betaald, maar de betaling kon niet worden opgeslagen. Die is nodig om later vanuit /beheer terug te betalen.",
        order: { id: paid.id, number: paid.orderNumber },
        reference: session.payment_intent ?? sessionId,
        error: e,
      });
    });
    // Visitor statistics: a paid order (for conversion figures). No personal data.
    const { error: statError } = await db
      .from("analytics_events")
      .insert({ type: "order_paid", path: "/checkout", order_id: paid.id, value_cents: session.amount_total ?? null });
    if (statError) console.error("[webhook] statistics:", statError.code);
  }
  if (paid) {
    const result = await sendConfirmation(sessionId).catch((e: unknown) => {
      console.error("[webhook] confirmation e-mail:", e);
      return e instanceof Error ? e : new Error(String(e));
    });
    // "skipped" means e-mail isn't set up yet: that is shown in /beheer, not alerted per order.
    if (result instanceof Error || result === "failed" || result === "no_order") {
      await notifyProblem({
        kind: "confirmation_failed",
        key: paid.id,
        summary: "De bestelling is betaald, maar de orderbevestiging aan de klant kon niet worden verstuurd.",
        order: { id: paid.id, number: paid.orderNumber },
        error: result instanceof Error ? result : result === "no_order" ? "De bestelgegevens voor de e-mail konden niet worden geladen." : "Resend heeft de e-mail geweigerd of was niet bereikbaar.",
      });
    }
  }
  return Response.json({ received: true });
}

/** The order a refund belongs to, for the alert. */
async function orderOfRefund(db: NonNullable<ReturnType<typeof createAdminClient>>, refundId: string) {
  const { data } = await db.from("payments").select("order_id").eq("provider_ref", refundId).maybeSingle();
  if (!data) return null;
  const { data: order } = await db.from("orders").select("order_number").eq("id", data.order_id).maybeSingle();
  return { id: data.order_id, number: order?.order_number ?? null };
}

async function sendConfirmation(sessionId: string): Promise<"sent" | "skipped" | "failed" | "no_order"> {
  const db = createAdminClient();
  if (!db) return "no_order";
  const order = await getOrderForConfirmation(db, sessionId);
  if (!order?.customers) return "no_order";
  const t = await getDictionary(order.locale);
  const catalog = await getLiveCatalog();
  const labels = createLabels(catalog, order.locale);
  const lines = order.order_items.map((item) => {
    const c = item.configuration as unknown as Configuration;
    const logo = c.logo?.artwork ? { mode: c.logo.mode, color: c.logo.color, name: c.logo.artwork.name } : null;
    return {
      description: describeDesign(catalog, labels, t.configurator, c, logo),
      quantity: item.quantity,
      lineTotalCents: item.line_total_cents,
    };
  });
  return sendEmail(
    orderConfirmationEmail({
      locale: order.locale,
      to: order.customers.email,
      firstName: order.customers.first_name ?? "",
      orderNumber: order.order_number,
      lines,
      shippingCents: order.shipping_cents,
      discount: order.discount_cents > 0 ? { code: order.discount_code ?? "", cents: order.discount_cents } : null,
      totalCents: order.total_cents,
      requiresLogoReview: order.requires_logo_review,
    }),
  );
}
