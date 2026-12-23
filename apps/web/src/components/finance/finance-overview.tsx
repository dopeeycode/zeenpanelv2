"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { CountUp } from "@/components/count-up";
import { CategoryChart } from "@/components/finance/category-chart";
import { RevenueChart, type Bucket } from "@/components/finance/revenue-chart";
import { SectionCard } from "@/components/panel/section-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { formatDay, formatMoney, formatNumber } from "@/lib/format";
import { addExampleRides, removeExampleRides, useRides, type Ride } from "@/lib/rides";
import type { Recharge, Wallet } from "@/lib/types";
import { cn } from "@/lib/utils";

const periods = [
  { label: "Hoje", days: 1 },
  { label: "7 dias", days: 7 },
  { label: "30 dias", days: 30 },
  { label: "Tudo", days: null },
];
const RECENT = 5;

/** Início do período, contando o dia de hoje. */
function startOf(days: number | null) {
  if (days === null) return 0;
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - days + 1);
  return date.getTime();
}
const doneAt = (ride: Ride) => ride.doneAt ?? ride.createdAt;
const cents = (ride: Ride) => Math.round((ride.price ?? 0) * 100);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const count = (total: number, one: string, many: string) => `${formatNumber(total)} ${total === 1 ? one : many}`;

const order = ["UberX", "Comfort", "Black"];
const at = (index: number) => ({ "--i": index }) as CSSProperties;

/** Divide o período em colunas: horas em "Hoje", dias em 7 e 30 dias, meses em "Tudo". */
function toBuckets(rides: Ride[], days: number | null): Bucket[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const starts: { start: Date; label: string; title: string }[] = [];
  if (days === 1) {
    for (let hour = 0; hour < 24; hour += 3) {
      const start = new Date(today);
      start.setHours(hour);
      starts.push({ start, label: `${hour}h`, title: `Das ${hour}h às ${hour + 3}h` });
    }
  } else if (days !== null) {
    for (let back = days - 1; back >= 0; back--) {
      const start = new Date(today);
      start.setDate(start.getDate() - back);
      const label = start.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
      starts.push({ start, label, title: label });
    }
  } else {
    const first = new Date(Math.min(today.getTime(), ...rides.map(doneAt)));
    const months = (today.getFullYear() - first.getFullYear()) * 12 + today.getMonth() - first.getMonth();
    for (let back = Math.max(months, 5); back >= 0; back--) {
      const start = new Date(today.getFullYear(), today.getMonth() - back, 1);
      starts.push({
        start,
        label: start.toLocaleDateString("pt-BR", { month: "short" }).replace(".", ""),
        title: start.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }),
      });
    }
  }
  return starts.map(({ start, label, title }, index) => {
    const end = starts[index + 1]?.start.getTime() ?? Infinity;
    const own = rides.filter((ride) => doneAt(ride) >= start.getTime() && doneAt(ride) < end);
    return { key: start.toISOString(), label, title, total: sum(own.map(cents)), rides: own.length };
  });
}

