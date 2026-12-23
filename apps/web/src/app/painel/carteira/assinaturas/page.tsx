import type { Metadata } from "next";
import { EmptyCard } from "@/components/panel/empty-card";

export const metadata: Metadata = { title: "Assinaturas" };

export default function Page() {
  return (
    <EmptyCard
      className="min-h-72"
      title="Assinaturas"
      emptyTitle="Nenhuma assinatura"
      emptyText="Ainda não há planos para assinar."
    />
  );
}
