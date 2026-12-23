"use client";

import type { CSSProperties } from "react";
import { SectionCard } from "@/components/panel/section-card";
import { ProviderIcon } from "@/components/supplies/provider-icon";
import { Badge } from "@/components/ui/badge";
import { keysForKind, useSupplies } from "@/lib/supplies";
import { findSupplyKind, type SupplyProvider } from "@/lib/supply-kinds";
import { cn } from "@/lib/utils";

function ProviderName({ provider }: { provider: SupplyProvider }) {
  return (
    <span className="flex items-center gap-3">
      <ProviderIcon provider={provider} />
      <span className="min-w-0">
        <span className="block font-semibold">{provider.name}</span>
        <span className="block text-xs font-normal text-muted-foreground">{provider.subtitle}</span>
      </span>
    </span>
  );
}

const valueStyle = (value: string | null) => cn("whitespace-nowrap tabular-nums", value === null ? "text-muted-foreground" : "font-semibold");

/** Tabela quando cabe; em espaço estreito, um bloco por provedor, sem rolagem lateral. */
export function SupplyProviders({ slug }: { slug: string }) {
  const kind = findSupplyKind(slug);
  const { keys } = useSupplies();
  if (!kind) return null;
  const own = keysForKind(keys, kind.slug);
  const columns = [...kind.columns, "Seus"];
  const rows = kind.providers.map((provider) => {
    const count = own.filter((key) => key.provider === provider.id).length;
    return { provider, values: [...provider.stats, count > 0 ? String(count) : null] };
  });

  return (
    <SectionCard
      title="Provedores"
      description="Números ilustrativos, não são medições reais. Só a coluna Seus é sua."
      action={<Badge variant="outline">Dados de exemplo</Badge>}
    >
      <div className="@container">
        <table className="hidden w-full text-sm @2xl:table">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="pb-3 text-left font-medium">Provedor</th>
              {columns.map((label) => (
                <th key={label} scope="col" className="pb-3 pl-4 text-right font-medium whitespace-nowrap">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ provider, values }, index) => (
              <tr key={provider.id} className="stagger-in border-t border-border" style={{ "--i": index } as CSSProperties}>
                <th scope="row" className="py-3 text-left"><ProviderName provider={provider} /></th>
                {values.map((value, column) => (
                  <td key={columns[column]} className={cn("py-3 pl-4 text-right", valueStyle(value))}>{value ?? "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <ul className="flex flex-col gap-2 @2xl:hidden">
          {rows.map(({ provider, values }, index) => (
            <li key={provider.id} className="stagger-in rounded-lg bg-muted p-3" style={{ "--i": index } as CSSProperties}>
              <ProviderName provider={provider} />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border pt-3 @md:grid-cols-3">
                {values.map((value, column) => columns[column] === "Seus" && value === null ? null : (
                  <div key={columns[column]}>
                    <dt className="text-xs text-muted-foreground">{columns[column]}</dt>
                    <dd className={cn("text-sm", valueStyle(value))}>{value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  );
}