export function FinanceOverview({ wallet, recharges, currency, demo }: {
  wallet: Wallet;
  recharges: Recharge[];
  currency: string;
  demo: boolean;
}) {
  const { rides } = useRides();
  const [days, setDays] = useState<number | null>(30);
  const [failed, setFailed] = useState(false);
  const start = startOf(days);
  const money = (value: number) => formatMoney(value, currency);

  const allDone = rides.filter(({ done, trashed }) => done && !trashed);
  const done = allDone.filter((ride) => doneAt(ride) >= start).toSorted((a, b) => doneAt(b) - doneAt(a));
  const paid = recharges.filter(({ createdAt }) => new Date(createdAt).getTime() >= start);
  const revenue = sum(done.map(cents));
  const spent = sum(paid.map((recharge) => recharge.cents));
  const result = revenue - spent;
  const hasExamples = rides.some(({ example }) => example);

  const categories = [...new Set(done.map(({ category }) => category ?? "Sem categoria"))]
    .map((name) => {
      const own = done.filter(({ category }) => (category ?? "Sem categoria") === name);
      return { name, rides: own.length, total: sum(own.map(cents)) };
    })
    .toSorted((a, b) => (order.indexOf(a.name) + 1 || 9) - (order.indexOf(b.name) + 1 || 9));

  const stats = [
    { label: "Corridas feitas", value: done.length, note: `${formatNumber(allDone.length)} no total` },
    { label: "Faturamento", value: revenue, currency, note: done.length > 0 ? `Média de ${money(Math.round(revenue / done.length))} por corrida` : "Sem corridas no período" },
    { label: "Gasto com tokens", value: spent, currency, note: count(paid.length, "recarga", "recargas") },
    { label: "Resultado", value: result, currency, note: "Faturamento menos tokens", gain: result > 0 },
  ];
  const tokens = [
    { label: "Comprados", value: wallet.recharged },
    { label: "Ganhos em bônus", value: wallet.bonus },
    { label: "Saldo atual", value: wallet.balance },
  ];

  const received = wallet.recharged + wallet.bonus;
  const used = received > 0 ? Math.min((wallet.spent / received) * 100, 100) : 0;

  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-label="Período" className="stagger-in flex justify-center gap-1" style={at(0)}>
          {periods.map((period) => (
            <Button
              key={period.label}
              variant={period.days === days ? "secondary" : "ghost"}
              aria-pressed={period.days === days}
              onClick={() => setDays(period.days)}
              className={cn("h-9 px-3 sm:px-4", period.days !== days && "text-muted-foreground")}
            >
              {period.label}
            </Button>
          ))}
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, currency: unit, note, gain }, index) => (
          <div key={label} className="stagger-in rounded-xl bg-card p-5 text-center" style={at(index + 1)}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className={cn("mt-1 text-2xl font-bold tabular-nums", gain && "text-success")}>
              <CountUp value={value} currency={unit} />
            </dd>
            <dd className="mt-1 text-xs text-muted-foreground tabular-nums">{note}</dd>
          </div>
        ))}
      </dl>

      {done.length > 0 ? (
        <div key={days ?? "tudo"} className="grid gap-5 lg:grid-cols-5">
          <div className="stagger-in flex *:flex-1 lg:col-span-3" style={at(5)}>
            <SectionCard title="Faturamento" description={days === null ? "Em reais, por mês" : days === 1 ? "Em reais, por horário" : "Em reais, por dia"}>
              <RevenueChart buckets={toBuckets(done, days)} money={money} />
            </SectionCard>
          </div>
          <div className="stagger-in flex *:flex-1 lg:col-span-2" style={at(6)}>
            <SectionCard title="Por categoria">
              <CategoryChart items={categories} money={money} />
            </SectionCard>
          </div>
        </div>
      ) : null}

      <div className="stagger-in grid items-start gap-5 lg:grid-cols-5" style={at(7)}>
        <SectionCard
          title="Últimas corridas"
          className="lg:col-span-3"
          action={
            <Link href="/painel/ferramentas/uber" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Abrir Uber
            </Link>
          }
        >
          {done.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {done.slice(0, RECENT).map((ride) => (
                <li key={ride.id} className="flex items-center justify-between gap-4 rounded-lg bg-muted px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {ride.stops[0]} até {ride.stops.at(-1)}
                    </p>
                    <p className="text-muted-foreground">
                      {ride.category ?? "Sem categoria"}, {formatDay(new Date(doneAt(ride)).toISOString())}
                    </p>
                  </div>
                  <p className="shrink-0 font-semibold tabular-nums">{money(cents(ride))}</p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{allDone.length > 0 ? "Nenhuma corrida neste período" : "Nenhuma corrida feita ainda"}</EmptyTitle>
                <EmptyDescription>Marque uma corrida como feita na página da Uber para ela entrar aqui.</EmptyDescription>
              </EmptyHeader>
              {demo && allDone.length === 0 ? (
                <Button variant="secondary" onClick={() => setFailed(!addExampleRides())}>
                  Preencher com exemplos
                </Button>
              ) : null}
              {failed ? (
                <p role="alert" className="text-sm text-destructive">
                  O navegador não deixou salvar os exemplos.
                </p>
              ) : null}
            </Empty>
          )}
        </SectionCard>

        <div className="lg:col-span-2">
          <SectionCard
            title="Tokens"
            description="Total da conta, em todas as ferramentas."
            action={
              <Link href="/painel/carteira/recargas" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                Ver recargas
              </Link>
            }
          >
            <p className="text-sm">
              <strong className="text-2xl font-bold tabular-nums">
                <CountUp value={wallet.spent} />
              </strong>{" "}
              <span className="text-muted-foreground">usados de {formatNumber(received)}</span>
            </p>
            <div aria-hidden="true" className="mt-3 mb-5 h-2 overflow-hidden rounded-full bg-muted">
              <div className="chart-meter h-full rounded-full bg-(--chart-1)" style={{ width: `${used}%` }} />
            </div>
            <dl className="flex flex-col gap-3 text-sm">
              {tokens.map(({ label, value }) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-semibold tabular-nums">{formatNumber(value)}</dd>
                </div>
              ))}
            </dl>
          </SectionCard>
        </div>
      </div>
      {hasExamples ? (
        <Button size="sm" variant="ghost" className="self-center text-muted-foreground" onClick={() => removeExampleRides()}>
          Remover corridas de exemplo
        </Button>
      ) : null}
    </div>
  );
}
