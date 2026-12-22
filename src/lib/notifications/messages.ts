/**
 * The e-mails the website sends to the shop itself: problem alerts, the
 * daily check, the weekly summary and a test message. Pure functions (no
 * database), in Dutch. They contain order numbers and links to /beheer,
 * never customer names, addresses or e-mail addresses.
 */
import { z } from "zod";
import { amsterdamStart } from "@/lib/admin/export-period";

export const problemKinds = ["payment_unprocessed", "confirmation_failed", "refund_problem", "checkout_failed"] as const;
export type ProblemKind = (typeof problemKinds)[number];
export const switchableKinds = [...problemKinds, "daily_check", "weekly_summary"] as const;
export type SwitchableKind = (typeof switchableKinds)[number];
export type NotificationKind = SwitchableKind | "test";

export const kindLabels: Record<NotificationKind, string> = {
  payment_unprocessed: "Betaling niet verwerkt",
  confirmation_failed: "Orderbevestiging niet verstuurd",
  refund_problem: "Probleem met een terugbetaling",
  checkout_failed: "Afrekenen mislukt",
  daily_check: "Dagelijkse controle",
  weekly_summary: "Weekoverzicht",
  test: "Testmelding",
};

export const kindDescriptions: Record<SwitchableKind, string> = {
  payment_unprocessed: "Een klant heeft betaald, maar de bestelling kon niet als betaald worden verwerkt. Direct.",
  confirmation_failed: "De orderbevestiging aan een klant kon niet worden verstuurd. Direct.",
  refund_problem: "Stripe weigerde een terugbetaling, of die kon niet worden opgeslagen of mislukte later. Direct.",
  checkout_failed: "Een klant kon door een fout niet afrekenen. Direct.",
  daily_check: "Elke ochtend: bestellingen die te laat zijn en logo's die op goedkeuring wachten. Alleen als er iets is.",
  weekly_summary: "Maandagochtend: bestellingen, omzet, bezoekers en problemen van de afgelopen week.",
};

