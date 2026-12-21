import { site } from "@/config/site";
import type { Locale } from "@/i18n/config";
import type { Email } from "./send";

export type ShippedData = {
  locale: Locale;
  to: string;
  firstName: string;
  orderNumber: string;
  carrier: string;
  trackingCode: string | null;
  trackingUrl: string | null;
};

const copy = {
  nl: {
    subject: (n: string) => `Uw bestelling ${n} is onderweg`,
    greeting: (name: string) => (name ? `Beste ${name},` : "Beste klant,"),
    body: (n: string) => `Goed nieuws: uw bestelling ${n} is verzonden.`,
    carrier: "Vervoerder",
    code: "Track & trace-code",
    follow: "Volg uw pakket",
    questions: `Vragen? Beantwoord deze e-mail of schrijf naar ${site.email}.`,
    sign: "Met vriendelijke groet,\nThe Watch Cases Amsterdam",
  },
  en: {
    subject: (n: string) => `Your order ${n} is on its way`,
    greeting: (name: string) => (name ? `Dear ${name},` : "Dear customer,"),
    body: (n: string) => `Good news: your order ${n} has been shipped.`,
    carrier: "Carrier",
    code: "Tracking code",
    follow: "Track your parcel",
    questions: `Questions? Reply to this e-mail or write to ${site.email}.`,
    sign: "Kind regards,\nThe Watch Cases Amsterdam",
  },
} as const;

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "Your order is on its way", with the carrier and track & trace. Plain text plus simple HTML. */
export function orderShippedEmail(d: ShippedData): Email {
  const c = copy[d.locale];
  const facts = [`${c.carrier}: ${d.carrier}`, ...(d.trackingCode ? [`${c.code}: ${d.trackingCode}`] : [])];

  const text = [
    c.greeting(d.firstName),
    "",
    c.body(d.orderNumber),
    "",
    ...facts,
    ...(d.trackingUrl ? ["", `${c.follow}: ${d.trackingUrl}`] : []),
    "",
    c.questions,
    "",
    c.sign,
  ].join("\n");

  const button = d.trackingUrl
    ? `<p style="margin:28px 0"><a href="${escape(d.trackingUrl)}" style="display:inline-block;background:#15120f;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:2px;font-size:14px">${escape(c.follow)}</a></p>`
    : "";
  const html = `<!doctype html><html lang="${d.locale}"><body style="margin:0;background:#f7f4f0;font-family:Helvetica,Arial,sans-serif;color:#15120f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:3px" cellpadding="0" cellspacing="0"><tr><td style="padding:32px">
<p style="margin:0 0 24px;letter-spacing:.26em;font-size:14px;text-align:center">THE WATCH CASES</p>
<p>${escape(c.greeting(d.firstName))}</p>
<p style="line-height:1.6;color:#4f4943">${escape(c.body(d.orderNumber))}</p>
${facts.map((f) => `<p style="margin:4px 0;color:#4f4943">${escape(f)}</p>`).join("")}
${button}
<p style="margin-top:28px;line-height:1.6;color:#4f4943">${escape(c.questions)}</p>
<p style="white-space:pre-line;color:#4f4943">${escape(c.sign)}</p>
</td></tr></table></td></tr></table></body></html>`;

  return { to: d.to, subject: c.subject(d.orderNumber), text, html, replyTo: site.email };
}
