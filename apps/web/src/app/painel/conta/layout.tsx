import { BellIcon, ShieldIcon, SlidersHorizontalIcon, UserIcon, UsersIcon } from "lucide-react";
import { PageTitle } from "@/components/panel/page-title";
import { TabLinks } from "@/components/panel/tab-links";

const tabs = [
  { href: "/painel/conta", label: "Geral", icon: <SlidersHorizontalIcon aria-hidden="true" /> },
  { href: "/painel/conta/perfil", label: "Perfil", icon: <UserIcon aria-hidden="true" /> },
  { href: "/painel/conta/seguranca", label: "Segurança", icon: <ShieldIcon aria-hidden="true" /> },
  { href: "/painel/conta/notificacoes", label: "Notificações", icon: <BellIcon aria-hidden="true" /> },
  { href: "/painel/conta/social", label: "Social", icon: <UsersIcon aria-hidden="true" /> },
];

export default function AccountLayout({ children }: LayoutProps<"/painel/conta">) {
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Conta">Preferências, perfil público, segurança e notificações.</PageTitle>
      <TabLinks label="Seções da conta" tabs={tabs} />
      {children}
    </div>
  );
}
