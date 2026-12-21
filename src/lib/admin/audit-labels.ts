/** Dutch descriptions for audit log actions; unknown actions show their code. */
export const auditLabels: Record<string, string> = {
  "auth.password_ok": "Wachtwoord juist (wacht op code)",
  "auth.login_succeeded": "Ingelogd",
  "auth.login_failed": "Mislukte inlogpoging",
  "auth.login_denied": "Inloggen geweigerd (geen beheerder)",
  "auth.login_rate_limited": "Te veel inlogpogingen",
  "auth.mfa_failed": "Onjuiste code (tweestaps)",
  "auth.mfa_rate_limited": "Te veel codepogingen",
  "auth.mfa_enrolled": "Authenticator-app ingesteld",
  "auth.logout": "Uitgelogd",
  "auth.logout_everywhere": "Op alle apparaten uitgelogd",
  "auth.password_reset_requested": "Nieuw wachtwoord aangevraagd",
  "auth.password_changed": "Wachtwoord gewijzigd",
  "admin.invited": "Beheerder uitgenodigd",
  "admin.role_changed": "Rol gewijzigd",
  "admin.deactivated": "Toegang ingetrokken",
  "admin.reactivated": "Toegang hersteld",
  "admin.mfa_reset": "Tweestapsverificatie gereset",
  "admin.invite_resent": "Uitnodiging opnieuw verstuurd",
  "admin.invite_withdrawn": "Uitnodiging ingetrokken",
};

/** Security events that deserve attention in the log. */
export const warningActions = new Set([
  "auth.login_failed",
  "auth.login_denied",
  "auth.login_rate_limited",
  "auth.mfa_failed",
  "auth.mfa_rate_limited",
  "admin.mfa_reset",
  "admin.deactivated",
]);

export function auditLabel(action: string): string {
  return auditLabels[action] ?? action;
}

const dateTime = new Intl.DateTimeFormat("nl-NL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Amsterdam",
});

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : "—";
}

/** Short, readable summary of an entry's details (no raw JSON for people). */
export function describeDetails(details: unknown, roleNames: Record<string, string>): string {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  const d = details as Record<string, unknown>;
  const role = (v: unknown) => (typeof v === "string" ? (roleNames[v] ?? v) : "");
  const parts: string[] = [];
  if (typeof d.email === "string") parts.push(d.email);
  if (d.from !== undefined && d.to !== undefined) parts.push(`${role(d.from)} → ${role(d.to)}`);
  else if (typeof d.role === "string") parts.push(role(d.role));
  if (d.reason === "inactive") parts.push("account geblokkeerd");
  if (d.reason === "not_admin") parts.push("geen beheerder");
  return parts.join(" · ");
}
