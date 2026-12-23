import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PencilIcon } from "lucide-react";
import { ProfileCard, ProfileContacts } from "@/components/account/profile-card";
import { CountUp } from "@/components/count-up";
import { LoadingCard } from "@/components/panel/loading-card";
import { PersonActions } from "@/components/people/person-actions";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { getPerson, requireUser } from "@/lib/api";

export const metadata: Metadata = { title: "Perfil" };

type Props = PageProps<"/painel/perfil/[username]">;

async function PublicProfile({ params }: Pick<Props, "params">) {
  const [user, { username }] = await Promise.all([requireUser(), params]);
  if (!user) return null;
  const person = await getPerson(decodeURIComponent(username));
  if (!person) {
    return (
      <Empty className="min-h-72 bg-card">
        <EmptyHeader>
          <EmptyTitle>
            <h1>Perfil não encontrado</h1>
          </EmptyTitle>
          <EmptyDescription>Confira se o usuário está escrito certo.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const { profile, online, stats, relation } = person;
  const { instagram, discord, telegram } = profile.social;
  const hasContacts = Boolean(profile.phoneNumber || instagram || discord || telegram);
  const numbers = [
    { label: "Contas indicadas", value: stats.referrals },
    { label: "Nível de indicação", value: stats.level },
    { label: "Recarregado este mês", value: stats.rechargedThisMonth, unit: "tokens" },
    { label: "Aparece no top 7", value: stats.podiums, unit: "de 6 rankings" },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 md:grid-cols-2">
        <ProfileCard profile={profile} heading="h1" online={online} contacts={false} />
        <div className="flex flex-col gap-4">
          {relation.self ? (
            <section aria-label="Seu perfil" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-4">
              <p className="text-sm text-muted-foreground">É assim que as outras pessoas veem você.</p>
              <Link href="/painel/conta/perfil" className={buttonVariants({ variant: "secondary" })}>
                <PencilIcon data-icon="inline-start" aria-hidden="true" />
                Editar perfil
              </Link>
            </section>
          ) : (
            <PersonActions key={profile.username} person={profile} initial={relation} />
          )}
          {hasContacts ? (
            <section aria-labelledby="contatos" className="rounded-xl bg-card p-4">
              <h2 id="contatos" className="mb-3 text-sm font-semibold">
                Contatos
              </h2>
              <ProfileContacts profile={profile} />
            </section>
          ) : null}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {numbers.map(({ label, value, unit }) => (
          <div key={label} className="rounded-xl bg-card p-4">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 tabular-nums">
              <span className="text-xl font-bold">
                <CountUp value={value} />
              </span>
              {unit ? <span className="ml-1.5 text-xs text-muted-foreground">{unit}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function PublicProfilePage({ params }: Props) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<LoadingCard />}>
        <PublicProfile params={params} />
      </Suspense>
    </div>
  );
}
