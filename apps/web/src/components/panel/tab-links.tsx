"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Abas que são páginas: cada uma tem endereço próprio. */
export function TabLinks({ label, tabs }: { label: string; tabs: { href: string; label: string; icon?: ReactNode }[] }) {
  const pathname = usePathname();
  const activeRef = useRef<HTMLAnchorElement>(null);
  // No celular as abas rolam: a atual precisa estar à vista.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);

  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto [scrollbar-width:none] px-4 py-1 sm:mx-0 sm:px-1">
      <ul className="flex w-max gap-1">
        {tabs.map((tab) => {
          const active = pathname === tab.href;
          return (
            <li key={tab.href}>
              <Link
                ref={active ? activeRef : undefined}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "t-press flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium focus-visible:outline-3 focus-visible:outline-ring [&_svg]:size-4",
                  active ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.icon}
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
