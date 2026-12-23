"use client";

import type { CSSProperties } from "react";
import { CountUp } from "@/components/count-up";
import { Progress } from "@/components/ui/progress";
import { countKeys, keysForKind, setIpQuality, useSupplies, type IpQuality } from "@/lib/supplies";
import { findSupplyKind } from "@/lib/supply-kinds";

const qualities: { id: IpQuality; name: string; rule: string }[] = [
  { id: "movel", name: "Somente móvel", rule: "Risco até 20, só operadora" },
  { id: "normal", name: "Normal", rule: "Risco até 30" },
  { id: "datacenter", name: "Datacenter", rule: "Risco até 50, aceita datacenter" },
  { id: "desligado", name: "Desligado", rule: "Sem verificação" },
];

export function SupplySummary({ slug }: { slug: string }) {
  const kind = findSupplyKind(slug);
  const { keys, ipQuality } = useSupplies();
  if (!kind) return null;
  const { registered, usable } = countKeys(keysForKind(keys, kind.slug));

  return (
    <aside aria-label="Resumo" className="flex flex-col gap-5 @2xl:flex-row @2xl:items-start @2xl:*:flex-1 @4xl:flex-col @4xl:items-stretch @4xl:*:flex-none">
      <section className="stagger-in rounded-xl bg-card p-5" style={{ "--i": 1 } as CSSProperties}>
        <h2 className="text-sm text-muted-foreground">{kind.statTitle}</h2>
        <p className="mt-1 text-muted-foreground tabular-nums">
          <strong className="text-3xl font-bold text-foreground"><CountUp value={usable} /></strong> de {registered}
        </p>
        <Progress aria-label={kind.statTitle} className="mt-3" value={registered ? (usable / registered) * 100 : 0} />
        <p className="mt-4 text-xs/relaxed text-muted-foreground">{kind.statHint}</p>
      </section>

      {kind.slug === "proxies" ? (
        <section aria-labelledby="qualidade-ip" className="stagger-in rounded-xl bg-card p-5" style={{ "--i": 2 } as CSSProperties}>
          <h2 id="qualidade-ip" className="font-semibold">Qualidade de IP</h2>
          <p className="mt-1 text-xs/relaxed text-muted-foreground">O mínimo exigido de cada IP de saída. Quanto menor o risco, mais rígido.</p>
          <div role="radiogroup" aria-labelledby="qualidade-ip" className="-mx-2 mt-3 flex flex-col gap-1">
            {qualities.map(({ id, name, rule }) => (
              <label
                key={id}
                className="flex cursor-pointer items-center gap-3 rounded-lg p-2.5 hover:bg-muted has-checked:bg-secondary has-focus-visible:outline-3 has-focus-visible:outline-ring"
              >
                <input type="radio" name="qualidade-ip" value={id} checked={ipQuality === id} onChange={() => setIpQuality(id)} className="peer sr-only" />
                <span aria-hidden="true" className="size-3 shrink-0 rounded-full bg-input/60 peer-checked:bg-primary" />
                <span>
                  <span className="block text-sm font-semibold">{name}</span>
                  <span className="block text-xs text-muted-foreground">{rule}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-xs/relaxed text-muted-foreground">A escolha fica salva neste navegador. Nenhuma ferramenta usa proxy ainda.</p>
        </section>
      ) : null}
    </aside>
  );
}
