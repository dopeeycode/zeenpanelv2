import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingCard } from "@/components/panel/loading-card";
import { PageTitle } from "@/components/panel/page-title";
import { PersonLink } from "@/components/panel/person-link";
import { SectionCard } from "@/components/panel/section-card";
import { InviteManager } from "@/components/referrals/invite-manager";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { getReferrals, requireUser } from "@/lib/api";
import { formatDay, formatNumber } from "@/lib/format";
import type { Referrals } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Indicações" };

const accounts = (count: number) => (count === 1 ? "1 conta" : `${formatNumber(count)} contas`);

function Level({ level, levels, total }: { level: Referrals["level"]; levels: number[]; total: number }) {
  return (
    <section aria-labelledby="nivel" className="rounded-xl bg-card p-5">
      <div className="flex items-center gap-5">
        <p aria-hidden="true" className="grid size-20 shrink-0 place-items-center rounded-xl bg-primary text-4xl font-bold text-primary-foreground tabular-nums">
          {level.number}
        </p>
        <div>
          <h2 id="nivel" className="font-semibold">
            Você está no nível {level.number}
          </h2>
          <p className="mt-1 text-2xl font-bold tabular-nums">{accounts(total)}</p>
          <p className="text-sm text-muted-foreground">
            {total === 1 ? "criada com seu convite" : "criadas com seus convites"}
          </p>
        </div>
      </div>
      <Progress className="mt-5" aria-label="Caminho até o próximo nível" value={level.progress} />
      <p className="mt-3 text-sm text-muted-foreground">
        {level.missing === null
          ? "Você chegou ao último nível."
          : `${level.missing === 1 ? "Falta" : "Faltam"} ${accounts(level.missing)} para o nível ${level.number + 1}.`}
      </p>
      <ol aria-label="Níveis" className="mt-5 grid grid-cols-4 gap-2 xl:grid-cols-8">
        {levels.map((from, number) => (
          <li
            key={from}
            aria-current={number === level.number ? "step" : undefined}
            className={cn("rounded-lg px-2 py-3 text-center", number <= level.number ? "bg-accent" : "bg-muted text-muted-foreground")}
          >
            <span className="block text-sm font-semibold">Nível {number}</span>
            <span className="block text-xs text-muted-foreground tabular-nums">{accounts(from)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

async function ReferralsSection() {
  const [user, data] = await Promise.all([requireUser(), getReferrals()]);
  if (!user) return null;
  if (!data) return <p>Não foi possível carregar suas indicações. Atualize a página em instantes.</p>;
  return (
    <>
      <Level level={data.level} levels={data.levels} total={data.referred.length} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <InviteManager invites={data.invites} maxOpen={data.maxOpen} />
        <SectionCard title="Quem você indicou">
          {data.referred.length > 0 ? (
            <ul className="flex flex-col gap-4">
              {data.referred.map((person) => (
                <li key={person.username} className="flex items-center gap-3">
                  <PersonLink person={person} />
                  <span className="text-xs text-muted-foreground tabular-nums">{formatDay(person.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Ninguém ainda</EmptyTitle>
                <EmptyDescription>Quem criar conta com seu convite aparece aqui.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </SectionCard>
      </div>
    </>
  );
}

export default function ReferralsPage() {
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Indicações">Só entra no painel quem recebe um convite. Envie os seus.</PageTitle>
      <Suspense fallback={<LoadingCard className="h-128" />}>
        <ReferralsSection />
      </Suspense>
    </div>
  );
}
