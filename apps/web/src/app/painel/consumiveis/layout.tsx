import { PageTitle } from "@/components/panel/page-title";
import { SupplyTabs } from "@/components/supplies/supply-tabs";

export default function SuppliesLayout({ children }: LayoutProps<"/painel/consumiveis">) {
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Consumíveis">
        Proxies e chaves de serviço para as suas ferramentas.
      </PageTitle>
      <SupplyTabs />
      {children}
    </div>
  );
}
