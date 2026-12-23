"use client";

import { useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

export type CategoryTotal = { name: string; rides: number; total: number };

/** A cor é da categoria, não da posição: mudar o período não troca as cores. */
const colors: Record<string, string> = { UberX: "var(--chart-1)", Comfort: "var(--chart-2)", Black: "var(--chart-3)" };
const colorOf = (name: string) => colors[name] ?? "var(--muted-foreground)";
const GAP = 1.2;

/** Rosca com a parte de cada categoria. A lista ao lado traz os mesmos números em texto. */
export function CategoryChart({ items, money }: { items: CategoryTotal[]; money: (cents: number) => string }) {
  const [active, setActive] = useState<string>();
  const total = items.reduce((sum, item) => sum + item.total, 0);
  const visible = items.filter((item) => item.total > 0);
  const slices = visible.map((item, index) => ({
    ...item,
    share: (item.total / total) * 100,
    start: (visible.slice(0, index).reduce((sum, before) => sum + before.total, 0) / total) * 100,
  }));
  const shown = items.find(({ name }) => name === active);
  const gap = slices.length > 1 ? GAP : 0;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6">
      <div aria-hidden="true" className="relative size-44">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" onPointerLeave={() => setActive(undefined)}>
          {slices.map(({ name, share, start }, index) => (
            <circle
              key={name}
              cx="50"
              cy="50"
              r="43"
              fill="none"
              pathLength={100}
              stroke={colorOf(name)}
              strokeWidth="11"
              strokeDasharray={`${Math.max(share - gap, 0.5)} 100`}
              strokeDashoffset={-(start + gap / 2)}
              onPointerEnter={() => setActive(name)}
              className={cn("chart-slice transition-opacity", active && active !== name && "opacity-40")}
              style={{ "--i": index } as CSSProperties}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xs text-muted-foreground">{shown?.name ?? "Total"}</span>
          <span className="text-lg font-bold tabular-nums">{money(shown?.total ?? total)}</span>
        </div>
      </div>
      <ul className="flex w-full flex-col gap-1">
        {items.map(({ name, rides, total: value }) => (
          <li
            key={name}
            onPointerEnter={() => setActive(name)}
            onPointerLeave={() => setActive(undefined)}
            className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors", active === name && "bg-muted")}
          >
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf(name) }} />
            <span className="font-semibold">{name}</span>
            <span className="text-xs text-muted-foreground">
              {rides} {rides === 1 ? "corrida" : "corridas"}
            </span>
            <span className="ml-auto font-semibold tabular-nums">{money(value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
