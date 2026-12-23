import { PageTitle } from "@/components/panel/page-title";
import { SupplyTabs } from "@/components/supplies/supply-tabs";

export default function SuppliesLayout({ children }: LayoutProps<"/painel/consumiveis">) {
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Consumíveis">
        Painéis de onde seus módulos compram números descartáveis.
      </PageTitle>
      <SupplyTabs />
      {children}
    </div>
  );
}
