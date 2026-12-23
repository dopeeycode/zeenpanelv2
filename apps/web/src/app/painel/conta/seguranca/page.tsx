import type { Metadata } from "next";
import { CloseSessions, PasswordForm } from "@/components/account/security-forms";
import { SectionCard } from "@/components/panel/section-card";

export const metadata: Metadata = { title: "Segurança" };

export default function SecurityPage() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <SectionCard title="Senha" description="Trocar a senha desconecta os outros aparelhos.">
        <PasswordForm />
      </SectionCard>
      <SectionCard title="Aparelhos conectados" description="Encerra o acesso em todos os lugares, menos neste navegador.">
        <CloseSessions />
      </SectionCard>
    </div>
  );
}
