"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/auth";
import { checkAttempt } from "@/lib/admin/rate-limit";
import { sameOrigin, siteOrigin } from "@/lib/admin/request-info";
import { beheerPaths } from "@/lib/admin/session-rules";
import { createAdminClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";
import type { SessionDb } from "@/lib/supabase/session";

export type AdminFormState = { error?: string; message?: string };

const PAGE = "/beheer/beheerders";
const BAN_FOREVER = "876000h"; // 100 years: Supabase's way to block an account

const idSchema = z.guid();
const roleSchema = z.string().regex(/^[a-z_]+$/).max(40);

/** Writes to the audit log as the signed-in administrator (the database fills in who). */
async function audit(db: SessionDb, action: string, entityId: string, details: Json = {}) {
  const { error } = await db.rpc("log_admin_action", {
    p_action: action,
    p_entity: "profile",
    p_entity_id: entityId,
    p_details: details,
  });
  if (error) console.error("audit log failed", action, error.code);
}

/** Every action here: same site, signed in with two-step login, users.manage. */
async function authorise() {
  if (!(await sameOrigin())) throw new Error("Ongeldige aanvraag.");
  const ctx = await requireAdmin("users.manage");
  const service = createAdminClient();
  if (!service) throw new Error("Beheer is nog niet gekoppeld aan de database.");
  return { ...ctx, service };
}

async function roleExists(service: NonNullable<ReturnType<typeof createAdminClient>>, roleId: string) {
  const { data } = await service.from("roles").select("id").eq("id", roleId).maybeSingle();
  return Boolean(data);
}

// ─────────────────────────── Invite ───────────────────────────
export async function inviteAdmin(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { admin, db, service } = await authorise();

  const parsed = z
    .object({
      email: z.string().trim().toLowerCase().email("Vul een geldig e-mailadres in.").max(254),
      name: z.string().trim().min(1, "Vul een naam in.").max(120),
      role: roleSchema,
    })
    .safeParse({ email: form.get("email"), name: form.get("name"), role: form.get("role") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Controleer de velden." };
  const { email, name, role } = parsed.data;
  if (!(await roleExists(service, role))) return { error: "Kies een rol." };

  if ((await checkAttempt(`invite:${admin.id}`, 20, 60 * 60)) !== "allowed") {
    return { error: "Te veel uitnodigingen in korte tijd. Probeer het over een uur opnieuw." };
  }

  const { data: existing } = await service.from("profiles").select("id").eq("email", email).maybeSingle();
  if (existing) return { error: "Er bestaat al een beheerder met dit e-mailadres." };

  const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${await siteOrigin()}${beheerPaths.confirm}`,
    data: { full_name: name },
  });
  if (error || !data.user) {
    const exists = error?.code === "email_exists" || error?.status === 422;
    return {
      error: exists
        ? "Dit e-mailadres heeft al een account bij Supabase. Neem contact op met de ontwikkelaar."
        : "De uitnodiging kon niet worden verstuurd. Probeer het later opnieuw.",
    };
  }

  const { error: profileError } = await service.from("profiles").insert({
    id: data.user.id,
    email,
    full_name: name,
    role_id: role,
    invited_by: admin.id,
  });
  if (profileError) {
    // Undo the half-made account, so the invitation can simply be tried again.
    await service.auth.admin.deleteUser(data.user.id);
    return { error: "De uitnodiging kon niet worden opgeslagen. Probeer het opnieuw." };
  }

  await audit(db, "admin.invited", data.user.id, { email, role });
  revalidatePath(PAGE);
  return { message: `Uitnodiging verstuurd naar ${email}.` };
}

// ─────────────────────────── Change role ──────────────────────
export async function changeAdminRole(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { admin, db, service } = await authorise();
  const id = idSchema.safeParse(form.get("id"));
  const role = roleSchema.safeParse(form.get("role"));
  if (!id.success || !role.success) return { error: "Ongeldige aanvraag." };
  if (id.data === admin.id) return { error: "U kunt uw eigen rol niet wijzigen. Vraag een andere eigenaar." };
  if (!(await roleExists(service, role.data))) return { error: "Kies een rol." };

  const { data: before } = await service.from("profiles").select("role_id").eq("id", id.data).maybeSingle();
  if (!before) return { error: "Deze beheerder bestaat niet (meer)." };
  if (before.role_id === role.data) return {};

  // With the administrator's own rights: the database checks users.manage too.
  const { error } = await db.from("profiles").update({ role_id: role.data }).eq("id", id.data);
  if (error) {
    return {
      error: error.code === "23514" ? "Er moet altijd minstens één actieve eigenaar zijn." : "De rol kon niet worden gewijzigd.",
    };
  }
  await audit(db, "admin.role_changed", id.data, { from: before.role_id, to: role.data });
  revalidatePath(PAGE);
  return { message: "Rol gewijzigd." };
}

// ─────────────────── Deactivate / reactivate ──────────────────
export async function setAdminActive(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { admin, db, service } = await authorise();
  const id = idSchema.safeParse(form.get("id"));
  const active = form.get("active") === "true";
  if (!id.success) return { error: "Ongeldige aanvraag." };
  if (id.data === admin.id) return { error: "U kunt uw eigen account niet blokkeren." };

  const { error } = await db.from("profiles").update({ active }).eq("id", id.data);
  if (error) {
    return {
      error: error.code === "23514" ? "Er moet altijd minstens één actieve eigenaar zijn." : "Wijzigen is niet gelukt.",
    };
  }
  // Also block or unblock the sign-in account itself, so a blocked person
  // cannot even get a new session. Access already stops at once: every page
  // and the database check the profile on each request.
  await service.auth.admin.updateUserById(id.data, { ban_duration: active ? "none" : BAN_FOREVER });

  await audit(db, active ? "admin.reactivated" : "admin.deactivated", id.data);
  revalidatePath(PAGE);
  return { message: active ? "Toegang hersteld." : "Toegang ingetrokken." };
}

// ─────────────────── Reset two-step login ─────────────────────
export async function resetAdminMfa(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { admin, db, service } = await authorise();
  const id = idSchema.safeParse(form.get("id"));
  if (!id.success) return { error: "Ongeldige aanvraag." };
  if (id.data === admin.id) {
    return { error: "Uw eigen tweestapsverificatie kan alleen een andere eigenaar (of via Supabase) resetten." };
  }

  const { data: factors, error } = await service.auth.admin.mfa.listFactors({ userId: id.data });
  if (error) return { error: "Resetten is niet gelukt." };
  for (const f of factors?.factors ?? []) {
    await service.auth.admin.mfa.deleteFactor({ id: f.id, userId: id.data });
  }
  await audit(db, "admin.mfa_reset", id.data);
  revalidatePath(PAGE);
  return {
    message: "Tweestapsverificatie gereset. Bij de volgende keer inloggen stelt deze beheerder de app opnieuw in.",
  };
}

// ─────────────────── Pending invitations ──────────────────────
async function pendingInvite(service: NonNullable<ReturnType<typeof createAdminClient>>, id: string) {
  const { data } = await service.auth.admin.getUserById(id);
  const user = data.user;
  if (!user || user.last_sign_in_at || user.email_confirmed_at) return null;
  return user;
}

export async function resendInvite(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { admin, db, service } = await authorise();
  const id = idSchema.safeParse(form.get("id"));
  if (!id.success) return { error: "Ongeldige aanvraag." };
  const user = await pendingInvite(service, id.data);
  if (!user?.email) return { error: "Deze uitnodiging is al geaccepteerd." };
  if ((await checkAttempt(`invite:${admin.id}`, 20, 60 * 60)) !== "allowed") {
    return { error: "Te veel uitnodigingen in korte tijd. Probeer het over een uur opnieuw." };
  }
  const { error } = await service.auth.admin.inviteUserByEmail(user.email, {
    redirectTo: `${await siteOrigin()}${beheerPaths.confirm}`,
  });
  if (error) return { error: "Opnieuw versturen is niet gelukt. Probeer het later nog eens." };
  await audit(db, "admin.invite_resent", id.data);
  return { message: `Uitnodiging opnieuw verstuurd naar ${user.email}.` };
}

export async function withdrawInvite(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const { db, service } = await authorise();
  const id = idSchema.safeParse(form.get("id"));
  if (!id.success) return { error: "Ongeldige aanvraag." };
  const user = await pendingInvite(service, id.data);
  if (!user) return { error: "Deze uitnodiging is al geaccepteerd; blokkeer het account in plaats daarvan." };

  // Log first: once the account is gone the profile reference is cleared.
  await audit(db, "admin.invite_withdrawn", id.data, { email: user.email ?? null });
  const { error } = await service.auth.admin.deleteUser(id.data);
  if (error) return { error: "Intrekken is niet gelukt." };
  revalidatePath(PAGE);
  return { message: "Uitnodiging ingetrokken." };
}
