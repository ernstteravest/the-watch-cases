"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { colorErrorMessage, colorId, parseColor } from "@/lib/admin/color-form";
import { sameOrigin } from "@/lib/admin/request-info";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type ColorFormState = { error?: string; message?: string; fields?: Record<string, string> };

const PAGE = "/beheer/kleuren";
const idSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);

async function authorise() {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  return requireAdmin("products.manage");
}

async function audit(db: SessionDb, action: string, id: string, details: Json) {
  const { error } = await db.rpc("log_admin_action", { p_action: action, p_entity: "color", p_entity_id: id, p_details: details });
  if (error) console.error("audit log failed", action, error.code);
}

/** The configurator, cart and checkout show the change straight away. */
function refresh() {
  updateTag("colors");
  revalidatePath(PAGE);
}

const reader = (form: FormData) => [(n: string) => String(form.get(n) ?? ""), (n: string) => form.has(n)] as const;

export async function createColor(_prev: ColorFormState, form: FormData): Promise<ColorFormState> {
  const { db } = await authorise();
  const parsed = parseColor(...reader(form));
  if (!parsed.ok) return { error: "Controleer de gemarkeerde velden.", fields: parsed.fields };
  const { data: existing } = await db.from("configurator_colors").select("id");
  const id = colorId(parsed.value.name_en, (existing ?? []).map((r) => r.id));
  const { error } = await db.from("configurator_colors").insert({ id, ...parsed.value });
  if (error) {
    console.error("colour create failed", error.code);
    return { error: colorErrorMessage(error.message) };
  }
  await audit(db, "color.created", id, { color: parsed.value.name_nl });
  refresh();
  return { message: `${parsed.value.name_nl} toegevoegd.` };
}

export async function updateColor(_prev: ColorFormState, form: FormData): Promise<ColorFormState> {
  const { db } = await authorise();
  const id = idSchema.safeParse(form.get("id"));
  if (!id.success) return { error: "Ongeldige aanvraag." };
  const parsed = parseColor(...reader(form));
  if (!parsed.ok) return { error: "Controleer de gemarkeerde velden.", fields: parsed.fields };
  const { data, error } = await db.from("configurator_colors").update(parsed.value).eq("id", id.data).select("id");
  if (error || !data?.length) {
    if (error) console.error("colour update failed", error.code);
    return { error: colorErrorMessage(error?.message ?? "") };
  }
  await audit(db, "color.updated", id.data, { color: parsed.value.name_nl, active: parsed.value.active });
  refresh();
  return { message: "Opgeslagen. De configurator toont de wijziging direct." };
}

export async function setDefaultColor(_prev: ColorFormState, form: FormData): Promise<ColorFormState> {
  const { db } = await authorise();
  const id = idSchema.safeParse(form.get("id"));
  const side = z.enum(["exterior", "interior"]).safeParse(form.get("side"));
  if (!id.success || !side.success) return { error: "Ongeldige aanvraag." };
  const { error } = await db.rpc("set_default_color", { p_color: id.data, p_side: side.data });
  if (error) return { error: colorErrorMessage(error.message) };
  await audit(db, "color.default", id.data, { side: side.data === "exterior" ? "buitenkant" : "binnenkant" });
  refresh();
  return { message: `Standaardkleur voor de ${side.data === "exterior" ? "buitenkant" : "binnenkant"} gewijzigd.` };
}
