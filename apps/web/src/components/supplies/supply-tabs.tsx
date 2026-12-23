"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { countKeys, keysForKind, useSupplies } from "@/lib/supplies";
import { supplyKinds } from "@/lib/supply-kinds";
import { cn } from "@/lib/utils";

export function SupplyTabs() {
  const pathname = usePathname();
  const { keys } = useSupplies();
  return (
    <nav aria-label="Tipos de consumível" className="@container rounded-xl bg-card p-1.5">
      <ul className="grid grid-cols-2 gap-1 @3xl:grid-cols-4">
        {supplyKinds.map(({ slug, name, icon: Icon, statLabel }) => {
          const href = `/painel/consumiveis/${slug}`;
          const current = pathname === href;
          const { registered, usable } = countKeys(keysForKind(keys, slug));
          return (
            <li key={slug}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "t-press flex items-center gap-3 rounded-lg p-2.5 focus-visible:outline-3 focus-visible:outline-ring @sm:p-3",
                  current ? "bg-secondary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("hidden size-9 shrink-0 place-items-center rounded-lg bg-muted @sm:grid", current && "bg-background text-primary")}>
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {usable} de {registered} {statLabel}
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
