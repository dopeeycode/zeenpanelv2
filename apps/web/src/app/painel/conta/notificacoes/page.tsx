import type { Metadata } from "next";
import { EmptyCard } from "@/components/panel/empty-card";

export const metadata: Metadata = { title: "Notificações" };

export default function NotificationsPage() {
  return (
    <EmptyCard
      className="min-h-72"
      title="Notificações"
      emptyTitle="Nada para configurar ainda"
      emptyText="Quando as ferramentas enviarem avisos, você escolhe aqui quais quer receber."
    />
  );
}
