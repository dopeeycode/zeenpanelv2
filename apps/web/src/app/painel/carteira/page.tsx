import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingCard } from "@/components/panel/loading-card";
import { Recharge } from "@/components/wallet/recharge";
import { getWallet, requireUser } from "@/lib/api";

export const metadata: Metadata = { title: "Carteira" };

async function RechargeSection() {
  const [user, data] = await Promise.all([requireUser(), getWallet()]);
  if (!user) return null;
  if (!data) return <p>Não foi possível carregar os preços. Atualize a página em instantes.</p>;
  return <Recharge pricing={data.pricing} />;
}

export default function WalletPage() {
  return (
    <Suspense fallback={<LoadingCard className="h-128" />}>
      <RechargeSection />
    </Suspense>
  );
}
