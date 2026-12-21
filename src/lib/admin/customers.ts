import "server-only";
import type { CustomerRow, DataRequestRow, OrderStatus } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export const CUSTOMERS_PER_PAGE = 25;

export type CustomerListItem = Pick<CustomerRow, "id" | "email" | "first_name" | "last_name" | "created_at" | "anonymized_at"> & {
  orders: number;
  paidCents: number;
  lastOrderAt: string | null;
};

/** Statuses that count as bought (paid, whatever happened next except a full refund). */
const bought: OrderStatus[] = ["paid", "in_production", "shipped", "delivered"];

/** One page of customers, newest first; the search looks in e-mail and name. */
export async function listCustomers(db: SessionDb, search: string, page: number) {
  let query = db.from("customers").select("id, email, first_name, last_name, created_at, anonymized_at", { count: "exact" });
  const q = search.replace(/[%*,()"\\]/g, " ").trim();
  if (q) query = query.or(`email.ilike.*${q}*,first_name.ilike.*${q}*,last_name.ilike.*${q}*`);
  const from = (page - 1) * CUSTOMERS_PER_PAGE;
  const { data, count, error } = await query.order("created_at", { ascending: false }).range(from, from + CUSTOMERS_PER_PAGE - 1);
  if (error) throw new Error(`Could not load customers: ${error.message}`);
  const ids = (data ?? []).map((c) => c.id);
  const { data: orders } = ids.length
    ? await db.from("orders").select("customer_id, status, total_cents, created_at").in("customer_id", ids).neq("status", "pending_payment")
    : { data: [] };
  const rows: CustomerListItem[] = (data ?? []).map((c) => {
    const own = (orders ?? []).filter((o) => o.customer_id === c.id);
    return {
      ...c,
      orders: own.length,
      paidCents: own.filter((o) => bought.includes(o.status)).reduce((s, o) => s + o.total_cents, 0),
      lastOrderAt: own.map((o) => o.created_at).sort().at(-1) ?? null,
    };
  });
  return { rows, total: count ?? rows.length };
}

export type CustomerDetail = {
  customer: CustomerRow;
  orders: { id: string; order_number: string; status: OrderStatus; total_cents: number; created_at: string; paid_at: string | null }[];
  requests: DataRequestRow[];
  newsletter: { confirmed_at: string | null; unsubscribed_at: string | null; created_at: string } | null;
  openOrders: number;
};

export async function getCustomer(db: SessionDb, id: string): Promise<CustomerDetail | null> {
  const { data: customer } = await db.from("customers").select("*").eq("id", id).maybeSingle();
  if (!customer) return null;
  const [orders, requests, newsletter] = await Promise.all([
    db.from("orders").select("id, order_number, status, total_cents, created_at, paid_at").eq("customer_id", id).order("created_at", { ascending: false }),
    db.from("data_requests").select("*").eq("customer_id", id).order("received_at", { ascending: false }),
    db.from("newsletter_subscribers").select("confirmed_at, unsubscribed_at, created_at").eq("email", customer.email).maybeSingle(),
  ]);
  const list = (orders.data ?? []) as CustomerDetail["orders"];
  return {
    customer: customer as CustomerRow,
    orders: list,
    requests: (requests.data ?? []) as DataRequestRow[],
    newsletter: newsletter.data ?? null,
    openOrders: list.filter((o) => o.status === "paid" || o.status === "in_production" || o.status === "shipped").length,
  };
}

export const requestTypes: Record<DataRequestRow["type"], string> = {
  access: "Inzage",
  erasure: "Verwijderen",
  rectification: "Corrigeren",
  objection: "Bezwaar",
  restriction: "Beperking",
  portability: "Overdracht (gegevens meegeven)",
};
export const requestStatuses: Record<DataRequestRow["status"], string> = {
  open: "Open",
  in_progress: "In behandeling",
  completed: "Afgehandeld",
  rejected: "Afgewezen",
};
