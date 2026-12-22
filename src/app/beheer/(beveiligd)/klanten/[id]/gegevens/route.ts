import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";

/**
 * Everything stored about one customer, as a JSON file (GDPR access and
 * portability requests; customers.export). Read with the administrator's
 * own rights; internal notes and storage paths are left out.
 */
export async function GET(_req: Request, { params }: RouteContext<"/beheer/klanten/[id]/gegevens">) {
  const { db } = await requireAdmin("customers.export");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) return new Response("Niet gevonden", { status: 404 });
  const { data: customer } = await db.from("customers").select("id, email, first_name, last_name, phone, created_at, anonymized_at").eq("id", id).maybeSingle();
  if (!customer) return new Response("Niet gevonden", { status: 404 });

  const { data: orders } = await db
    .from("orders")
    .select("id, order_number, status, locale, created_at, paid_at, shipped_at, delivered_at, cancelled_at, subtotal_cents, shipping_cents, discount_cents, total_cents, shipping_address, billing_address, carrier, tracking_code")
    .eq("customer_id", id)
    .order("created_at");
  const orderIds = (orders ?? []).map((o) => o.id);
  const [items, payments, invoices, requests, newsletter] = await Promise.all([
    orderIds.length ? db.from("order_items").select("order_id, product_name, quantity, unit_price_cents, line_total_cents, configuration, engraving_text").in("order_id", orderIds) : { data: [] },
    orderIds.length ? db.from("payments").select("order_id, kind, amount_cents, status, method, created_at").in("order_id", orderIds) : { data: [] },
    orderIds.length ? db.from("invoices").select("order_id, number, kind, issued_at, total_cents, vat_cents").in("order_id", orderIds) : { data: [] },
    db.from("data_requests").select("type, status, received_at, completed_at").eq("customer_id", id),
    db.from("newsletter_subscribers").select("locale, consent_at, confirmed_at, unsubscribed_at").eq("email", customer.email).maybeSingle(),
  ]);

  const strip = (row: Record<string, unknown>) => {
    const { order_id: _orderId, ...rest } = row;
    return rest;
  };
  const exportData = {
    exported_at: new Date().toISOString(),
    note: "Alle gegevens die The Watch Cases Amsterdam over deze klant bewaart. Bedragen in eurocent.",
    customer,
    orders: (orders ?? []).map((o) => ({
      ...o,
      items: (items.data ?? []).filter((i) => i.order_id === o.id).map(strip),
      payments: (payments.data ?? []).filter((p) => p.order_id === o.id).map(strip),
      invoices: (invoices.data ?? []).filter((i) => i.order_id === o.id).map(strip),
    })),
    privacy_requests: requests.data ?? [],
    newsletter: newsletter.data ?? null,
  };

  await db.rpc("log_admin_action", { p_action: "customer.exported", p_entity: "customer", p_entity_id: id, p_details: {} });
  return new Response(JSON.stringify(exportData, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="klantgegevens-${id.slice(0, 8)}.json"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
