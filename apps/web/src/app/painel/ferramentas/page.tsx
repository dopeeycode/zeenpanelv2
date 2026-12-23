import type { Metadata } from "next";
import { ToolCatalog } from "@/components/tools/catalog";

export const metadata: Metadata = { title: "Ferramentas" };

export default function ToolsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="text-center">
        <h1 className="text-3xl font-semibold">Ferramentas</h1>
        <p className="mt-2 text-sm text-muted-foreground">Tudo que você pode usar no dia a dia. Escolha uma para abrir.</p>
      </div>
      <ToolCatalog />
    </div>
  );
}
