"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { isProductEnabled } from "@/catalog/availability";
import { requireAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/request-info";
import { formatEuro, MAX_PRICE_CENTS, parseEuros, parseEurosOrZero } from "@/lib/orders/admin-rules";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type PriceFormState = { error?: string; message?: string };

const PAGE = "/beheer/prijzen";
const countryNames = { NL: "Nederland", BE: "België", DE: "Duitsland" } as const;
const slugSchema = z.string().regex(/^[a-z0-9-]+$/).max(60);
const countrySchema = z.enum(["NL", "BE", "DE"]);

async function audit(db: SessionDb, action: string, entity: string, entityId: string, details: Json) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: entity, p_entity_id: entityId, p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

/** Same site, signed in with two-step login, products.manage. Changes run with the administrator's own rights. */
async function authorise() {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin("products.manage");
}

const money = (cents: number | null) => (cents === null ? "niet vastgesteld" : cents === 0 ? "gratis" : formatEuro(cents));

/** Shop pages pick up the change straight away (they cache prices for a few minutes otherwise). */
function refreshShop() {
  updateTag("products");
  revalidatePath(PAGE);
}

// ─────────────────────────── Model prices ───────────────────────────
export async function saveProductPrice(_prev: PriceFormState, form: FormData): Promise<PriceFormState> {
  const { db } = await authorise();
  const slug = slugSchema.safeParse(form.get("slug"));
  if (!slug.success) return { error: "Ongeldige aanvraag." };
  const raw = String(form.get("price") ?? "").trim();
  const cents = raw === "" ? null : parseEuros(raw);
  if (raw !== "" && cents === null) return { error: "Vul een geldig bedrag in, bijvoorbeeld 349,00." };
  if (cents !== null && cents > MAX_PRICE_CENTS) return { error: `Het maximum is ${formatEuro(MAX_PRICE_CENTS)}.` };

  const { data: current } = await db.from("products").select("name, price_from_cents").eq("slug", slug.data).maybeSingle();
  if (!current) return { error: "Model niet gevonden." };
  if (current.price_from_cents === cents) return { message: "Geen wijziging." };

  const { data, error } = await db.from("products").update({ price_from_cents: cents }).eq("slug", slug.data).select("slug");
  if (error || !data?.length) return { error: "Opslaan is niet gelukt. Probeer het opnieuw." };

  await audit(db, "product.price_changed", "product", slug.data, {
    product: current.name,
    from: money(current.price_from_cents),
    to: money(cents),
  });
  refreshShop();
  return { message: cents === null ? "Prijs gewist: dit model kan nu niet worden besteld." : `Nieuwe prijs ${formatEuro(cents)} staat op de website.` };
}

export async function setProductAvailable(_prev: PriceFormState, form: FormData): Promise<PriceFormState> {
  const { db } = await authorise();
  const slug = slugSchema.safeParse(form.get("slug"));
  if (!slug.success) return { error: "Ongeldige aanvraag." };
  const active = form.get("active") === "true";

  const { data: all } = await db.from("products").select("slug, name, active");
  const product = all?.find((p) => p.slug === slug.data);
  if (!product) return { error: "Model niet gevonden." };
  // Never switch off the last model on offer: the shop would be empty.
  if (!active && !all!.some((p) => p.slug !== slug.data && p.active && isProductEnabled(p.slug))) {
    return { error: "Dit is het enige model dat online staat. Zet eerst een ander model online." };
  }

  const { data, error } = await db.from("products").update({ active }).eq("slug", slug.data).select("slug");
  if (error || !data?.length) return { error: "Opslaan is niet gelukt. Probeer het opnieuw." };
  await audit(db, active ? "product.made_available" : "product.made_unavailable", "product", slug.data, { product: product.name });
  refreshShop();
  return { message: active ? `${product.name} staat weer online.` : `${product.name} is offline gehaald.` };
}

// ─────────────────────────── Shipping ───────────────────────────
export async function saveShippingRate(_prev: PriceFormState, form: FormData): Promise<PriceFormState> {
  const { db } = await authorise();
  const country = countrySchema.safeParse(form.get("country"));
  if (!country.success) return { error: "Ongeldige aanvraag." };
  const raw = String(form.get("price") ?? "").trim();
  const cents = raw === "" ? null : parseEurosOrZero(raw);
  if (raw !== "" && cents === null) return { error: "Vul een geldig bedrag in, bijvoorbeeld 12,95 (of 0 voor gratis)." };
  if (cents !== null && cents > 50_000) return { error: "Het maximum voor verzending is € 500,00." };

  const { data: current } = await db.from("shipping_rates").select("price_cents").eq("country", country.data).maybeSingle();
  if (!current) return { error: "Land niet gevonden." };
  if (current.price_cents === cents) return { message: "Geen wijziging." };

  const { data, error } = await db.from("shipping_rates").update({ price_cents: cents }).eq("country", country.data).select("country");
  if (error || !data?.length) return { error: "Opslaan is niet gelukt. Probeer het opnieuw." };
  await audit(db, "shipping.price_changed", "shipping", country.data, {
    country: countryNames[country.data],
    from: money(current.price_cents),
    to: money(cents),
  });
  revalidatePath(PAGE);
  return { message: cents === null ? "Verzendprijs gewist: naar dit land kan nu niet worden besteld." : "Verzendkosten opgeslagen." };
}

export async function setShippingAvailable(_prev: PriceFormState, form: FormData): Promise<PriceFormState> {
  const { db } = await authorise();
  const country = countrySchema.safeParse(form.get("country"));
  if (!country.success) return { error: "Ongeldige aanvraag." };
  const active = form.get("active") === "true";

  const { data: all } = await db.from("shipping_rates").select("country, active");
  if (!active && !all?.some((r) => r.country !== country.data && r.active)) {
    return { error: "Naar minstens één land moet verzonden kunnen worden." };
  }
  const { data, error } = await db.from("shipping_rates").update({ active }).eq("country", country.data).select("country");
  if (error || !data?.length) return { error: "Opslaan is niet gelukt. Probeer het opnieuw." };
  await audit(db, active ? "shipping.enabled" : "shipping.disabled", "shipping", country.data, { country: countryNames[country.data] });
  revalidatePath(PAGE);
  return { message: active ? `Verzending naar ${countryNames[country.data]} staat aan.` : `Verzending naar ${countryNames[country.data]} staat uit.` };
}
