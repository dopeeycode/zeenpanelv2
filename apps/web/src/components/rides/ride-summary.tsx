"use client";

import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { useRides } from "@/lib/rides";
import { cn } from "@/lib/utils";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** Números inventados, só para quem está com os dados de exemplo ligados. */
const platformExample = { rides: 12_480, total: "R$ 296 mil" };

/** Corridas marcadas como feitas hoje, neste navegador, e o total da plataforma. */
export function RideSummary({ demo = false, className }: { demo?: boolean; className?: string }) {
  const { rides } = useRides();
  const today = new Date().toDateString();
  const done = rides.filter(({ done, doneAt, trashed }) => done && !trashed && doneAt && new Date(doneAt).toDateString() === today);
  const total = done.reduce((sum, { price }) => sum + (price ?? 0), 0);
  return (
    <div className={cn("flex items-center gap-4 text-sm whitespace-nowrap text-muted-foreground tabular-nums", className)}>
      <Link href="/painel/financeiro" className={buttonVariants({ variant: "secondary", className: "gap-1.5 bg-card font-normal text-muted-foreground" })}>
        <span>
          Hoje <strong className="font-semibold text-foreground">{formatNumber(done.length)}</strong> {done.length === 1 ? "corrida" : "corridas"}
        </span>
        <span aria-hidden="true">·</span>
        <strong className="font-semibold text-foreground">{money.format(total)}</strong>
        <ChevronRightIcon data-icon="inline-end" aria-hidden="true" />
      </Link>
      {demo ? (
        <p className="hidden 2xl:block">
          Plataforma <strong className="font-semibold text-foreground">{formatNumber(platformExample.rides)}</strong> corridas{" "}
          <span aria-hidden="true">·</span> <strong className="font-semibold text-foreground">{platformExample.total}</strong>
        </p>
      ) : null}
    </div>
  );
}
