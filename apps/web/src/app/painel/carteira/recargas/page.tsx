import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyCard } from "@/components/panel/empty-card";
import { LoadingCard } from "@/components/panel/loading-card";
import { SectionCard } from "@/components/panel/section-card";
import { getWallet, requireUser } from "@/lib/api";
import { formatDay, formatMoney, formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Recargas" };

const methods = { pix: "Pix", crypto: "Cripto" };

async function History() {
  const [user, data] = await Promise.all([requireUser(), getWallet()]);
  if (!user) return null;
  if (!data) return <p>Não foi possível carregar suas recargas. Atualize a página em instantes.</p>;
  if (data.recharges.length === 0) {
    return (
      <EmptyCard
        className="min-h-72"
        title="Recargas"
        emptyTitle="Nenhuma recarga ainda"
        emptyText="Suas recargas vão aparecer aqui, com data, valor e bônus."
      />
    );
  }
  return (
    <SectionCard title="Recargas">
      <ul className="flex flex-col gap-2">
        {data.recharges.map(({ createdAt, tokens, bonus, cents, method }) => (
          <li key={createdAt} className="flex items-center justify-between gap-4 rounded-lg bg-muted px-4 py-3 text-sm">
            <div>
              <p className="font-semibold tabular-nums">{formatNumber(tokens)} tokens</p>
              <p className="text-muted-foreground">
                {methods[method]}, {formatDay(createdAt)}
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="font-semibold">{formatMoney(cents, data.pricing.currency)}</p>
              <p className={bonus > 0 ? "text-success" : "text-muted-foreground"}>
                {bonus > 0 ? `+${formatNumber(bonus)} de bônus` : "Sem bônus"}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

export default function RechargesPage() {
  return (
    <Suspense fallback={<LoadingCard />}>
      <History />
    </Suspense>
  );
}
