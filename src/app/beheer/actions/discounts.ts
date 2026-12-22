"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { describeDiscount, parseLimits, parseNewDiscount } from "@/lib/admin/discount-form";
import { sameOrigin } from "@/lib/admin/request-info";
import { formatEuro } from "@/lib/orders/admin-rules";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type DiscountFormState = { error?: string; message?: string; fields?: Record<string, string> };

const PAGE = "/beheer/kortingscodes";
const failed = { error: "Opslaan is niet gelukt. Probeer het opnieuw." };

async function authorise() {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin("discounts.manage");
}

async function audit(db: SessionDb, action: string, id: string, details: Json) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: "discount_code", p_entity_id: id, p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

const reader = (form: FormData) => (name: string) => String(form.get(name) ?? "");

export async function createDiscount(_prev: DiscountFormState, form: FormData): Promise<DiscountFormState> {
  const { admin, db } = await authorise();
  const parsed = parseNewDiscount(reader(form));
  if (!parsed.ok) return { error: "Controleer de gemarkeerde velden.", fields: parsed.fields };
  const { data, error } = await db
    .from("discount_codes")
    .insert({ ...parsed.value, created_by: admin.id })
    .select("id, code")
    .single();
  if (error) {
    if (error.code === "23505") return { error: "Deze code bestaat al. Kies een andere.", fields: { code: "Deze code bestaat al." } };
    console.error("discount create failed", error.code);
    return failed;
  }
  await audit(db, "discount.created", data.id, { code: data.code, discount: describeDiscount(parsed.value.kind, parsed.value.value, formatEuro) });
  revalidatePath(PAGE);
  return { message: `Kortingscode ${data.code} aangemaakt.` };
}

export async function updateDiscount(_prev: DiscountFormState, form: FormData): Promise<DiscountFormState> {
  const { db } = await authorise();
  const id = z.guid().safeParse(form.get("id"));
  if (!id.success) return { error: "Ongeldige aanvraag." };
  const parsed = parseLimits(reader(form));
  if (!parsed.ok) return { error: "Controleer de gemarkeerde velden.", fields: parsed.fields };
  const { data, error } = await db.from("discount_codes").update(parsed.value).eq("id", id.data).select("code");
  if (error || !data?.length) {
    if (error) console.error("discount update failed", error.code);
    return failed;
  }
  await audit(db, "discount.updated", id.data, { code: data[0].code });
  revalidatePath(PAGE);
  return { message: "Wijzigingen opgeslagen." };
}

/** Pause or resume a code. Orders that already used it are not affected. */
export async function setDiscountActive(_prev: DiscountFormState, form: FormData): Promise<DiscountFormState> {
  const { db } = await authorise();
  const id = z.guid().safeParse(form.get("id"));
  const active = form.get("active") === "true";
  if (!id.success) return { error: "Ongeldige aanvraag." };
  const { data, error } = await db.from("discount_codes").update({ active }).eq("id", id.data).select("code");
  if (error || !data?.length) return failed;
  await audit(db, active ? "discount.activated" : "discount.paused", id.data, { code: data[0].code });
  revalidatePath(PAGE);
  return { message: active ? `${data[0].code} is weer actief.` : `${data[0].code} is gepauzeerd.` };
}
