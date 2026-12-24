"use client";

import { useActionState, useId, type ReactNode } from "react";
import {
  changeAdminRole,
  inviteAdmin,
  resendInvite,
  resetAdminMfa,
  setAdminActive,
  withdrawInvite,
  type AdminFormState,
} from "@/app/beheer/actions/admins";
import type { AdminRow, RoleOption } from "@/lib/admin/admins";
import { cn } from "@/lib/utils";
import { Field, FormAlert, SubmitButton } from "./form";

type Action = (prev: AdminFormState, form: FormData) => Promise<AdminFormState>;

function RoleSelect({ roles, name, defaultValue, label }: { roles: RoleOption[]; name: string; defaultValue?: string; label: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue ?? roles.find((r) => r.id === "cofounder")?.id}
        className="min-h-12 rounded-card border border-line-strong bg-paper px-3 text-base"
      >
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function InviteAdminForm({ roles }: { roles: RoleOption[] }) {
  const [state, action] = useActionState<AdminFormState, FormData>(inviteAdmin, {});
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-[1fr_1fr_200px] sm:items-end">
      <div className="sm:col-span-3">
        <FormAlert error={state.error} message={state.message} />
      </div>
      <Field label="Naam" name="name" autoComplete="off" required maxLength={120} />
      <Field label="E-mailadres" name="email" type="email" autoComplete="off" required />
      <RoleSelect roles={roles} name="role" label="Rol" />
      <div className="sm:col-span-3 sm:max-w-xs">
        <SubmitButton pendingText="Versturen…">Uitnodiging versturen</SubmitButton>
      </div>
    </form>
  );
}

/** A one-button form with an optional confirmation question. */
function ActionButton({
  action,
  id,
  extra,
  confirm,
  children,
  tone = "normal",
}: {
  action: Action;
  id: string;
  extra?: Record<string, string>;
  confirm?: string;
  children: ReactNode;
  tone?: "normal" | "danger";
}) {
  const [state, run, pending] = useActionState<AdminFormState, FormData>(action, {});
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="flex flex-col gap-1"
    >
      <input type="hidden" name="id" value={id} />
      {Object.entries(extra ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button
        type="submit"
        disabled={pending}
        className={cn(
          "inline-flex min-h-9 cursor-pointer items-center rounded-pill border px-4 text-sm font-semibold disabled:opacity-50",
          tone === "danger" ? "border-accent/40 text-accent-strong hover:border-accent" : "border-line-strong hover:border-ink",
        )}
      >
        {pending ? "Bezig…" : children}
      </button>
      {(state.error || state.message) && (
        <span role={state.error ? "alert" : "status"} className={cn("max-w-56 text-xs", state.error ? "text-accent-strong" : "text-muted")}>
          {state.error ?? state.message}
        </span>
      )}
    </form>
  );
}

function RoleForm({ admin, roles }: { admin: AdminRow; roles: RoleOption[] }) {
  const [state, run, pending] = useActionState<AdminFormState, FormData>(changeAdminRole, {});
  return (
    <form action={run} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={admin.id} />
      <RoleSelect roles={roles} name="role" defaultValue={admin.roleId} label={`Rol van ${admin.name}`} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-12 cursor-pointer items-center rounded-pill border border-line-strong px-4 text-sm font-semibold hover:border-ink disabled:opacity-50"
      >
        {pending ? "Bezig…" : "Opslaan"}
      </button>
      {(state.error || state.message) && (
        <span role={state.error ? "alert" : "status"} className={cn("w-full text-xs", state.error ? "text-accent-strong" : "text-muted")}>
          {state.error ?? state.message}
        </span>
      )}
    </form>
  );
}

/** Everything an owner can do with one administrator (not with themselves). */
export function AdminActions({ admin, roles }: { admin: AdminRow; roles: RoleOption[] }) {
  return (
    <div className="flex flex-col gap-4">
      {admin.status !== "deactivated" && <RoleForm admin={admin} roles={roles} />}
      <div className="flex flex-wrap gap-2">
        {(admin.status === "invited" || admin.status === "unfinished") && (
          <>
            <ActionButton action={resendInvite} id={admin.id}>
              {admin.status === "invited" ? "Uitnodiging opnieuw sturen" : "Nieuwe link sturen"}
            </ActionButton>
            {!admin.lastLoginAt && (
              <ActionButton
                action={withdrawInvite}
                id={admin.id}
                tone="danger"
                confirm={`Account van ${admin.email} helemaal verwijderen? Daarna kunt u dit adres opnieuw uitnodigen.`}
              >
                {admin.status === "invited" ? "Uitnodiging intrekken" : "Account verwijderen"}
              </ActionButton>
            )}
          </>
        )}
        {admin.status === "unfinished" && admin.lastLoginAt && (
          <ActionButton
            action={setAdminActive}
            id={admin.id}
            extra={{ active: "false" }}
            tone="danger"
            confirm={`Toegang van ${admin.name} intrekken? ${admin.name} kan dan direct niet meer inloggen.`}
          >
            Toegang intrekken
          </ActionButton>
        )}
        {admin.status === "active" && admin.hasMfa && (
          <ActionButton
            action={resetAdminMfa}
            id={admin.id}
            confirm={`Tweestapsverificatie van ${admin.name} resetten? Doe dit alleen als u zeker weet dat het verzoek van ${admin.name} zelf komt (bijvoorbeeld telefonisch bevestigd).`}
          >
            Tweestaps resetten
          </ActionButton>
        )}
        {admin.status === "active" && (
          <ActionButton
            action={setAdminActive}
            id={admin.id}
            extra={{ active: "false" }}
            tone="danger"
            confirm={`Toegang van ${admin.name} intrekken? ${admin.name} kan dan direct niet meer inloggen.`}
          >
            Toegang intrekken
          </ActionButton>
        )}
        {admin.status === "deactivated" && (
          <ActionButton action={setAdminActive} id={admin.id} extra={{ active: "true" }} confirm={`Toegang van ${admin.name} herstellen?`}>
            Toegang herstellen
          </ActionButton>
        )}
      </div>
    </div>
  );
}
