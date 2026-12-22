import NextLink from "next/link";
import { can, requireAdmin } from "@/lib/admin/auth";
import { BeheerNav, type NavItem } from "@/components/beheer/nav";
import { SignOutButton } from "@/components/beheer/sign-out-buttons";

/** Frame for every page behind the login. Each page checks access again. */
export default async function ProtectedLayout({ children }: LayoutProps<"/beheer">) {
  const { admin } = await requireAdmin();
  const items: NavItem[] = [
    { href: "/beheer", label: "Overzicht" },
    ...(can(admin, "orders.read") ? [{ href: "/beheer/bestellingen", label: "Bestellingen" }] : []),
    ...(can(admin, "customers.read") ? [{ href: "/beheer/klanten", label: "Klanten" }] : []),
    ...(can(admin, "discounts.manage") ? [{ href: "/beheer/kortingscodes", label: "Kortingscodes" }] : []),
    ...(can(admin, "products.manage") ? [{ href: "/beheer/prijzen", label: "Prijzen" }] : []),
    ...(can(admin, "products.manage") ? [{ href: "/beheer/kleuren", label: "Kleuren" }] : []),
    ...(can(admin, "content.edit") ? [{ href: "/beheer/teksten", label: "Teksten" }] : []),
    ...(can(admin, "content.edit") ? [{ href: "/beheer/foto-en-film", label: "Foto's en film" }] : []),
    ...(can(admin, "orders.read") || can(admin, "customers.export") ? [{ href: "/beheer/export", label: "Export" }] : []),
    ...(can(admin, "users.manage") ? [{ href: "/beheer/beheerders", label: "Beheerders" }] : []),
    ...(can(admin, "audit.read") ? [{ href: "/beheer/logboek", label: "Logboek" }] : []),
    ...(can(admin, "notifications.read") ? [{ href: "/beheer/meldingen", label: "Meldingen" }] : []),
    ...(can(admin, "settings.read") ? [{ href: "/beheer/instellingen", label: "Instellingen" }] : []),
    { href: "/beheer/account", label: "Mijn account" },
  ];
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-espresso text-cream">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <NextLink href="/beheer" prefetch={false} className="flex items-baseline gap-2">
            <span className="font-wide text-[15px] tracking-[0.2em]">THE WATCH CASES</span>
            <span className="text-xs font-semibold tracking-[0.2em] text-cream-faint uppercase">Beheer</span>
          </NextLink>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-cream-muted sm:inline">
              {admin.name} · {admin.roleName}
            </span>
            <SignOutButton className="cursor-pointer font-semibold text-cream underline-offset-4 hover:underline" />
          </div>
        </div>
      </header>
      <BeheerNav items={items} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}
