"use client";

import type { CSSProperties } from "react";
import { Trash2Icon } from "lucide-react";
import { SectionCard } from "@/components/panel/section-card";
import { ProviderIcon } from "@/components/supplies/provider-icon";
import { SupplyNewKey } from "@/components/supplies/supply-new-key";
import { SupplyNewProxy } from "@/components/supplies/supply-new-proxy";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Switch } from "@/components/ui/switch";
import { countKeys, keysForKind, removeKey, toggleKey, useSupplies } from "@/lib/supplies";
import { findSupplyKind } from "@/lib/supply-kinds";
import { cn } from "@/lib/utils";

export function SupplyKeys({ slug }: { slug: string }) {
  const kind = findSupplyKind(slug);
  const { keys } = useSupplies();
  if (!kind) return null;
  const own = keysForKind(keys, kind.slug);
  const { registered, usable } = countKeys(own);
  const isProxy = kind.slug === "proxies";
  const newButton = isProxy ? <SupplyNewProxy kind={kind} /> : <SupplyNewKey kind={kind} />;

  return (
    <SectionCard
      title={kind.keySection}
      description={`${usable} de ${registered} ${kind.statLabel}`}
      action={own.length > 0 ? newButton : null}
    >
      {own.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {own.map((key, index) => {
            const provider = kind.providers.find((p) => p.id === key.provider);
            const details = [key.active ? null : isProxy ? "Pausado" : "Pausada", provider?.name ?? "Outro provedor", key.detail].filter(Boolean).join(" · ");
            return (
              <li
                key={key.id}
                className="stagger-in flex items-center gap-3 rounded-lg bg-muted p-3"
                style={{ "--i": index } as CSSProperties}
              >
                <ProviderIcon provider={provider} />
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-semibold", !key.active && "text-muted-foreground")}>{key.nickname}</p>
                  <p className="text-xs wrap-anywhere text-muted-foreground">{details}</p>
                </div>
                <Switch aria-label={`Usar ${key.nickname}`} checked={key.active} onCheckedChange={() => toggleKey(key.id)} />
                <Button size="icon" variant="ghost" className="-mr-1" aria-label={`Excluir ${key.nickname}`} onClick={() => removeKey(key.id)}>
                  <Trash2Icon aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty className="px-0">
          <EmptyHeader>
            <EmptyTitle>{kind.emptyTitle}</EmptyTitle>
            <EmptyDescription>{kind.emptyHint}</EmptyDescription>
          </EmptyHeader>
          {newButton}
        </Empty>
      )}
    </SectionCard>
  );
}
