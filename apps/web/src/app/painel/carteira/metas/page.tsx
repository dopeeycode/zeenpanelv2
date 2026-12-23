import type { Metadata } from "next";
import { EmptyCard } from "@/components/panel/empty-card";

export const metadata: Metadata = { title: "Metas" };

export default function Page() {
  return (
    <EmptyCard
      className="min-h-72"
      title="Metas"
      emptyTitle="Nenhuma meta ainda"
      emptyText="As metas de uso e suas recompensas vão aparecer aqui."
    />
  );
}
