import { Suspense } from "react";
import { LoadingCard } from "@/components/panel/loading-card";
import { PageTitle } from "@/components/panel/page-title";
import { TabLinks } from "@/components/panel/tab-links";
import { getWallet } from "@/lib/api";
import { formatNumber } from "@/lib/format";

const tabs = [
  { href: "/painel/carteira", label: "Recarregar" },
  { href: "/painel/carteira/recargas", label: "Recargas" },
  { href: "/painel/carteira/uso", label: "Uso" },
  { href: "/painel/carteira/assinaturas", label: "Assinaturas" },
  { href: "/painel/carteira/metas", label: "Metas" },
];

async function Totals() {
  const data = await getWallet();
  if (!data) return null;
  const { wallet } = data;
  const totals = [
    ["Saldo", wallet.balance],
    ["Total recarregado", wallet.recharged],
    ["Total consumido", wallet.spent],
    ["Bônus recebido", wallet.bonus],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-5 rounded-xl bg-card p-5 lg:grid-cols-4">
      {totals.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">
            {formatNumber(value)} <span className="text-sm font-normal text-muted-foreground">tokens</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function WalletLayout({ children }: LayoutProps<"/painel/carteira">) {
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Carteira">Tokens, recargas e uso.</PageTitle>
      <Suspense fallback={<LoadingCard className="h-25" />}>
        <Totals />
      </Suspense>
      <TabLinks label="Seções da carteira" tabs={tabs} />
      {children}
    </div>
  );
}
