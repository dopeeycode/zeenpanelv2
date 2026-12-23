import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { EmptyCard } from "@/components/panel/empty-card";
import { UserAvatar } from "@/components/panel/user-avatar";
import { RecentTools } from "@/components/tools/recent-tools";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/api";

export const metadata: Metadata = { title: "Dashboard" };

async function Greeting() {
  const user = await requireUser();
  if (!user) return null;
  return (
    <>
      <UserAvatar user={user} className="size-12" />
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">Olá de novo</p>
        <h1 className="truncate text-2xl font-semibold">{user.name}</h1>
      </div>
    </>
  );
}

export default function DashboardPage() {
  return (
    <>
      <div className="flex min-h-14 items-center gap-4">
        <Suspense>
          <Greeting />
        </Suspense>
        <Link href="/painel/carteira" className={buttonVariants({ className: "ml-auto" })}>
          Recarregar
        </Link>
      </div>
      <div className="mt-8 grid gap-4 lg:grid-cols-3">
        <RecentTools className="min-h-60 lg:col-span-3" />
        <EmptyCard
          className="min-h-52 lg:col-span-2"
          title="Em execução"
          emptyTitle="Nada em execução"
          emptyText="Acompanhe aqui o que suas ferramentas estiverem fazendo."
        />
        <EmptyCard
          className="min-h-52"
          title="Resultados recentes"
          emptyTitle="Nenhum resultado ainda"
          emptyText="O que suas ferramentas gerarem fica salvo aqui."
        />
      </div>
    </>
  );
}
