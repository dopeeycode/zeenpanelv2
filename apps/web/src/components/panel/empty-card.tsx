import type { ComponentProps } from "react";
import { SectionCard } from "@/components/panel/section-card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

type Props = Omit<ComponentProps<typeof SectionCard>, "children"> & { emptyTitle: string; emptyText: string };

/** Bloco do painel que ainda não tem conteúdo. */
export function EmptyCard({ emptyTitle, emptyText, ...card }: Props) {
  return (
    <SectionCard {...card}>
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{emptyTitle}</EmptyTitle>
          <EmptyDescription>{emptyText}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </SectionCard>
  );
}
