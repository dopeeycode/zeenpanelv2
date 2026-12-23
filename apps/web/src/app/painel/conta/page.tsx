import type { Metadata } from "next";
import { Suspense } from "react";
import { PreferenceSwitches } from "@/components/account/preference-switches";
import { LoadingCard } from "@/components/panel/loading-card";
import { SectionCard } from "@/components/panel/section-card";
import { requireUser } from "@/lib/api";
import { formatMonth } from "@/lib/format";

export const metadata: Metadata = { title: "Conta" };

async function AccountFacts() {
  const user = await requireUser();
  if (!user) return null;
  const facts = [
    ["Usuário", user.username],
    ["Tipo de conta", user.role === "admin" ? "Admin" : "Membro"],
    ["Membro desde", formatMonth(user.createdAt)],
  ];
  return (
    <SectionCard title="Sua conta">
      <dl className="flex flex-col gap-3 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </SectionCard>
  );
}

export default function GeneralPage() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <SectionCard title="Preferências" description="Ficam salvas neste navegador.">
        <PreferenceSwitches />
      </SectionCard>
      <Suspense fallback={<LoadingCard className="h-44" />}>
        <AccountFacts />
      </Suspense>
    </div>
  );
}
