import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingCard } from "@/components/panel/loading-card";
import { SupplyKeys } from "@/components/supplies/supply-keys";
import { SupplyProviders } from "@/components/supplies/supply-providers";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { findSupplyKind, supplyKinds } from "@/lib/supply-kinds";

type Props = PageProps<"/painel/consumiveis/[tipo]">;

export const generateStaticParams = () => supplyKinds.map(({ slug }) => ({ tipo: slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: findSupplyKind((await params).tipo)?.name ?? "Consumíveis" };
}

async function Content({ params }: Pick<Props, "params">) {
  const { tipo } = await params;
  const kind = findSupplyKind(tipo);
  if (!kind) {
    return (
      <Empty className="min-h-72 bg-card">
        <EmptyHeader>
          <EmptyTitle>Tipo não encontrado</EmptyTitle>
          <EmptyDescription>Escolha um dos tipos acima.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <SupplyKeys slug={tipo} />
      <SupplyProviders slug={tipo} />
    </div>
  );
}

export default function SupplyKindPage({ params }: Props) {
  return (
    <Suspense fallback={<LoadingCard className="h-96" />}>
      <Content params={params} />
    </Suspense>
  );
}
