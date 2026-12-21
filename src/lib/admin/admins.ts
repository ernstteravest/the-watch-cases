import "server-only";
import { createAdminClient } from "@/lib/supabase/server";

export type AdminStatus = "active" | "invited" | "deactivated";

export type AdminRow = {
  id: string;
  email: string;
  name: string;
  roleId: string;
  status: AdminStatus;
  hasMfa: boolean;
  lastLoginAt: string | null;
  invitedAt: string | null;
  createdAt: string;
};

export type RoleOption = { id: string; name: string; description: string | null };

/** Roles in display order (from the database, so new roles appear automatically). */
export async function listRoles(): Promise<RoleOption[]> {
  const db = createAdminClient();
  if (!db) return [];
  const { data } = await db.from("roles").select("id, name_nl, description, sort_order").order("sort_order");
  return (data ?? []).map((r) => ({ id: r.id, name: r.name_nl, description: r.description }));
}

/**
 * All administrators with their sign-in status. Combines profiles with the
 * Supabase Auth accounts (two-step setup, invitation accepted or not).
 * Server only; the caller must have checked users.manage.
 */
export async function listAdministrators(): Promise<AdminRow[]> {
  const db = createAdminClient();
  if (!db) return [];
  const { data: profiles } = await db
    .from("profiles")
    .select("id, email, full_name, role_id, active, last_login_at, created_at")
    .order("created_at");
  if (!profiles) return [];

  return Promise.all(
    profiles.map(async (p) => {
      const { data } = await db.auth.admin.getUserById(p.id);
      const user = data.user;
      const accepted = Boolean(user?.last_sign_in_at || user?.email_confirmed_at);
      const hasMfa = (user?.factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");
      const status: AdminStatus = !p.active ? "deactivated" : accepted ? "active" : "invited";
      return {
        id: p.id,
        email: p.email,
        name: p.full_name,
        roleId: p.role_id,
        status,
        hasMfa,
        lastLoginAt: p.last_login_at,
        invitedAt: user?.invited_at ?? null,
        createdAt: p.created_at,
      };
    }),
  );
}
