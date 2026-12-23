import type { Metadata } from "next";
import { Suspense, type ComponentType } from "react";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { LoadingCard } from "@/components/panel/loading-card";
import { CleanList } from "@/components/tools/clean-list";
import { PasswordGenerator } from "@/components/tools/password-generator";
import { Percentage } from "@/components/tools/percentage";
import { TextCounter } from "@/components/tools/text-counter";
import { ToolIcon } from "@/components/tools/tool-icon";
import { buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { findTool, readyTools } from "@/lib/tools";

type Props = PageProps<"/painel/ferramentas/[slug]">;

/** Telas simples das ferramentas com `ready: true` em lib/tools.ts. A Uber tem página própria. */
const screens: Record<string, ComponentType> = {
  "limpar-lista": CleanList,
  "gerador-de-senhas": PasswordGenerator,
  "contador-de-texto": TextCounter,
  porcentagem: Percentage,
};

export const generateStaticParams = () => readyTools.filter(({ slug }) => slug in screens).map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: findTool((await params).slug)?.name ?? "Ferramenta" };
}

async function ToolScreen({ params }: Pick<Props, "params">) {
  const { slug } = await params;
  const tool = findTool(slug);
  const Screen = screens[slug];
  if (!tool || !Screen) {
    return (
      <Empty className="min-h-72 bg-card">
        <EmptyHeader>
          <EmptyTitle>
            <h1>Ferramenta não encontrada</h1>
          </EmptyTitle>
          <EmptyDescription>Ela não existe ou ainda não está disponível.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <>
      <div className="flex items-center gap-4">
        <ToolIcon tool={tool} />
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{tool.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{tool.description}</p>
        </div>
      </div>
      <div className="rounded-xl bg-card p-5">
        <Screen />
      </div>
    </>
  );
}

export default function ToolPage({ params }: Props) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link href="/painel/ferramentas" className={buttonVariants({ variant: "ghost", size: "sm", className: "self-start" })}>
        <ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />
        Todas as ferramentas
      </Link>
      <Suspense fallback={<LoadingCard />}>
        <ToolScreen params={params} />
      </Suspense>
    </div>
  );
}
