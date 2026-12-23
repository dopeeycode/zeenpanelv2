"use client";

import { useState, type CSSProperties } from "react";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type Bucket = { key: string; label: string; title: string; total: number; rides: number };

/** Topo do eixo: o menor número redondo acima do maior valor, em centavos. */
function niceTop(max: number) {
  const reais = Math.max(max / 100, 1);
  const unit = 10 ** Math.floor(Math.log10(reais));
  return [1, 2, 4, 5, 6, 8, 10].find((step) => step * unit >= reais)! * unit * 100;
}

/** Colunas de faturamento. Uma cor só, porque é uma medida só. */
export function RevenueChart({ buckets, money }: { buckets: Bucket[]; money: (cents: number) => string }) {
  const [active, setActive] = useState<number>();
  const top = niceTop(Math.max(...buckets.map(({ total }) => total)));
  const every = Math.ceil(buckets.length / 7);
  const shown = active === undefined ? undefined : buckets[active];
  return (
    <figure className="flex flex-1 flex-col">
      <div aria-hidden="true" className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-3">
        <div className="flex h-56 flex-col justify-between text-right text-xs text-muted-foreground tabular-nums">
          {[top, top / 2, 0].map((tick) => (
            <span key={tick} className="h-0 -translate-y-2">
              {formatNumber(tick / 100)}
            </span>
          ))}
        </div>
        <div className="relative h-56" onPointerLeave={() => setActive(undefined)}>
          {[0, 50, 100].map((position) => (
            <div key={position} className="absolute inset-x-0 border-t" style={{ top: `${position}%` }} />
          ))}
          <div className="absolute inset-0 flex">
            {buckets.map(({ key, total }, index) => (
              <div
                key={key}
                onPointerEnter={() => setActive(index)}
                className={cn("flex h-full min-w-0 flex-1 items-end justify-center px-px transition-opacity", active !== undefined && active !== index && "opacity-50")}
              >
                <div
                  className="chart-column w-full max-w-6 rounded-t-sm bg-(--chart-1)"
                  style={{ height: `${(total / top) * 100}%`, "--i": index } as CSSProperties}
                />
              </div>
            ))}
          </div>
          {shown && active !== undefined ? (
            <div
              className="pointer-events-none absolute top-0 z-10 rounded-lg border bg-popover px-3 py-2 text-xs whitespace-nowrap"
              style={active < buckets.length / 2 ? { left: `${((active + 1) / buckets.length) * 100}%` } : { right: `${(1 - active / buckets.length) * 100}%` }}
            >
              <p className="text-sm font-semibold tabular-nums">{money(shown.total)}</p>
              <p className="text-muted-foreground">
                {shown.title}, {shown.rides} {shown.rides === 1 ? "corrida" : "corridas"}
              </p>
            </div>
          ) : null}
        </div>
        <div className="col-start-2 mt-2 flex text-xs text-muted-foreground tabular-nums">
          {buckets.map(({ key, label }, index) => (
            <span key={key} className="flex h-4 min-w-0 flex-1 justify-center whitespace-nowrap">
              {(buckets.length - 1 - index) % every === 0 ? label : null}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>Faturamento por período</caption>
        <thead>
          <tr>
            <th scope="col">Quando</th>
            <th scope="col">Faturamento</th>
            <th scope="col">Corridas</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map(({ key, title, total, rides }) => (
            <tr key={key}>
              <th scope="row">{title}</th>
              <td>{money(total)}</td>
              <td>{rides}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
