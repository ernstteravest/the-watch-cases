import type { Carrier, OrderStatus, PaymentRow } from "@/lib/supabase/database.types";

/**
 * Order rules for /beheer. These mirror the database rules in
 * 20261221100000_order_management.sql: the screens only offer steps the
 * database accepts, and the database stays the final check.
 */

export const statusLabels: Record<OrderStatus, string> = {
  pending_payment: "Wacht op betaling",
  paid: "Betaald",
  in_production: "In productie",
  shipped: "Verzonden",
  delivered: "Afgeleverd",
  cancelled: "Geannuleerd",
  refunded: "Terugbetaald",
};

export const carriers: { id: Carrier; label: string }[] = [
  { id: "postnl", label: "PostNL" },
  { id: "dhl", label: "DHL" },
  { id: "dpd", label: "DPD" },
  { id: "ups", label: "UPS" },
  { id: "gls", label: "GLS" },
  { id: "other", label: "Anders (bijv. persoonlijk bezorgd)" },
];

export const carrierLabel = (id: Carrier | null) =>
  id === "other" ? "Anders" : (carriers.find((c) => c.id === id)?.label ?? "");

/** Steps an administrator may take, from each status (same list as order_step_allowed). */
const staffSteps: Partial<Record<OrderStatus, OrderStatus[]>> = {
  pending_payment: ["cancelled"],
  paid: ["in_production"],
  in_production: ["shipped", "paid"],
  shipped: ["delivered", "in_production"],
  delivered: ["shipped"],
};

export function staffCanStep(from: OrderStatus, to: OrderStatus): boolean {
  return staffSteps[from]?.includes(to) ?? false;
}

export type OrderFacts = {
  status: OrderStatus;
  requiresLogoReview: boolean;
  logoApproved: boolean;
};

/** Why production can't start yet, or null when it can. */
export function productionBlocker(o: OrderFacts): string | null {
  if (o.status !== "paid") return null;
  if (o.requiresLogoReview && !o.logoApproved) return "Keur eerst het logo goed.";
  return null;
}

/** Amount paid and refunded so far, counting only payments that went through (or are still on their way). */
export function moneySummary(payments: Pick<PaymentRow, "kind" | "status" | "amount_cents">[], totalCents: number) {
  const sum = (kind: PaymentRow["kind"], statuses: PaymentRow["status"][]) =>
    payments.filter((p) => p.kind === kind && statuses.includes(p.status)).reduce((s, p) => s + p.amount_cents, 0);
  const refundedCents = sum("refund", ["pending", "succeeded"]);
  return {
    paidCents: sum("payment", ["succeeded"]),
    refundedCents,
    refundableCents: Math.max(0, totalCents - refundedCents),
  };
}

/** Statuses after payment, in which money can be returned. */
export const refundableStatuses: OrderStatus[] = ["paid", "in_production", "shipped", "delivered"];

/** What a full refund does to the status: before shipping it cancels the order, after shipping it is a return. */
export function statusAfterFullRefund(status: OrderStatus): OrderStatus | null {
  if (status === "paid" || status === "in_production") return "cancelled";
  if (status === "shipped" || status === "delivered") return "refunded";
  return null;
}

/** "€ 12,50" or "12.50" → cents; null when not a valid positive amount with at most two decimals. */
export function parseEuros(input: string): number | null {
  const s = input.replace(/[€\s]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 ? cents : null;
}

/** Messages for the database's order errors (raised by check_order_update / check_refund_total). */
export function orderErrorMessage(dbMessage: string | undefined): string {
  const m = dbMessage ?? "";
  if (m.includes("logo_not_approved")) return "Keur eerst het logo goed.";
  if (m.includes("shipping_details_missing")) return "Vul de vervoerder en de track & trace-code in.";
  if (m.includes("shipping_details_not_editable")) return "Verzendgegevens kunnen pas vanaf productie worden ingevuld.";
  if (m.includes("logo_already_in_production")) return "De productie is al gestart; de goedkeuring kan niet meer worden ingetrokken.";
  if (m.includes("no_logo_to_review")) return "Deze bestelling heeft geen logo.";
  if (m.includes("refund_exceeds_total")) return "Dit is meer dan er nog terugbetaald kan worden.";
  if (m.includes("order_step_not_allowed")) return "Deze stap is niet mogelijk vanuit de huidige status. Vernieuw de pagina.";
  return "Opslaan is niet gelukt. Probeer het opnieuw.";
}

/** Only http(s) links are shown as links (the design link comes from the customer's browser). */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", minimumFractionDigits: 2 });
/** Amounts in /beheer always with cents: € 349,00. */
export const formatEuro = (cents: number) => euro.format(cents / 100);

/** Like parseEuros, but 0 is allowed (e.g. free shipping). */
export function parseEurosOrZero(input: string): number | null {
  const trimmed = input.replace(/[€\s]/g, "");
  if (/^0+([.,]0{1,2})?$/.test(trimmed)) return 0;
  return parseEuros(input);
}

/** Highest price accepted in /beheer, as a guard against typos (€ 10.000,00). */
export const MAX_PRICE_CENTS = 1_000_000;
