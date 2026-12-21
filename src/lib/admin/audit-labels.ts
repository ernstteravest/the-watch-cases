import { carrierLabel, formatEuro, statusLabels } from "@/lib/orders/admin-rules";
import type { Carrier, OrderStatus } from "@/lib/supabase/database.types";

/** Dutch descriptions for audit log actions; unknown actions show their code. */
export const auditLabels: Record<string, string> = {
  "auth.password_ok": "Wachtwoord juist (wacht op code)",
  "auth.login_succeeded": "Ingelogd",
  "auth.login_failed": "Mislukte inlogpoging",
  "auth.login_denied": "Inloggen geweigerd (geen beheerder)",
  "auth.login_rate_limited": "Te veel inlogpogingen",
  "auth.mfa_failed": "Onjuiste code (tweestaps)",
  "auth.mfa_rate_limited": "Te veel codepogingen",
  "auth.mfa_enrolled": "Authenticator-app ingesteld",
  "auth.logout": "Uitgelogd",
  "auth.logout_everywhere": "Op alle apparaten uitgelogd",
  "auth.password_reset_requested": "Nieuw wachtwoord aangevraagd",
  "auth.password_changed": "Wachtwoord gewijzigd",
  "admin.invited": "Beheerder uitgenodigd",
  "admin.role_changed": "Rol gewijzigd",
  "admin.deactivated": "Toegang ingetrokken",
  "admin.reactivated": "Toegang hersteld",
  "admin.mfa_reset": "Tweestapsverificatie gereset",
  "admin.invite_resent": "Uitnodiging opnieuw verstuurd",
  "admin.invite_withdrawn": "Uitnodiging ingetrokken",
  "order.status_changed": "Bestelstatus gewijzigd",
  "order.shipped": "Bestelling verzonden",
  "order.tracking_updated": "Track & trace gewijzigd",
  "order.shipped_email_sent": "Verzendmail opnieuw verstuurd",
  "order.logo_approved": "Logo goedgekeurd",
  "order.logo_approval_withdrawn": "Logo-goedkeuring ingetrokken",
  "order.logo_note_saved": "Notitie bij logo opgeslagen",
  "order.notes_saved": "Notities bij bestelling opgeslagen",
  "order.cancelled": "Bestelling geannuleerd",
  "order.refunded": "Terugbetaling",
  "order.refund_failed": "Terugbetaling mislukt",
  "product.price_changed": "Prijs gewijzigd",
  "product.made_available": "Model online gezet",
  "product.made_unavailable": "Model offline gehaald",
  "shipping.price_changed": "Verzendkosten gewijzigd",
  "shipping.enabled": "Verzending aangezet",
  "shipping.disabled": "Verzending uitgezet",
  "content.published": "Tekst gepubliceerd",
  "content.reset": "Standaardtekst hersteld",
  "media.published": "Foto of film gepubliceerd",
  "media.reset": "Standaardfoto of -film hersteld",
};

/** Security events that deserve attention in the log. */
export const warningActions = new Set([
  "auth.login_failed",
  "auth.login_denied",
  "auth.login_rate_limited",
  "auth.mfa_failed",
  "auth.mfa_rate_limited",
  "admin.mfa_reset",
  "admin.deactivated",
  "order.cancelled",
  "order.refunded",
  "order.refund_failed",
  "product.made_unavailable",
  "shipping.disabled",
]);

export function auditLabel(action: string): string {
  return auditLabels[action] ?? action;
}

const dateTime = new Intl.DateTimeFormat("nl-NL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Amsterdam",
});

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : "—";
}

/** Short, readable summary of an entry's details (no raw JSON for people). */
export function describeDetails(details: unknown, roleNames: Record<string, string>): string {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  const d = details as Record<string, unknown>;
  const role = (v: unknown) =>
    typeof v === "string" ? (roleNames[v] ?? statusLabels[v as OrderStatus] ?? v) : "";
  const parts: string[] = [];
  if (typeof d.email === "string" && d.email.includes("@")) parts.push(d.email);
  if (typeof d.product === "string") parts.push(d.product);
  if (typeof d.country === "string") parts.push(d.country);
  if (typeof d.slot === "string") parts.push(d.slot);
  if (typeof d.text === "string") parts.push(typeof d.locale === "string" ? `${d.text} (${d.locale})` : d.text);
  if (d.from !== undefined && d.to !== undefined) parts.push(`${role(d.from)} → ${role(d.to)}`);
  else if (typeof d.role === "string") parts.push(role(d.role));
  if (typeof d.amount_cents === "number") parts.push(formatEuro(d.amount_cents));
  if (typeof d.carrier === "string") parts.push(carrierLabel(d.carrier as Carrier));
  if (typeof d.tracking_code === "string") parts.push(d.tracking_code);
  if (d.email === "sent" || d.result === "sent") parts.push("klant gemaild");
  if (d.reason === "inactive") parts.push("account geblokkeerd");
  else if (d.reason === "not_admin") parts.push("geen beheerder");
  else if (typeof d.reason === "string") parts.push(`“${d.reason}”`);
  return parts.join(" · ");
}
