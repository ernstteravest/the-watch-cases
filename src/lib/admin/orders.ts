import "server-only";
import type { Configuration } from "@/configurator/catalog";
import type { Db } from "@/lib/supabase/server";
import type { AuditLogRow, Json, OrderItemRow, OrderRow, OrderStatus, PaymentRow } from "@/lib/supabase/database.types";

/**
 * Reading orders for /beheer. Always with the administrator's own session
 * (db from requireAdmin), so the database's permission rules apply.
 */

export const ORDERS_PER_PAGE = 25;

export const orderFilters = {
  todo: { label: "Te doen", statuses: ["paid", "in_production"] },
  logo: { label: "Logo controleren", statuses: ["paid"] },
  shipped: { label: "Verzonden", statuses: ["shipped"] },
  done: { label: "Afgeleverd", statuses: ["delivered"] },
  unpaid: { label: "Wacht op betaling", statuses: ["pending_payment"] },
  closed: { label: "Geannuleerd en terugbetaald", statuses: ["cancelled", "refunded"] },
  all: { label: "Alle", statuses: null },
} as const satisfies Record<string, { label: string; statuses: OrderStatus[] | null }>;

export type OrderFilter = keyof typeof orderFilters;

export const isOrderFilter = (v: unknown): v is OrderFilter => typeof v === "string" && v in orderFilters;

type CustomerLite = { id: string; email: string; first_name: string | null; last_name: string | null; phone: string | null };

export type OrderListRow = Pick<
  OrderRow,
  "id" | "order_number" | "status" | "total_cents" | "created_at" | "requires_logo_review" | "logo_approved_at" | "shipping_country"
> & { customer: CustomerLite | null; itemCount: number };

const LIST_COLUMNS = "id, order_number, status, total_cents, created_at, requires_logo_review, logo_approved_at, shipping_country, customer_id";

async function customersById(db: Db, ids: string[]): Promise<Map<string, CustomerLite>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await db.from("customers").select("id, email, first_name, last_name, phone").in("id", ids);
  if (error) throw new Error(`Could not load customers: ${error.message}`);
  return new Map((data as CustomerLite[]).map((c) => [c.id, c]));
}

/**
 * One page of orders for a filter, newest first. The search looks for an
 * order number (e.g. "TWC-2026-0012" or "12") or a customer's e-mail or name.
 */
export async function listOrders(db: Db, filter: OrderFilter, search: string, page: number) {
  let query = db.from("orders").select(LIST_COLUMNS, { count: "exact" });
  const statuses = orderFilters[filter].statuses;
  if (statuses) query = query.in("status", [...statuses]);
  if (filter === "logo") query = query.eq("requires_logo_review", true).is("logo_approved_at", null);

  const q = search.trim().replace(/[%,()*\\]/g, "").slice(0, 100);
  if (q) {
    if (/^(twc-)?[\d-]+$/i.test(q)) {
      query = query.ilike("order_number", `%${q}%`);
    } else {
      const { data: matches, error } = await db
        .from("customers")
        .select("id")
        .or(`email.ilike.%${q}%,first_name.ilike.%${q}%,last_name.ilike.%${q}%`)
        .limit(200);
      if (error) throw new Error(`Could not search customers: ${error.message}`);
      const ids = (matches ?? []).map((m) => m.id);
      if (ids.length === 0) return { rows: [] as OrderListRow[], total: 0 };
      query = query.in("customer_id", ids);
    }
  }

  const from = (page - 1) * ORDERS_PER_PAGE;
  const { data, count, error } = await query.order("created_at", { ascending: false }).range(from, from + ORDERS_PER_PAGE - 1);
  if (error) throw new Error(`Could not load orders: ${error.message}`);
  const orders = (data ?? []) as unknown as (OrderListRow & { customer_id: string })[];

  const [customers, items] = await Promise.all([
    customersById(db, [...new Set(orders.map((o) => o.customer_id))]),
    orders.length
      ? db.from("order_items").select("order_id, quantity").in("order_id", orders.map((o) => o.id))
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (items.error) throw new Error(`Could not load order items: ${items.error.message}`);
  const counts = new Map<string, number>();
  for (const i of (items.data ?? []) as { order_id: string; quantity: number }[]) counts.set(i.order_id, (counts.get(i.order_id) ?? 0) + i.quantity);

  return {
    rows: orders.map(({ customer_id, ...o }) => ({ ...o, customer: customers.get(customer_id) ?? null, itemCount: counts.get(o.id) ?? 0 })),
    total: count ?? 0,
  };
}

/** Numbers for the filter tabs: open work only (cheap head-only counts). */
export async function orderCounts(db: Db) {
  const head = () => db.from("orders").select("id", { count: "exact", head: true });
  const [todo, logo] = await Promise.all([
    head().in("status", ["paid", "in_production"]),
    head().eq("status", "paid").eq("requires_logo_review", true).is("logo_approved_at", null),
  ]);
  return { todo: todo.count ?? 0, logo: logo.count ?? 0 };
}

export type Address = {
  name?: string;
  company?: string;
  vatNumber?: string;
  line1?: string;
  line2?: string;
  postalCode?: string;
  city?: string;
  country?: string;
};

export type OrderDetail = OrderRow & {
  customer: CustomerLite | null;
  items: (Omit<OrderItemRow, "configuration"> & { configuration: Configuration })[];
  history: { from_status: OrderStatus | null; to_status: OrderStatus; created_at: string }[];
  payments: PaymentRow[];
  events: Pick<AuditLogRow, "id" | "created_at" | "actor_email" | "action" | "details">[];
};

/** Everything on the order page. Null when the order doesn't exist (or isn't visible to this administrator). */
export async function getOrderDetail(db: Db, id: string): Promise<OrderDetail | null> {
  const { data: order, error } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load order: ${error.message}`);
  if (!order) return null;

  const [customers, items, history, payments, events] = await Promise.all([
    customersById(db, [order.customer_id]),
    db.from("order_items").select("*").eq("order_id", id).order("line_number", { nullsFirst: false }).order("created_at"),
    db.from("order_status_history").select("from_status, to_status, created_at").eq("order_id", id).order("created_at"),
    db.from("payments").select("*").eq("order_id", id).order("created_at"),
    // The audit log is only readable with audit.read; without it this list is simply empty.
    db
      .from("audit_logs")
      .select("id, created_at, actor_email, action, details")
      .eq("entity", "order")
      .eq("entity_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  for (const r of [items, history, payments]) if (r.error) throw new Error(`Could not load order details: ${r.error.message}`);

  return {
    ...(order as OrderRow),
    customer: customers.get(order.customer_id) ?? null,
    items: (items.data ?? []) as unknown as OrderDetail["items"],
    history: (history.data ?? []) as OrderDetail["history"],
    payments: (payments.data ?? []) as PaymentRow[],
    events: (events.data ?? []) as OrderDetail["events"],
  };
}

export const asAddress = (value: Json | null): Address | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Address) : null;
