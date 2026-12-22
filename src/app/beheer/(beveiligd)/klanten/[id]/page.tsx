import type { Metadata } from "next";
import NextLink from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { can, requireAdmin } from "@/lib/admin/auth";
import { formatDateTime } from "@/lib/admin/audit-labels";
import { getCustomer, requestStatuses, requestTypes } from "@/lib/admin/customers";
import { formatEuro, statusLabels } from "@/lib/orders/admin-rules";
import { AnonymizeForm, CustomerForm, RegisterRequestForm, RequestStatusForm } from "@/components/beheer/customer-forms";
import { OrderStatusBadge } from "@/components/beheer/order-status";

export const metadata: Metadata = { title: "Klant" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-paper p-5 sm:p-6">
      <h2 className="mb-4 text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

const date = (iso: string | null) => (iso ? formatDateTime(iso).replace(/,.*$/, "") : "—");

export default async function CustomerPage({ params }: PageProps<"/beheer/klanten/[id]">) {
  const { admin, db } = await requireAdmin("customers.read");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const detail = await getCustomer(db, id);
  if (!detail) notFound();
  const { customer, orders, requests, newsletter, openOrders } = detail;
  const anonymized = !!customer.anonymized_at;
  const name = [customer.first_name, customer.last_name].filter(Boolean).join(" ");
  const manage = can(admin, "customers.manage") && !anonymized;
  const openRequests = requests.filter((r) => r.status === "open" || r.status === "in_progress");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <NextLink href="/beheer/klanten" prefetch={false} className="text-sm font-semibold text-accent hover:underline">← Alle klanten</NextLink>
        <h1 className="mt-2 text-3xl font-bold">{anonymized ? "Geanonimiseerde klant" : name || customer.email}</h1>
        <p className="mt-1 text-body">
          {anonymized
            ? `Persoonsgegevens verwijderd op ${formatDateTime(customer.anonymized_at)}. Bedragen en facturen blijven bewaard.`
            : `Klant sinds ${date(customer.created_at)} · ${orders.length} ${orders.length === 1 ? "bestelling" : "bestellingen"}`}
        </p>
        {openRequests.length > 0 && (
          <p role="status" className="mt-3 max-w-2xl rounded-card border border-[#e9d3a8] bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4b06]">
            {openRequests.length === 1 ? "Er is een open privacyverzoek" : `Er zijn ${openRequests.length} open privacyverzoeken`}, uiterlijk te beantwoorden op{" "}
            {date(openRequests.map((r) => r.due_at).sort()[0])}.
          </p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="flex flex-col gap-6">
          <Section title="Bestellingen">
            {orders.length === 0 ? (
              <p className="text-body">Nog geen bestellingen.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line">
                {orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <span>
                      {can(admin, "orders.read") ? (
                        <NextLink href={`/beheer/bestellingen/${o.id}`} prefetch={false} className="font-semibold text-accent hover:underline">{o.order_number}</NextLink>
                      ) : (
                        <span className="font-semibold">{o.order_number}</span>
                      )}
                      <span className="block text-sm text-muted">{date(o.created_at)}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{formatEuro(o.total_cents)}</span>
                      <OrderStatusBadge status={o.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Privacyverzoeken (AVG)">
            <div className="flex flex-col gap-5">
              {requests.length > 0 && (
                <ul className="flex flex-col divide-y divide-line">
                  {requests.map((r) => (
                    <li key={r.id} className="grid gap-3 py-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
                      <div className="text-sm">
                        <p className="font-semibold">{requestTypes[r.type]}</p>
                        <p className="text-muted">Ontvangen {date(r.received_at)}</p>
                        <p className="text-muted">{r.completed_at ? `${requestStatuses[r.status]} ${date(r.completed_at)}` : `Uiterlijk ${date(r.due_at)}`}</p>
                      </div>
                      {can(admin, "customers.manage") ? (
                        <RequestStatusForm id={r.id} customerId={customer.id} status={r.status} notes={r.notes ?? ""} statuses={requestStatuses} />
                      ) : (
                        <p className="text-sm">{requestStatuses[r.status]}{r.notes ? ` · ${r.notes}` : ""}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {manage && (
                <div className={requests.length > 0 ? "border-t border-line pt-4" : undefined}>
                  <h3 className="mb-3 text-sm font-bold">Nieuw verzoek registreren</h3>
                  <RegisterRequestForm customerId={customer.id} types={requestTypes} today={new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date())} />
                </div>
              )}
              {requests.length === 0 && !manage && <p className="text-body">Geen verzoeken.</p>}
            </div>
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <Section title="Gegevens">
            {anonymized ? (
              <p className="text-body">Verwijderd.</p>
            ) : (
              <div className="flex flex-col gap-4">
                <p className="text-[15px]">
                  <a href={`mailto:${customer.email}`} className="break-all text-accent hover:underline">{customer.email}</a>
                  {customer.phone && <span className="block">{customer.phone}</span>}
                  <span className="block text-sm text-muted">
                    Nieuwsbrief: {newsletter ? (newsletter.unsubscribed_at ? "afgemeld" : newsletter.confirmed_at ? "aangemeld" : "aangemeld, niet bevestigd") : "nee"}
                  </span>
                </p>
                {manage && <CustomerForm id={customer.id} firstName={customer.first_name ?? ""} lastName={customer.last_name ?? ""} phone={customer.phone ?? ""} />}
              </div>
            )}
          </Section>

          {can(admin, "customers.export") && (
            <Section title="Gegevens downloaden">
              <p className="mb-3 text-sm text-body">
                Alle gegevens van deze klant in één bestand (JSON), voor een verzoek om inzage of overdracht. Bevat persoonsgegevens:
                stuur het alleen naar de klant zelf.
              </p>
              <a href={`/beheer/klanten/${customer.id}/gegevens`} download className="inline-flex min-h-11 items-center rounded-pill border border-line-strong px-5 text-sm font-semibold hover:border-ink">
                Download gegevens
              </a>
            </Section>
          )}

          {can(admin, "customers.delete") && !anonymized && (
            <Section title="Persoonsgegevens verwijderen">
              <div className="flex flex-col gap-3 text-sm text-body">
                <p>
                  Voor een verzoek om verwijdering. Naam, e-mail, telefoon, adressen, graveringen, logo&apos;s en de
                  nieuwsbriefinschrijving worden gewist. Bedragen, bestelnummers en facturen blijven 7 jaar bewaard: dat is
                  wettelijk verplicht.
                </p>
                {openOrders > 0 ? (
                  <p role="status" className="font-semibold text-accent-strong">
                    Kan nog niet: {openOrders === 1 ? "er loopt nog een bestelling" : `er lopen nog ${openOrders} bestellingen`} ({statusLabels.paid.toLowerCase()}, in productie of verzonden).
                  </p>
                ) : (
                  <AnonymizeForm customerId={customer.id} />
                )}
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
