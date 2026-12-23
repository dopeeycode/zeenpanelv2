"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { countKeys, keysForKind, useSupplyKeys } from "@/lib/supplies";
import { supplyKinds } from "@/lib/supply-kinds";
import { cn } from "@/lib/utils";

export function SupplyTabs() {
  const pathname = usePathname();
  const { keys } = useSupplyKeys();
  return (
    <nav aria-label="Tipos de consumível" className="rounded-xl bg-card p-1.5">
      <ul className="grid grid-cols-2 gap-1 sm:grid-cols-4">
        {supplyKinds.map(({ slug, name, icon: Icon, statLabel }) => {
          const href = `/painel/consumiveis/${slug}`;
          const current = pathname === href;
          const own = keysForKind(keys, slug);
          const { usable } = countKeys(own);
          return (
            <li key={slug}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "t-press flex items-center gap-3 rounded-lg p-2.5 focus-visible:outline-3 focus-visible:outline-ring sm:p-3",
                  current ? "bg-secondary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg bg-muted max-sm:hidden", current && "bg-background text-primary")}>
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {own.length} · {usable} {statLabel ?? "utilizáveis"}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
