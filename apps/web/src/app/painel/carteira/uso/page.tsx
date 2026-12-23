import type { Metadata } from "next";
import { EmptyCard } from "@/components/panel/empty-card";

export const metadata: Metadata = { title: "Uso" };

export default function Page() {
  return (
    <EmptyCard
      className="min-h-72"
      title="Uso"
      emptyTitle="Nenhum token usado ainda"
      emptyText="Veja aqui quantos tokens cada ferramenta gastou."
    />
  );
}
