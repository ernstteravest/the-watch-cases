import "server-only";
import type { Locale } from "@/i18n/config";
import type { Db } from "@/lib/supabase/server";
import type { Json, OrderStatus, PaymentRow } from "@/lib/supabase/database.types";
import type { PriceList, Quote } from "./quote";

/**
 * Database access for orders. Server only (uses the secret-key client).
 * Amounts always come from quoteOrder(), never from the browser.
 */

export type Address = {
  name: string;
  /** Billing only: company name and VAT number for business orders. */
  company?: string;
  vatNumber?: string;
  line1: string;
  line2?: string;
  postalCode: string;
  city: string;
  country: string;
};

export type NewOrder = {
  customer: { email: string; firstName: string; lastName: string; phone?: string };
  locale: Locale;
  shippingAddress: Address & { country: "NL" | "BE" | "DE" };
  billingAddress?: Address;
  quote: Quote;
  designUrls?: string[];
};

/** Current prices from the database, in the shape quoteOrder() expects. */
export async function loadPriceList(db: Db): Promise<PriceList> {
  const [products, options] = await Promise.all([
    db.from("products").select("slug, price_from_cents").eq("active", true),
    db.from("option_prices").select("product_slug, option_kind, option_id, price_delta_cents").eq("active", true),
  ]);
  if (products.error) throw new Error(`Could not load prices: ${products.error.message}`);
  if (options.error) throw new Error(`Could not load option prices: ${options.error.message}`);

  const optionMap: Record<string, Record<string, number>> = {};
  for (const o of options.data as { product_slug: string | null; option_kind: string; option_id: string; price_delta_cents: number }[]) {
    const scope = o.product_slug ?? "*";
    (optionMap[scope] ??= {})[`${o.option_kind}:${o.option_id}`] = o.price_delta_cents;
  }
  return {
    products: Object.fromEntries(products.data.map((p) => [p.slug, p.price_from_cents])),
    options: optionMap,
  };
}

export type LogoUploadPaths = { line: number; original: string; preview: string };

const EXTENSIONS = { png: "png", jpeg: "jpg", svg: "svg" } as const;

/** Storage paths for a line's logo files in the order-logos bucket. */
export function logoPaths(orderId: string, line: number, format: keyof typeof EXTENSIONS): { original: string; preview: string } {
  const base = `${orderId}/line-${line + 1}`;
  return { original: `${base}-original.${EXTENSIONS[format]}`, preview: `${base}-preview.png` };
}

/**
 * Saves a new order as "pending_payment": customer (matched by e-mail),
 * order and its items. Orders with a logo are flagged for a manual check.
 * Returns the order id and number (e.g. TWC-2026-0001) and where the logo
 * files must be uploaded. If saving the items fails, the order is removed again.
 */
export async function createPendingOrder(
  db: Db,
  order: NewOrder,
): Promise<{ id: string; orderNumber: string; logoUploads: LogoUploadPaths[] }> {
  const email = order.customer.email.trim().toLowerCase();
  const { data: customer, error: customerError } = await db
    .from("customers")
    .upsert(
      {
        email,
        first_name: order.customer.firstName,
        last_name: order.customer.lastName,
        phone: order.customer.phone ?? null,
      },
      { onConflict: "email" },
    )
    .select("id")
    .single();
  if (customerError) throw new Error(`Could not save customer: ${customerError.message}`);

  const { quote } = order;
  const { data: created, error: orderError } = await db
    .from("orders")
    .insert({
      customer_id: customer.id,
      locale: order.locale,
      subtotal_cents: quote.subtotalCents,
      shipping_cents: quote.shippingCents,
      discount_cents: quote.discountCents,
      discount_code_id: quote.discount?.id ?? null,
      total_cents: quote.totalCents,
      shipping_country: order.shippingAddress.country,
      shipping_address: order.shippingAddress as unknown as Json,
      billing_address: (order.billingAddress ?? null) as unknown as Json,
      requires_logo_review: quote.lines.some((l) => l.logo),
    })
    .select("id, order_number")
    .single();
  if (orderError) throw new Error(`Could not save order: ${orderError.message}`);

  const logoUploads: LogoUploadPaths[] = quote.lines.flatMap((line, i) =>
    line.logo ? [{ line: i, ...logoPaths(created.id, i, line.logo.format) }] : [],
  );
  const { error: itemsError } = await db.from("order_items").insert(
    quote.lines.map((line, i) => ({
      order_id: created.id,
      product_slug: line.productSlug,
      product_name: line.productName,
      quantity: line.quantity,
      unit_price_cents: line.unitPriceCents,
      line_total_cents: line.lineTotalCents,
      configuration: line.configuration as unknown as Json,
      engraving_text: line.engravingText,
      line_number: i + 1,
      design_url: order.designUrls?.[i] ?? null,
      logo_original_path: logoUploads.find((u) => u.line === i)?.original ?? null,
      logo_preview_path: logoUploads.find((u) => u.line === i)?.preview ?? null,
    })),
  );
  if (itemsError) {
    await db.from("orders").delete().eq("id", created.id);
    throw new Error(`Could not save order items: ${itemsError.message}`);
  }
  return { id: created.id, orderNumber: created.order_number, logoUploads };
}

