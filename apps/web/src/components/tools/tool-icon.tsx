import type { Tool } from "@/lib/tools";
import { cn } from "@/lib/utils";

export function ToolIcon({ tool, className }: { tool: Tool; className?: string }) {
  return (
    <span data-tone={tool.tone} className={cn("tone-solid grid size-12 shrink-0 place-items-center rounded-xl", className)}>
      {tool.wordmark ? (
        <span aria-hidden="true" className="text-sm font-medium">
          {tool.wordmark}
        </span>
      ) : (
        <tool.icon aria-hidden="true" className="size-6" />
      )}
    </span>
  );
}
