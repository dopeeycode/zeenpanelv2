"use client";

import type { CSSProperties } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { SectionCard } from "@/components/panel/section-card";
import { findSupplyKind } from "@/lib/supply-kinds";

export function SupplyProviders({ slug }: { slug: string }) {
  const kind = findSupplyKind(slug);
  if (!kind) return null;
  return (
    <SectionCard
      title="Provedores"
      description="Desempenho medido em toda a plataforma, atualizado ao vivo."
      action={<span className="text-sm text-muted-foreground">{kind.providers.length} provedores</span>}
    >
      <div className="-mx-3 overflow-x-auto">
        <table className="w-full min-w-[600px] text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-3 pb-3 font-medium">Provedor</th>
              {kind.columns.map((col) => (
                <th key={col.key} className="px-3 pb-3 text-right font-medium">{col.label}</th>
              ))}
              <th className="w-10 px-3 pb-3"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {kind.providers.map((provider, index) => {
              const stats = kind.stats[provider.id] ?? {};
              return (
                <tr key={provider.id} className="stagger-in border-t border-border" style={{ "--i": index } as CSSProperties}>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3">
                      <span className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${provider.color}`}>
                        {provider.letter}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{provider.name}</span>
                        <span className="block text-xs text-muted-foreground">{provider.subtitle}</span>
                      </span>
                    </div>
                  </td>
                  {kind.columns.map((col) => (
                    <td key={col.key} className="px-3 py-3 text-right tabular-nums">
                      {stats[col.key] != null ? (
                        <span className={typeof stats[col.key] === "string" && String(stats[col.key]).includes("%") ? "text-green-400" : ""}>
                          {stats[col.key]}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  ))}
                  <td className="px-3 py-3 text-right">
                    <span className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label={`Abrir ${provider.name}`}>
                      <ExternalLinkIcon aria-hidden="true" className="size-4" />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-center text-xs text-muted-foreground">Dados de exemplo — plataforma real terá números ao vivo</p>
    </SectionCard>
  );
}