export const notificationSettingsSchema = z.object({
  recipient: z.string().trim().toLowerCase().max(254).email("Vul een geldig e-mailadres in."),
  off: z.array(z.enum(switchableKinds)).max(switchableKinds.length).default([]),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

/** The kinds that are an immediate problem alert, with how long repeats are bundled. */
export const PROBLEM_WINDOW = "1 hour";

/** Production time promised on the website. */
export const PRODUCTION_WORKING_DAYS = 14;
/** A logo waits for approval longer than this → mentioned in the daily check. */
export const LOGO_WAIT_DAYS = 2;

// ─────────────────────────── Building blocks ───────────────────────────

type Block = { p: string } | { list: { text: string; href?: string }[] } | { link: { label: string; href: string } } | { heading: string };
export type Message = { subject: string; text: string; html: string };

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function render(subject: string, blocks: Block[], base: string): Message {
  const all: Block[] = [...blocks, { p: `Deze e-mail komt van uw website. Meldingen en instellingen: ${base}/beheer/meldingen` }];
  const text = all
    .map((b) =>
      "p" in b ? b.p
      : "heading" in b ? b.heading.toUpperCase()
      : "link" in b ? `${b.link.label}: ${b.link.href}`
      : b.list.map((i) => `- ${i.text}${i.href ? ` (${i.href})` : ""}`).join("\n"),
    )
    .join("\n\n");
  const html = all
    .map((b) =>
      "p" in b ? `<p style="margin:0 0 14px">${escape(b.p).replace(/\n/g, "<br>")}</p>`
      : "heading" in b ? `<h2 style="margin:22px 0 8px;font-size:16px">${escape(b.heading)}</h2>`
      : "link" in b ? `<p style="margin:0 0 14px"><a href="${escape(b.link.href)}" style="color:#7a4320">${escape(b.link.label)}</a></p>`
      : `<ul style="margin:0 0 14px;padding-left:20px">${b.list
          .map((i) => `<li style="margin:0 0 4px">${i.href ? `<a href="${escape(i.href)}" style="color:#7a4320">${escape(i.text)}</a>` : escape(i.text)}</li>`)
          .join("")}</ul>`,
    )
    .join("");
  return {
    subject: `[The Watch Cases] ${subject}`,
    text,
    html: `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1c1917;max-width:600px">${html}</div>`,
  };
}

const euro = (cents: number) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
const dateTime = (d: Date) =>
  new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
const date = (d: Date) => new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short" }).format(d);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const orderHref = (base: string, id: string) => `${base}/beheer/bestellingen/${id}`;

/**
 * A short, safe description of an error for an e-mail: no e-mail addresses,
 * phone numbers or long tokens, at most 300 characters.
 */
export function describeError(e: unknown): string {
  const raw =
    e instanceof Error ? `${e.name === "Error" ? "" : `${e.name}: `}${e.message}`
    : typeof e === "string" ? e
    : e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message)
    : "Onbekende fout";
  const clean = raw
    .replace(/[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}/gi, "[e-mailadres]")
    .replace(/\+?\d[\d\s-]{7,}\d/g, "[nummer]")
    .replace(/\b(sk|rk|pk|whsec|re)_[A-Za-z0-9_]{6,}/g, "[sleutel]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}(\.[A-Za-z0-9_-]+)*/g, "[sleutel]")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > 300 ? `${clean.slice(0, 297)}...` : clean || "Onbekende fout";
}

// ─────────────────────────── Problem alerts ───────────────────────────

export type Problem = {
  kind: ProblemKind;
  /** What happened, in one or two sentences. */
  summary: string;
  order?: { id?: string | null; number?: string | null } | null;
  /** Reference at Stripe (session, payment or refund id), not personal data. */
  reference?: string | null;
  error?: unknown;
};

const advice: Record<ProblemKind, string> = {
  payment_unprocessed:
    "Controleer de betaling in Stripe en de bestelling in /beheer. Stripe probeert het automatisch opnieuw; krijgt u deze melding vaker, neem dan contact op met de ontwikkelaar.",
  confirmation_failed:
    "De klant heeft waarschijnlijk geen orderbevestiging gekregen. Controleer de e-mailinstellingen (Resend) en stuur de klant zo nodig zelf een bevestiging.",
  refund_problem: "Controleer de terugbetaling in Stripe en op de bestelpagina in /beheer, zodat beide hetzelfde laten zien.",
  checkout_failed:
    "Plaats zelf een testbestelling om te zien of het probleem blijft, en controleer of Stripe en Supabase werken. De klant kreeg een foutmelding en heeft niet betaald.",
};

export function problemMessage(p: Problem, opts: { base: string; at: Date; previousRepeats?: number }): Message {
  const number = p.order?.number ?? null;
  const blocks: Block[] = [{ p: p.summary }, { p: advice[p.kind] }];
  if (number || p.order?.id) {
    blocks.push(
      p.order?.id ? { link: { label: `Bestelling ${number ?? "bekijken"}`, href: orderHref(opts.base, p.order.id) } } : { p: `Bestelling: ${number}` },
    );
  }
  const details = [
    `Tijdstip: ${dateTime(opts.at)}`,
    ...(p.reference ? [`Referentie bij Stripe: ${p.reference}`] : []),
    ...(p.error !== undefined ? [`Technische melding: ${describeError(p.error)}`] : []),
  ];
  blocks.push({ p: details.join("\n") });
  if (opts.previousRepeats) {
    blocks.push({
      p: `Dit probleem deed zich na de vorige melding nog ${plural(opts.previousRepeats, "keer", "keer")} voor. Herhalingen binnen een uur worden niet apart gemaild.`,
    });
  }
  return render(`${kindLabels[p.kind]}${number ? `: ${number}` : ""}`, blocks, opts.base);
}

// ─────────────────────────── Daily check ───────────────────────────

/** Weekdays (Mon–Fri) after `from` up to and including `to`, in Amsterdam. Holidays are not counted separately. */
export function workingDaysBetween(from: Date, to: Date): number {
  const day = (d: Date) => {
    const [y, m, dd] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(d).split("-").map(Number);
    return Date.UTC(y, m - 1, dd);
  };
  let count = 0;
  for (let t = day(from) + 86400000; t <= day(to); t += 86400000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) count++;
  }
  return count;
}

export type OpenOrder = {
  id: string;
  order_number: string;
  status: string;
  paid_at: string | null;
  requires_logo_review: boolean;
  logo_approved_at: string | null;
};

export type DailyFindings = {
  late: { id: string; number: string; paidAt: Date; workingDays: number }[];
  logos: { id: string; number: string; paidAt: Date; days: number }[];
};

/** Paid orders past the production time, and logos waiting too long for approval. */
export function dailyFindings(orders: OpenOrder[], now: Date): DailyFindings {
  const late: DailyFindings["late"] = [];
  const logos: DailyFindings["logos"] = [];
  for (const o of orders) {
    if (!o.paid_at || !["paid", "in_production"].includes(o.status)) continue;
    const paidAt = new Date(o.paid_at);
    const workingDays = workingDaysBetween(paidAt, now);
    if (workingDays > PRODUCTION_WORKING_DAYS) late.push({ id: o.id, number: o.order_number, paidAt, workingDays });
    const days = Math.floor((now.getTime() - paidAt.getTime()) / 86400000);
    if (o.requires_logo_review && !o.logo_approved_at && days >= LOGO_WAIT_DAYS) logos.push({ id: o.id, number: o.order_number, paidAt, days });
  }
  late.sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
  logos.sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
  return { late, logos };
}

/** null when there is nothing to report. */
export function dailyMessage(f: DailyFindings, base: string): Message | null {
  if (f.late.length === 0 && f.logos.length === 0) return null;
  const parts = [
    ...(f.late.length ? [`${plural(f.late.length, "bestelling", "bestellingen")} te laat`] : []),
    ...(f.logos.length ? [`${plural(f.logos.length, "logo wacht", "logo's wachten")} op goedkeuring`] : []),
  ];
  const blocks: Block[] = [];
  if (f.late.length) {
    blocks.push(
      { heading: "Te laat" },
      { p: `Betaald, maar na ${PRODUCTION_WORKING_DAYS} werkdagen nog niet verzonden (de productietijd op de website).` },
      {
        list: f.late.map((o) => ({
          text: `${o.number}: betaald op ${date(o.paidAt)}, ${plural(o.workingDays, "werkdag", "werkdagen")} geleden`,
          href: orderHref(base, o.id),
        })),
      },
    );
  }
  if (f.logos.length) {
    blocks.push(
      { heading: "Logo's die wachten" },
      { p: "Deze bestellingen kunnen pas in productie als u het logo hebt goedgekeurd." },
      {
        list: f.logos.map((o) => ({ text: `${o.number}: betaald op ${date(o.paidAt)}, wacht ${plural(o.days, "dag", "dagen")}`, href: orderHref(base, o.id) })),
      },
    );
  }
  return render(`Dagelijkse controle: ${parts.join(", ")}`, blocks, base);
}

// ─────────────────────────── Weekly summary ───────────────────────────

export type WeeklyFigures = {
  orders: number;
  revenue_cents: number;
  previous_orders: number;
  previous_revenue_cents: number;
  boxes: number;
  refunded_cents: number;
  discount_orders: number;
  discount_cents: number;
  models: { label: string; n: number }[];
  exteriors: { label: string; n: number }[];
  interiors: { label: string; n: number }[];
  visitors: number;
  open: Partial<Record<"paid" | "in_production" | "shipped", number>>;
  problems: Partial<Record<ProblemKind, number>>;
};

/** Last week, Monday 00:00 up to this Monday 00:00 in Amsterdam (the week before `now`'s week). */
export function previousWeek(now: Date): { from: Date; to: Date } {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(now).split("-").map(Number);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
  return { from: amsterdamStart(y, m, d - weekday - 7), to: amsterdamStart(y, m, d - weekday) };
}

/** Monday in Amsterdam? */
export function isMonday(now: Date): boolean {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", weekday: "short" }).format(now) === "Mon";
}

const change = (now: number, before: number, fmt: (n: number) => string) => `${fmt(now)} (week ervoor: ${fmt(before)})`;

export function weeklyMessage(w: WeeklyFigures, period: { from: Date; to: Date }, opts: { base: string; color: (id: string) => string }): Message {
  const last = new Date(period.to.getTime() - 1);
  const range = `${date(period.from)} – ${new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric" }).format(last)}`;
  const conversion = w.visitors > 0 ? `${((w.orders / w.visitors) * 100).toLocaleString("nl-NL", { maximumFractionDigits: 1 })}%` : "–";
  const top = (items: { label: string; n: number }[], name: (s: string) => string) =>
    items.length ? items.map((i) => `${name(i.label)} (${i.n})`).join(", ") : "–";
  const problems = problemKinds.filter((k) => (w.problems[k] ?? 0) > 0);

  const blocks: Block[] = [
    { heading: "Verkoop" },
    {
      list: [
        { text: `Bestellingen: ${change(w.orders, w.previous_orders, String)}` },
        { text: `Omzet: ${change(w.revenue_cents, w.previous_revenue_cents, euro)}` },
        { text: `Horlogeboxen: ${w.boxes}` },
        { text: `Terugbetaald: ${euro(w.refunded_cents)}` },
        { text: `Met kortingscode: ${plural(w.discount_orders, "bestelling", "bestellingen")}, samen ${euro(w.discount_cents)} korting` },
      ],
    },
    { heading: "Bezoekers" },
    { list: [{ text: `Bezoekers: ${w.visitors}` }, { text: `Conversie (bestellingen per bezoeker): ${conversion}` }] },
    { heading: "Meest gekozen" },
    {
      list: [
        { text: `Modellen: ${top(w.models, (s) => s)}` },
        { text: `Buitenkant: ${top(w.exteriors, opts.color)}` },
        { text: `Binnenkant: ${top(w.interiors, opts.color)}` },
      ],
    },
    { heading: "Openstaande bestellingen" },
    {
      list: [
        { text: `Betaald, nog niet in productie: ${w.open.paid ?? 0}` },
        { text: `In productie: ${w.open.in_production ?? 0}` },
        { text: `Verzonden, nog niet bezorgd: ${w.open.shipped ?? 0}` },
      ],
    },
    { heading: "Problemen" },
    problems.length ? { list: problems.map((k) => ({ text: `${kindLabels[k]}: ${w.problems[k]}×` })) } : { p: "Geen problemen gemeld." },
    { link: { label: "Naar het overzicht in /beheer", href: `${opts.base}/beheer` } },
  ];
  return render(`Weekoverzicht ${range}`, blocks, opts.base);
}

export function testMessage(base: string, at: Date): Message {
  return render(
    "Testmelding",
    [
      { p: "Dit is een testmelding vanaf /beheer/meldingen. Komt deze e-mail aan, dan werken de meldingen." },
      { p: `Verstuurd op ${dateTime(at)}.` },
    ],
    base,
  );
}
