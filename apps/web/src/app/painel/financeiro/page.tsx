import type { Metadata } from "next";
import { Suspense } from "react";
import { FinanceOverview } from "@/components/finance/finance-overview";
import { LoadingCard } from "@/components/panel/loading-card";
import { getUser, getWallet, requireUser } from "@/lib/api";

export const metadata: Metadata = { title: "Financeiro" };

async function Finance() {
  const [user, data] = await Promise.all([requireUser(), getWallet()]);
  if (!user) return null;
  if (!data) return <p>Não foi possível carregar seu financeiro. Atualize a página em instantes.</p>;
  const demo = (await getUser())?.demo ?? false;
  return <FinanceOverview wallet={data.wallet} recharges={data.recharges} currency={data.pricing.currency} demo={demo} />;
}

export default function FinancePage() {
  return (
    <div className="flex flex-col gap-5">
      <div className="text-center">
        <h1 className="text-3xl font-semibold">Financeiro</h1>
        <p className="mt-2 text-sm text-muted-foreground">Suas corridas, o faturamento e o que você gastou com tokens.</p>
      </div>
      <Suspense fallback={<LoadingCard className="h-128" />}>
        <Finance />
      </Suspense>
    </div>
  );
}
