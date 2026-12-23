"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Telas de trabalho, com várias colunas, ocupam toda a largura. As outras têm largura de leitura. */
const wide = ["/painel/ferramentas/uber"];

export function PanelContent({ children }: { children: ReactNode }) {
  const isWide = wide.includes(usePathname());
  return (
    <div className={cn("mx-auto flex w-full flex-1 flex-col", isWide ? "px-3 pt-2 pb-3" : "max-w-6xl px-4 pt-6 pb-12 sm:px-8")}>
      {children}
    </div>
  );
}
