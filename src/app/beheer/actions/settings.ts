"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { sameOrigin } from "@/lib/admin/request-info";
import { businessSchema, invoicingSchema } from "@/lib/invoices/settings-schema";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type SettingsFormState = { error?: string; message?: string; fields?: Record<string, string> };

const PAGE = "/beheer/instellingen";

async function authorise() {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin("settings.manage");
}

/** Saves one settings row with the administrator's own rights (settings.manage). */
async function save(db: SessionDb, key: string, value: Json) {
  const { data: existing } = await db.from("site_settings").select("key").eq("key", key).maybeSingle();
  const { error } = existing
    ? await db.from("site_settings").update({ value }).eq("key", key)
    : await db.from("site_settings").insert({ key, value, is_public: false });
  if (error) console.error("settings save failed", key, error.code);
  return !error;
}

async function audit(db: SessionDb, setting: string) {
  const { error } = await db.rpc("log_admin_action", { p_action: "settings.updated", p_entity: "settings", p_entity_id: setting, p_details: { setting } });
  if (error) console.error("audit log failed", error.code);
}

const firstErrors = (issues: { path: PropertyKey[]; message: string }[]) => {
  const fields: Record<string, string> = {};
  for (const i of issues) {
    const key = i.path.map(String).join(".");
    fields[key] ??= i.message;
  }
  return fields;
};

export async function saveBusiness(_prev: SettingsFormState, form: FormData): Promise<SettingsFormState> {
  const { db } = await authorise();
  const parsed = businessSchema.safeParse(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])));
  if (!parsed.success) return { error: "Controleer de gemarkeerde velden.", fields: firstErrors(parsed.error.issues) };
  if (!(await save(db, "business", parsed.data as unknown as Json))) return { error: "Opslaan is niet gelukt. Probeer het opnieuw." };
  await audit(db, "Bedrijfsgegevens");
  revalidatePath(PAGE);
  return { message: "Bedrijfsgegevens opgeslagen. Nieuwe facturen gebruiken deze gegevens." };
}

export async function saveInvoicing(_prev: SettingsFormState, form: FormData): Promise<SettingsFormState> {
  const { db } = await authorise();
  const parsed = invoicingSchema.safeParse({
    vat_mode: form.get("vat_mode"),
    rates: { NL: String(form.get("rate_NL") ?? "").replace(",", "."), BE: String(form.get("rate_BE") ?? "").replace(",", "."), DE: String(form.get("rate_DE") ?? "").replace(",", ".") },
    reverse_charge_eu_business: form.get("reverse_charge_eu_business") === "on",
    footer: String(form.get("footer") ?? ""),
  });
  if (!parsed.success) return { error: "Controleer de gemarkeerde velden.", fields: firstErrors(parsed.error.issues) };
  if (!(await save(db, "invoicing", parsed.data as unknown as Json))) return { error: "Opslaan is niet gelukt. Probeer het opnieuw." };
  await audit(db, "Btw en facturen");
  revalidatePath(PAGE);
  return { message: "Btw-instellingen opgeslagen. Ze gelden voor nieuwe facturen; bestaande facturen veranderen niet." };
}
