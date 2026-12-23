import type { CSSProperties } from "react";
import { CalendarDaysIcon, CoinsIcon, CrownIcon, FlameIcon, GemIcon, ReceiptIcon, UsersIcon } from "lucide-react";
import { CountUp } from "@/components/count-up";
import { UserAvatar } from "@/components/panel/user-avatar";
import { PersonHover } from "@/components/people/person-hover";
import { SeenCard } from "@/components/ranking/seen-card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { formatNumber } from "@/lib/format";
import type { RankingCategory } from "@/lib/types";
import { cn } from "@/lib/utils";

export const categoryInfo = {
  referrals: { title: "Contas indicadas", unit: "contas", tone: "violet", icon: UsersIcon },
  recharged: { title: "Total recarregado", unit: "tokens", tone: "blue", icon: CoinsIcon },
  spent: { title: "Tokens usados", unit: "tokens", tone: "orange", icon: FlameIcon },
  recharges: { title: "Número de recargas", unit: "recargas", tone: "yellow", icon: ReceiptIcon },
  biggest: { title: "Maior recarga", unit: "tokens", tone: "pink", icon: GemIcon },
  days: { title: "Tempo de casa", unit: "dias", tone: "cyan", icon: CalendarDaysIcon },
} as const;

type Entry = RankingCategory["entries"][number];

const order = (index: number) => ({ "--i": index }) as CSSProperties;
const linkStyle = "rounded-lg outline-ring hover:text-primary-hover focus-visible:outline-3";
/** Lugar na tela e altura do degrau. No HTML a ordem continua 1, 2, 3. */
const places = [
  { column: "order-2", step: "h-20", avatar: "size-16" },
  { column: "order-1", step: "h-14", avatar: "size-13" },
  { column: "order-3", step: "h-10", avatar: "size-13" },
];

function PodiumPlace({ person, index }: { person: Entry; index: number }) {
  const place = places[index];
  return (
    <li data-medal={index + 1} className={cn("flex min-w-0 flex-col items-center text-center", place?.column)}>
      <div className="rank-person flex w-full flex-col items-center">
        {index === 0 ? <CrownIcon aria-hidden="true" className="rank-crown mb-1 size-5 fill-gold text-gold" /> : null}
        <PersonHover person={person} className={cn("flex w-full flex-col items-center gap-2", linkStyle)}>
          <span className="medal-ring">
            <UserAvatar user={person} className={place?.avatar} />
          </span>
          <span className="w-full truncate text-sm font-semibold">{person.name}</span>
        </PersonHover>
      </div>
      <p className="mb-2 text-sm font-semibold text-(--tone) tabular-nums">
        <span className="rank-count">
          <CountUp value={person.value} delay={300 + (2 - index) * 130} />
        </span>
      </p>
      <div className={cn("podium-step rank-step flex w-full justify-center rounded-t-lg pt-2", place?.step)}>
        <span className="medal rank-pop grid size-6 place-items-center rounded-full text-xs font-bold">
          {index + 1}
          <span className="sr-only">º lugar</span>
        </span>
      </div>
    </li>
  );
}

export function CategoryCard({ category }: { category: RankingCategory }) {
  const { title, unit, tone, icon: Icon } = categoryInfo[category.id];
  const { entries, you } = category;
  return (
    <SeenCard data-tone={tone} aria-labelledby={`ranking-${category.id}`} className="rank-card flex flex-col rounded-xl bg-card p-5">
      <div className="flex items-center gap-3">
        <span className="tone-tile grid size-9 place-items-center rounded-lg">
          <Icon aria-hidden="true" className="size-4.5" />
        </span>
        <h2 id={`ranking-${category.id}`} className="font-semibold">
          {title}
        </h2>
        <span className="ml-auto text-xs text-muted-foreground">{unit}</span>
      </div>
      {entries.length > 0 ? (
        <>
          <ol className="mt-6 grid grid-cols-3 items-end gap-2">
            {entries.slice(0, 3).map((person, index) => (
              <PodiumPlace key={person.username} person={person} index={index} />
            ))}
          </ol>
          {entries.length > 3 ? (
            <ol start={4} className="mt-5 flex flex-col gap-3">
              {entries.slice(3).map((person, index) => (
                <li key={person.username} className="rank-row flex items-center gap-3" style={order(index)}>
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-muted-foreground tabular-nums">
                    {index + 4}
                  </span>
                  <PersonHover person={person} className={cn("flex min-w-0 flex-1 items-center gap-2.5", linkStyle)}>
                    <UserAvatar user={person} />
                    <span className="truncate text-sm font-medium">{person.name}</span>
                  </PersonHover>
                  <span className="text-sm font-semibold text-(--tone) tabular-nums">
                    <CountUp value={person.value} delay={500 + index * 60} />
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>O pódio está vazio</EmptyTitle>
            <EmptyDescription>Quem pontuar primeiro fica em 1º lugar.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {you && you.position > entries.length ? (
        <p className="mt-auto pt-4 text-sm text-muted-foreground">
          Você está em {you.position}º, com {formatNumber(you.value)}.
        </p>
      ) : null}
    </SeenCard>
  );
}
