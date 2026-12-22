import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { getLiveCatalog } from "@/lib/catalog/colors";
import { createLabels } from "@/configurator/labels";
import { can, requireAdmin } from "@/lib/admin/auth";
import { auditLabel, describeDetails, formatDateTime } from "@/lib/admin/audit-labels";
import { asAddress, getOrderDetail, type Address, type OrderDetail } from "@/lib/admin/orders";
import {
  carrierLabel,
  formatEuro,
  moneySummary,
  productionBlocker,
  refundableStatuses,
  safeHttpUrl,
  statusLabels,
} from "@/lib/orders/admin-rules";
import { stripeStatus } from "@/lib/payments/stripe";
import {
  CancelUnpaidForm,
  LogoApproval,
  LogoNoteForm,
  NotesForm,
  RefundForm,
  ResendShippedButton,
  ShipForm,
  StepButton,
  TrackingForm,
} from "@/components/beheer/order-forms";
import { OrderStatusBadge } from "@/components/beheer/order-status";
import { CreditNoteForm, IssueInvoiceButton } from "@/components/beheer/invoice-forms";
import { loadInvoiceSettings } from "@/lib/admin/settings";
import { creditable } from "@/lib/invoices/amounts";
import { settingsProblem } from "@/lib/invoices/settings-schema";
import type { InvoiceRow } from "@/lib/supabase/database.types";

export const metadata: Metadata = { title: "Bestelling" };

const countries: Record<string, string> = { NL: "Nederland", BE: "België", DE: "Duitsland" };

