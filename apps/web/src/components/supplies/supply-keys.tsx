"use client";

import type { CSSProperties } from "react";
import { Trash2Icon } from "lucide-react";
import { CountUp } from "@/components/count-up";
import { SectionCard } from "@/components/panel/section-card";
import { SupplyNewKey } from "@/components/supplies/supply-new-key";
import { SupplyNewProxy } from "@/components/supplies/supply-new-proxy";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Switch } from "@/components/ui/switch";
import { countKeys, keysForKind, removeKey, toggleKey, useSupplyKeys } from "@/lib/supplies";
import { findSupplyKind } from "@/lib/supply-kinds";

export function SupplyKeys({ slug }: { slug: string }) {
  const kind = findSupplyKind(slug);
  const { keys } = useSupplyKeys();
  if (!kind) return null;
  const own = keysForKind(keys, kind.slug);
  const { registered, usable } = countKeys(own);
  const isProxy = kind.slug === "proxies";
  const NewButton = isProxy ? <SupplyNewProxy /> : <SupplyNewKey kind={kind} />;

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_280px]">
      <SectionCard
        title={kind.keySection}
        description={`${registered} registrad${isProxy ? "os" : "as"} · ${usable} ${kind.statLabel ?? "utilizáveis"}`}
        action={own.length > 0 ? NewButton : null}
      >
        {own.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {own.map((key, index) => {
              const provider = kind.providers.find((p) => p.id === key.provider);
              return (
                <li
                  key={key.id}
                  className="stagger-in flex items-center gap-3 rounded-lg bg-muted p-4"
                  style={{ "--i": index } as CSSProperties}
                >
                  <span className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${provider?.color ?? "bg-zinc-600"}`}>
                    {provider?.letter ?? "?"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{key.nickname}</span>
                    <span className="block text-xs text-muted-foreground">{provider?.name ?? key.provider}</span>
                  </span>
                  {!key.valid && <Badge variant="destructive">Inválida</Badge>}
                  {key.active && key.valid && <Badge variant="secondary">Ativa</Badge>}
                  {!key.active && key.valid && <Badge variant="outline">Pausada</Badge>}
                  <Switch
                    aria-label={`${key.nickname} ${isProxy ? "on-line" : "ativa"}`}
                    checked={key.active}
                    onCheckedChange={() => toggleKey(key.id)}
                  />
                  <Button size="icon-sm" variant="ghost" aria-label={`Excluir ${key.nickname}`} onClick={() => removeKey(key.id)}>
                    <Trash2Icon aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{kind.emptyTitle}</EmptyTitle>
              <EmptyDescription>{kind.emptyHint}</EmptyDescription>
            </EmptyHeader>
            {NewButton}
          </Empty>
        )}
      </SectionCard>

      {isProxy ? (
        <div className="stagger-in space-y-1 rounded-xl bg-card p-5" style={{ "--i": 1 } as CSSProperties}>
          <div className="mb-3 flex items-center justify-between">
            <Badge variant="secondary" className="bg-primary/20 text-primary">proxy</Badge>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">On-line</p>
              <p className="tabular-nums">
                <strong className="text-3xl font-bold text-foreground"><CountUp value={usable} /></strong>
                <span className="ml-1 text-sm text-muted-foreground">de {registered}</span>
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Proxies on-line em todos os seus módulos. Pausados ficam registrados à qualidade.
          </p>
          <hr className="!my-3 border-border" />
          <h3 className="!mb-2 text-sm font-semibold text-primary">Qualidade de IP</h3>
          <p className="text-xs text-muted-foreground">
            Pool para toda sessão traz uma ferramenta pode pedir algo mais rápido, nunca mais flexível.
          </p>
          <div className="!mt-3 space-y-3 text-sm">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-medium">Somente móvel</span>
              </div>
              <p className="text-xs text-muted-foreground">Risco 4 · 20</p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="font-medium">Normal</span>
              </div>
              <p className="text-xs text-muted-foreground">Risco 3 · 50</p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="font-medium">Datacenter</span>
              </div>
              <p className="text-xs text-muted-foreground">Risco 5 · 50</p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="font-medium">Desligado</span>
              </div>
              <p className="text-xs text-muted-foreground">Sem verificação — qualquer saída é aceita</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="stagger-in rounded-xl bg-card p-5" style={{ "--i": 1 } as CSSProperties}>
          <h3 className="mb-1 text-sm font-semibold text-muted-foreground">{kind.statLabel === "on-line" ? "On-line" : "Utilizáveis"}</h3>
          <p className="tabular-nums">
            <strong className="text-3xl font-bold text-foreground"><CountUp value={usable} /></strong>
            <span className="ml-1 text-sm text-muted-foreground">de {registered}</span>
          </p>
          <hr className="my-3 border-border" />
          <p className="text-xs text-muted-foreground">
            Só chaves válidas e ativas são usadas pelos seus módulos.
          </p>
        </div>
      )}
    </div>
  );
}
