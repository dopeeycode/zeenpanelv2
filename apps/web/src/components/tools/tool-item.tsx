"use client";

import Link from "next/link";
import { LockIcon } from "lucide-react";
import { ToolIcon } from "@/components/tools/tool-icon";
import { Badge } from "@/components/ui/badge";
import { formatNumber, formatSince } from "@/lib/format";
import { recordToolUse, type ToolUsage } from "@/lib/tool-usage";
import { toolPath, type Tool } from "@/lib/tools";
import { cn } from "@/lib/utils";

/** Linha do catálogo. As que ainda não existem aparecem apagadas e não são links. */
export function ToolItem({ tool, usage, featured }: { tool: Tool; usage?: ToolUsage[string]; featured?: boolean }) {
  const content = (
    <>
      <ToolIcon tool={tool} className={tool.ready || tool.wordmark ? undefined : "opacity-50"} />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{tool.name}</span>
          {featured && !tool.ready ? <Badge>Em breve</Badge> : null}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{tool.description}</span>
        <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          {tool.ready ? (
            <>
              <span>{usage ? `${formatNumber(usage.count)} ${usage.count === 1 ? "uso" : "usos"}` : "Nunca usada"}</span>
              {usage ? <span>{formatSince(usage.last)}</span> : null}
            </>
          ) : (
            <>
              <LockIcon aria-hidden="true" className="size-3" />
              {featured ? "Ainda não disponível" : "Em breve"}
            </>
          )}
        </span>
      </span>
    </>
  );
  const layout = "flex items-center gap-4 rounded-xl p-3";
  if (!tool.ready) return <div className={layout}>{content}</div>;
  return (
    <Link
      href={toolPath(tool.slug)}
      onClick={() => recordToolUse(tool.slug)}
      className={cn(layout, "outline-ring transition-colors hover:bg-card focus-visible:outline-3")}
    >
      {content}
    </Link>
  );
}
