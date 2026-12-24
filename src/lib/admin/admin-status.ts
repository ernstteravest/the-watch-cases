/**
 * Where an administrator's account stands. Everyone needs a password and
 * two-step verification to work in /beheer, so an account only counts as
 * active once the authenticator app is set up. Clicking an invitation link
 * alone (which confirms the e-mail address) is not enough.
 */
export type AdminStatus = "active" | "unfinished" | "invited" | "deactivated";

export function adminStatus(a: { active: boolean; confirmed: boolean; hasMfa: boolean }): AdminStatus {
  if (!a.active) return "deactivated";
  if (a.hasMfa) return "active";
  return a.confirmed ? "unfinished" : "invited";
}

type AuthUser = {
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
  factors?: { factor_type: string; status: string }[] | null;
};

export const hasVerifiedMfa = (user: AuthUser | null | undefined) =>
  (user?.factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");

export const isConfirmed = (user: AuthUser | null | undefined) => Boolean(user?.last_sign_in_at || user?.email_confirmed_at);