function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className="rounded-card border border-line bg-paper p-5 sm:p-6">
      <h2 id={id ? `${id}-title` : undefined} className="text-lg font-bold">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[15px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function AddressBlock({ address }: { address: Address | null }) {
  if (!address) return <p className="text-muted">—</p>;
  return (
    <address className="text-[15px] leading-relaxed not-italic">
      {[
        address.name,
        address.company,
        address.vatNumber ? `Btw-nummer ${address.vatNumber}` : null,
        address.line1,
        address.line2,
        [address.postalCode, address.city].filter(Boolean).join(" "),
        address.country ? (countries[address.country] ?? address.country) : null,
      ]
        .filter(Boolean)
        .map((line, i) => (
          <span key={i} className="block">
            {line}
          </span>
        ))}
    </address>
  );
}

async function Items({ order }: { order: OrderDetail }) {
  const labels = createLabels(await getLiveCatalog(), "nl");
  return (
    <ul className="flex flex-col divide-y divide-line">
      {order.items.map((item, i) => {
        const c = item.configuration;
        const designLink = safeHttpUrl(item.design_url);
        const engraving = item.engraving_text ?? c.personalization?.text?.trim();
        const logo = c.logo;
        return (
          <li key={item.id} className="grid gap-4 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="flex flex-col gap-2">
              <p className="font-semibold">
                {item.quantity} × {item.product_name}
                <span className="ml-2 font-normal text-muted">regel {item.line_number ?? i + 1}</span>
              </p>
              <Facts
                rows={[
                  ["Buitenkant", labels.color(c.exterior)],
                  ["Binnenkant", labels.color(c.interior)],
                  ["Gravering", engraving ? <strong className="font-mono text-base tracking-wide">{engraving}</strong> : "Geen"],
                  [
                    "Logo",
                    logo
                      ? `${logo.mode === "one-color" ? `Eén kleur, ${labels.logoColor(logo.color ?? "")}` : "Volledige kleur"}${logo.artwork?.name ? ` (${logo.artwork.name})` : ""}`
                      : "Geen",
                  ],
                  ["Prijs", `${formatEuro(item.unit_price_cents)}${item.quantity > 1 ? ` per stuk · ${formatEuro(item.line_total_cents)}` : ""}`],
                ]}
              />
              {designLink && (
                <a href={designLink} target="_blank" rel="noopener noreferrer" className="self-start text-sm font-semibold text-accent underline-offset-4 hover:underline">
                  Ontwerp openen in de configurator ↗
                </a>
              )}
            </div>
            {item.logo_original_path && (
              <div className="flex flex-col items-start gap-2 sm:items-end">
                {item.logo_preview_path && (
                  // eslint-disable-next-line @next/next/no-img-element -- private, short-lived signed link
                  <img
                    src={`/beheer/bestellingen/${order.id}/logo/${item.id}?soort=voorbeeld`}
                    alt={`Logo van regel ${item.line_number ?? i + 1}`}
                    className="h-28 w-40 rounded-card border border-line bg-[repeating-conic-gradient(#f2eee9_0_25%,#fff_0_50%)] bg-[length:16px_16px] object-contain p-2"
                  />
                )}
                <a
                  href={`/beheer/bestellingen/${order.id}/logo/${item.id}?soort=origineel&download=1`}
                  className="text-sm font-semibold text-accent underline-offset-4 hover:underline"
                >
                  Origineel logo downloaden
                </a>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const paymentStatus = { pending: "In behandeling", succeeded: "Gelukt", failed: "Mislukt", cancelled: "Geannuleerd" } as const;

export default async function OrderPage({ params }: PageProps<"/beheer/bestellingen/[id]">) {
  const { admin, db } = await requireAdmin("orders.read");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const order = await getOrderDetail(db, id);
  if (!order) notFound();

  const manage = can(admin, "orders.manage");
  const mayRefund = can(admin, "orders.refund");
  const [{ data: invoiceRows }, invoiceSettings] = await Promise.all([
    db.from("invoices").select("id, number, kind, issued_at, total_cents, credits_invoice_id").eq("order_id", order.id).order("issued_at"),
    can(admin, "settings.read") ? loadInvoiceSettings(db) : Promise.resolve(null),
  ]);
  const invoices = (invoiceRows ?? []) as Pick<InvoiceRow, "id" | "number" | "kind" | "issued_at" | "total_cents" | "credits_invoice_id">[];
  const mainInvoice = invoices.find((i) => i.kind === "invoice");
  const creditNotes = invoices.filter((i) => i.kind === "credit_note");
  const leftToCredit = mainInvoice ? creditable(mainInvoice, creditNotes) : 0;
  const invoiceBlocker = invoiceSettings ? settingsProblem(invoiceSettings.business, invoiceSettings.invoicing) : null;
  const stripeOn = stripeStatus().available;
  const money = moneySummary(order.payments, order.total_cents);
  const blocker = productionBlocker({
    status: order.status,
    requiresLogoReview: order.requires_logo_review,
    logoApproved: Boolean(order.logo_approved_at),
  });
  const customerName = [order.customer?.first_name, order.customer?.last_name].filter(Boolean).join(" ");
  const shipping = asAddress(order.shipping_address);
  const billing = asAddress(order.billing_address);
  const trackingLink = safeHttpUrl(order.tracking_url);
  // One-time keys for refunds; a new page load (after each attempt) brings new keys and empty forms.
  const cancelKey = randomUUID();
  const refundKey = randomUUID();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <NextLink href="/beheer/bestellingen" prefetch={false} className="self-start text-sm font-semibold text-accent hover:underline">
          ← Alle bestellingen
        </NextLink>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold">{order.order_number}</h1>
          <OrderStatusBadge status={order.status} className="text-sm" />
          {order.requires_logo_review && !order.logo_approved_at && !["cancelled", "refunded"].includes(order.status) && (
            <a href="#logo" className="rounded-pill bg-[#fbeee8] px-2.5 py-0.5 text-sm font-semibold text-accent-strong">
              Logo controleren
            </a>
          )}
        </div>
        <p className="text-body">
          Besteld op {formatDateTime(order.created_at)} · {formatEuro(order.total_cents)} · {order.locale === "nl" ? "Nederlandstalig" : "Engelstalig"}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-6">
          {/* ── What to do next ── */}
          {manage && (
            <Section title="Volgende stap" id="stap">
              {order.status === "pending_payment" && (
                <div className="flex flex-col gap-4">
                  <p className="text-body">
                    Nog niet betaald. De bestelling wordt pas “Betaald” wanneer de betaling door Stripe is bevestigd; dat
                    kan niet met de hand.
                  </p>
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold text-accent">Onbetaalde bestelling annuleren</summary>
                    <div className="mt-4">
                      <CancelUnpaidForm orderId={order.id} />
                    </div>
                  </details>
                </div>
              )}
              {order.status === "paid" &&
                (blocker ? (
                  <p className="text-body">
                    {blocker}{" "}
                    <a href="#logo" className="font-semibold text-accent hover:underline">
                      Naar de logocontrole
                    </a>
                  </p>
                ) : (
                  <div className="flex flex-col gap-3">
                    <p className="text-body">Betaald op {formatDateTime(order.paid_at)}. Klaar om te maken.</p>
                    <div className="flex">
                      <StepButton orderId={order.id} from="paid" to="in_production" tone="primary">
                        Productie starten
                      </StepButton>
                    </div>
                  </div>
                ))}
              {order.status === "in_production" && (
                <div className="flex flex-col gap-5">
                  <p className="text-body">Vul de verzendgegevens in zodra het pakket de deur uit gaat.</p>
                  <ShipForm orderId={order.id} />
                  <div className="border-t border-line pt-4">
                    <StepButton orderId={order.id} from="in_production" to="paid" confirm="Productie terugzetten naar “Betaald”?">
                      Terug naar “Betaald”
                    </StepButton>
                  </div>
                </div>
              )}
              {(order.status === "shipped" || order.status === "delivered") && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap gap-3">
                    {order.status === "shipped" ? (
                      <>
                        <StepButton orderId={order.id} from="shipped" to="delivered" tone="primary">
                          Markeren als afgeleverd
                        </StepButton>
                        <StepButton orderId={order.id} from="shipped" to="in_production" confirm="Terugzetten naar “In productie”? De verzendtijd wordt gewist.">
                          Terug naar productie
                        </StepButton>
                      </>
                    ) : (
                      <StepButton orderId={order.id} from="delivered" to="shipped" confirm="Terugzetten naar “Verzonden”?">
                        Terug naar “Verzonden”
                      </StepButton>
                    )}
                    <ResendShippedButton orderId={order.id} alreadySent={Boolean(order.shipped_email_sent_at)} />
                  </div>
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold text-accent">Verzendgegevens wijzigen</summary>
                    <div className="mt-4">
                      <TrackingForm orderId={order.id} carrier={order.carrier} code={order.tracking_code} url={order.tracking_url} />
                    </div>
                  </details>
                </div>
              )}
              {(order.status === "cancelled" || order.status === "refunded") && (
                <p className="text-body">
                  {order.status === "cancelled" ? `Geannuleerd op ${formatDateTime(order.cancelled_at)}.` : "Volledig terugbetaald."}
                  {order.cancel_reason ? ` Reden: “${order.cancel_reason}”.` : ""} Er is geen actie meer nodig.
                </p>
              )}
            </Section>
          )}

          <Section title={order.items.length === 1 ? "Ontwerp" : `Ontwerpen (${order.items.length})`}>
            <Items order={order} />
          </Section>

          {order.requires_logo_review && (
            <Section title="Logocontrole" id="logo">
              <div className="flex flex-col gap-4">
                <p className="text-body">
                  {order.logo_approved_at
                    ? `Goedgekeurd op ${formatDateTime(order.logo_approved_at)}.`
                    : "Controleer of het logo scherp genoeg is en goed past. Neem bij twijfel contact op met de klant voordat u het goedkeurt."}
                </p>
                {manage && !["cancelled", "refunded"].includes(order.status) && (
                  <>
                    <LogoApproval
                      orderId={order.id}
                      approved={Boolean(order.logo_approved_at)}
                      canWithdraw={order.status === "paid" || order.status === "pending_payment"}
                    />
                    <LogoNoteForm orderId={order.id} note={order.logo_review_note} />
                  </>
                )}
                {!manage && order.logo_review_note && <p className="text-body">Notitie: {order.logo_review_note}</p>}
              </div>
            </Section>
          )}

          <Section title="Notities">
            {manage ? <NotesForm orderId={order.id} notes={order.notes} /> : <p className="text-body whitespace-pre-line">{order.notes || "Geen notities."}</p>}
          </Section>

          <Section title="Geschiedenis">
            <ol className="flex flex-col gap-2 text-[15px]">
              {[
                ...order.history.map((h) => ({
                  at: h.created_at,
                  text: h.from_status ? `${statusLabels[h.from_status]} → ${statusLabels[h.to_status]}` : `Aangemaakt: ${statusLabels[h.to_status]}`,
                  who: null as string | null,
                  key: `h-${h.created_at}-${h.to_status}`,
                })),
                ...order.events
                  .filter((e) => e.action !== "order.status_changed")
                  .map((e) => ({
                    at: e.created_at,
                    text: [auditLabel(e.action), describeDetails(e.details, {})].filter(Boolean).join(" · "),
                    who: e.actor_email,
                    key: `e-${e.id}`,
                  })),
              ]
                .sort((a, b) => (a.at < b.at ? 1 : -1))
                .map((e) => (
                  <li key={e.key} className="grid gap-x-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
                    <span className="text-muted">{formatDateTime(e.at)}</span>
                    <span>
                      {e.text}
                      {e.who && <span className="text-muted"> · {e.who}</span>}
                    </span>
                  </li>
                ))}
            </ol>
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Klant">
            <div className="flex flex-col gap-1 text-[15px]">
              {order.customer && can(admin, "customers.read") ? (
                <NextLink href={`/beheer/klanten/${order.customer.id}`} prefetch={false} className="font-semibold text-accent hover:underline">
                  {customerName || "Klant"}
                </NextLink>
              ) : (
                <p className="font-semibold">{customerName || "—"}</p>
              )}
              {order.customer?.email && (
                <a href={`mailto:${order.customer.email}?subject=${encodeURIComponent(`Uw bestelling ${order.order_number}`)}`} className="break-all text-accent hover:underline">
                  {order.customer.email}
                </a>
              )}
              {order.customer?.phone && <a href={`tel:${order.customer.phone.replace(/[^\d+]/g, "")}`}>{order.customer.phone}</a>}
            </div>
          </Section>

          <Section title="Verzending">
            <div className="flex flex-col gap-4">
              <AddressBlock address={shipping} />
              {order.carrier && (
                <Facts
                  rows={[
                    ["Vervoerder", carrierLabel(order.carrier)],
                    ["Code", order.tracking_code ?? "—"],
                    ...(trackingLink
                      ? ([["Volglink", <a key="t" href={trackingLink} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Openen ↗</a>]] as [string, ReactNode][])
                      : []),
                    ["Verzonden", formatDateTime(order.shipped_at)],
                    ["Mail aan klant", order.shipped_email_sent_at ? formatDateTime(order.shipped_email_sent_at) : "Niet verstuurd"],
                    ...(order.delivered_at ? ([["Afgeleverd", formatDateTime(order.delivered_at)]] as [string, ReactNode][]) : []),
                  ]}
                />
              )}
            </div>
          </Section>

          {billing && (
            <Section title="Factuuradres">
              <AddressBlock address={billing} />
            </Section>
          )}

          <Section title="Factuur" id="factuur">
            <div className="flex flex-col gap-4">
              {invoices.length > 0 ? (
                <ul className="flex flex-col gap-2 text-[15px]">
                  {invoices.map((inv) => (
                    <li key={inv.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <a href={`/beheer/bestellingen/${order.id}/factuur/${inv.id}`} target="_blank" rel="noopener" className="font-semibold text-accent hover:underline">
                        {inv.kind === "invoice" ? "Factuur" : "Creditnota"} {inv.number} (PDF)
                      </a>
                      <span className="text-sm text-muted">
                        {formatDateTime(inv.issued_at)} · {inv.total_cents < 0 ? "− " : ""}
                        {formatEuro(Math.abs(inv.total_cents))}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : order.paid_at ? (
                <p className="text-sm text-body">
                  {invoiceBlocker
                    ? `Nog geen factuur. ${invoiceBlocker} Dat kan de eigenaar bij Instellingen.`
                    : "Nog geen factuur (de bestelling werd betaald voordat facturen aan stonden)."}
                </p>
              ) : (
                <p className="text-sm text-muted">De factuur wordt gemaakt zodra de bestelling betaald is.</p>
              )}
              {!mainInvoice && order.paid_at && manage && !invoiceBlocker && <IssueInvoiceButton orderId={order.id} />}
              {mainInvoice && mayRefund && leftToCredit > 0 && (
                <details className="border-t border-line pt-4">
                  <summary className="cursor-pointer text-sm font-semibold text-accent">Creditnota maken</summary>
                  <p className="mt-2 text-sm text-body">
                    Na een terugbetaling hoort een creditnota bij de factuur. Hij krijgt een eigen nummer in dezelfde reeks.
                  </p>
                  <div className="mt-3">
                    <CreditNoteForm
                      invoiceId={mainInvoice.id}
                      maxCents={leftToCredit}
                      suggestedCents={Math.min(leftToCredit, Math.max(0, money.refundedCents + creditNotes.reduce((s, c) => s + c.total_cents, 0)))}
                    />
                  </div>
                </details>
              )}
            </div>
          </Section>

          <Section title="Betaling" id="betaling">
            <div className="flex flex-col gap-4">
              <Facts
                rows={[
                  ["Subtotaal", formatEuro(order.subtotal_cents)],
                  ["Verzending", order.shipping_cents === 0 ? "Gratis" : formatEuro(order.shipping_cents)],
                  ...(order.discount_cents > 0 ? ([[order.discount_code ? `Korting (${order.discount_code})` : "Korting", `− ${formatEuro(order.discount_cents)}`]] as [string, ReactNode][]) : []),
                  ["Totaal", <strong key="t">{formatEuro(order.total_cents)}</strong>],
                  ["Betaald op", formatDateTime(order.paid_at)],
                  ...(money.refundedCents > 0 ? ([["Terugbetaald", formatEuro(money.refundedCents)]] as [string, ReactNode][]) : []),
                ]}
              />
              {order.payments.length > 0 && (
                <ul className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
                  {order.payments.map((p) => (
                    <li key={p.id} className="flex flex-wrap justify-between gap-x-3">
                      <span>
                        {p.kind === "payment" ? "Betaling" : "Terugbetaling"} · {formatDateTime(p.created_at)}
                        {p.reason ? <span className="block text-muted">“{p.reason}”</span> : null}
                      </span>
                      <span className={p.status === "failed" ? "font-semibold text-accent-strong" : ""}>
                        {p.kind === "refund" ? "− " : ""}
                        {formatEuro(p.amount_cents)} · {paymentStatus[p.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {mayRefund && refundableStatuses.includes(order.status) && money.refundableCents > 0 && (
                <div className="flex flex-col gap-4 border-t border-line pt-4">
                  {!stripeOn ? (
                    <p className="text-sm text-muted">Terugbetalen en annuleren van betaalde bestellingen kan zodra Stripe is gekoppeld.</p>
                  ) : (
                    <>
                      {(order.status === "paid" || order.status === "in_production") && (
                        <details>
                          <summary className="cursor-pointer text-sm font-semibold text-accent-strong">Annuleren en volledig terugbetalen</summary>
                          <div className="mt-4">
                            <RefundForm orderId={order.id} refundableCents={money.refundableCents} key={cancelKey} attemptKey={cancelKey} cancel />
                          </div>
                        </details>
                      )}
                      <details>
                        <summary className="cursor-pointer text-sm font-semibold text-accent">
                          {order.status === "shipped" || order.status === "delivered" ? "Terugbetalen (retour of compensatie)" : "Deel terugbetalen"}
                        </summary>
                        <div className="mt-4">
                          <RefundForm orderId={order.id} refundableCents={money.refundableCents} key={refundKey} attemptKey={refundKey} />
                        </div>
                      </details>
                    </>
                  )}
                </div>
              )}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
