import { GlobeIcon } from "lucide-react";
import type { SupplyProvider } from "@/lib/supply-kinds";
import { cn } from "@/lib/utils";

export function ProviderIcon({ provider }: { provider?: SupplyProvider }) {
  return (
    <span
      aria-hidden="true"
      data-tone={provider?.tone}
      className={cn("grid size-9 shrink-0 place-items-center rounded-lg text-sm font-bold", provider?.tone ? "tone-tile" : "bg-accent")}
    >
      {provider ? provider.letter : <GlobeIcon className="size-4 text-muted-foreground" />}
    </span>
  );
}