/** Links the payment session (e.g. Stripe Checkout) to the order. */
export async function attachPaymentReference(db: Db, orderId: string, provider: string, reference: string) {
  const { error } = await db
    .from("orders")
    .update({ payment_provider: provider, payment_reference: reference })
    .eq("id", orderId)
    .eq("status", "pending_payment");
  if (error) throw new Error(`Could not attach payment: ${error.message}`);
}

/**
 * Marks an order as paid. Call ONLY from a verified payment webhook, never
 * from a browser redirect. Idempotent: a repeated webhook changes nothing.
 */
export async function markOrderPaid(db: Db, paymentReference: string): Promise<{ id: string; orderNumber: string } | null> {
  const { data, error } = await db
    .from("orders")
    .update({ status: "paid" satisfies OrderStatus })
    .eq("payment_reference", paymentReference)
    .eq("status", "pending_payment")
    .select("id, order_number")
    .maybeSingle();
  if (error) throw new Error(`Could not mark order paid: ${error.message}`);
  return data ? { id: data.id, orderNumber: data.order_number } : null;
}

/**
 * Records the payment behind a paid order (needed to refund it later).
 * Repeated webhooks change nothing (provider_ref is unique).
 */
export async function recordPayment(
  db: Db,
  payment: { orderId: string; providerRef: string; amountCents: number; method?: string | null },
) {
  const { error } = await db.from("payments").upsert(
    {
      order_id: payment.orderId,
      provider: "stripe",
      kind: "payment",
      provider_ref: payment.providerRef,
      amount_cents: payment.amountCents,
      status: "succeeded",
      method: payment.method ?? null,
    },
    { onConflict: "provider_ref", ignoreDuplicates: true },
  );
  if (error) throw new Error(`Could not record payment: ${error.message}`);
}

/** Keeps a refund's status in step with Stripe (refunds can take a few days). */
export async function updateRefundStatus(
  db: Db,
  refundId: string,
  status: PaymentRow["status"],
  failureReason: string | null,
) {
  const { error } = await db
    .from("payments")
    .update({ status, failure_reason: failureReason })
    .eq("provider_ref", refundId)
    .eq("kind", "refund");
  if (error) throw new Error(`Could not update refund: ${error.message}`);
}

/** Everything the confirmation e-mail needs, for an order found by its payment reference. */
export async function getOrderForConfirmation(db: Db, paymentReference: string) {
  const { data, error } = await db
    .from("orders")
    .select(
      "id, order_number, locale, shipping_cents, discount_cents, discount_code, total_cents, requires_logo_review, customers(email, first_name), order_items(product_name, quantity, line_total_cents, configuration)",
    )
    .eq("payment_reference", paymentReference)
    .maybeSingle();
  if (error) throw new Error(`Could not load order: ${error.message}`);
  return data as unknown as {
    id: string;
    order_number: string;
    locale: Locale;
    shipping_cents: number;
    discount_cents: number;
    discount_code: string | null;
    total_cents: number;
    requires_logo_review: boolean;
    customers: { email: string; first_name: string | null } | null;
    order_items: { product_name: string; quantity: number; line_total_cents: number; configuration: Json }[];
  } | null;
}

/** Lines and amounts of a pending order, to start the payment with. */
export async function getPendingOrderForPayment(db: Db, orderId: string) {
  const { data, error } = await db
    .from("orders")
    .select("id, order_number, locale, status, shipping_cents, discount_cents, discount_code, customers(email), order_items(product_name, quantity, unit_price_cents, logo_original_path, logo_preview_path)")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not load order: ${error.message}`);
  return data as unknown as {
    id: string;
    order_number: string;
    locale: Locale;
    status: OrderStatus;
    shipping_cents: number;
    discount_cents: number;
    discount_code: string | null;
    customers: { email: string } | null;
    order_items: {
      product_name: string;
      quantity: number;
      unit_price_cents: number;
      logo_original_path: string | null;
      logo_preview_path: string | null;
    }[];
  } | null;
}
