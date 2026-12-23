"use client";

import Link from "next/link";
import { EmptyCard } from "@/components/panel/empty-card";
import { SectionCard } from "@/components/panel/section-card";
import { ToolItem } from "@/components/tools/tool-item";
import { buttonVariants } from "@/components/ui/button";
import { useToolUsage } from "@/lib/tool-usage";
import { readyTools } from "@/lib/tools";

/** As últimas ferramentas abertas, no dashboard. */
export function RecentTools({ className }: { className?: string }) {
  const usage = useToolUsage();
  const recent = readyTools
    .filter(({ slug }) => usage[slug])
    .toSorted((a, b) => (usage[b.slug]?.last ?? 0) - (usage[a.slug]?.last ?? 0))
    .slice(0, 4);
  const action = (
    <Link href="/painel/ferramentas" className={buttonVariants({ variant: "secondary", size: "sm" })}>
      Ver todas
    </Link>
  );
  if (recent.length === 0) {
    return (
      <EmptyCard
        className={className}
        title="Suas ferramentas"
        action={action}
        emptyTitle="Nenhuma ferramenta usada ainda"
        emptyText="As ferramentas que você usar vão aparecer aqui."
      />
    );
  }
  return (
    <SectionCard className={className} title="Suas ferramentas" action={action}>
      <ul className="grid gap-2 lg:grid-cols-2">
        {recent.map((tool) => (
          <li key={tool.slug}>
            <ToolItem tool={tool} usage={usage[tool.slug]} />
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
