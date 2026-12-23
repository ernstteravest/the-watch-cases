"use client";

import NextLink, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type NavItem = { href: string; label: string };

/** A small spinner on the menu item that was clicked, until its page is shown. */
function Pending() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "ml-2 size-3.5 flex-none rounded-full border-2 border-accent border-t-transparent motion-safe:animate-spin",
        pending ? "inline-block" : "hidden",
      )}
    />
  );
}

/** Section menu; shows only the sections the administrator may open. */
export function BeheerNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Beheer" className="border-b border-line bg-paper">
      <ul className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6">
        {items.map((item) => {
          const active = item.href === "/beheer" ? pathname === item.href : pathname.startsWith(item.href);
          return (
            <li key={item.href} className="flex-none">
              <NextLink
                href={item.href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-12 items-center border-b-2 px-3 text-[15px] font-semibold whitespace-nowrap transition-colors",
                  active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink",
                )}
              >
                {item.label}
                <Pending />
              </NextLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
