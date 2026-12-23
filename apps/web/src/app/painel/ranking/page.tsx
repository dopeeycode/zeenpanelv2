import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingCard } from "@/components/panel/loading-card";
import { PageTitle } from "@/components/panel/page-title";
import { CategoryCard, categoryInfo } from "@/components/ranking/category-card";
import { getRanking, requireUser } from "@/lib/api";

export const metadata: Metadata = { title: "Ranking" };

async function RankingSection() {
  const [user, data] = await Promise.all([requireUser(), getRanking()]);
  if (!user) return null;
  if (!data) return <p>Não foi possível carregar o ranking. Atualize a página em instantes.</p>;
  const { size, categories } = data;
  const placed = categories.flatMap(({ id, you }) => (you && you.position <= size ? [{ id, position: you.position }] : []));

  return (
    <>
      <section aria-labelledby="suas-posicoes" className="flex flex-wrap items-center gap-x-10 gap-y-4 rounded-xl bg-card p-5">
        <div>
          <h2 id="suas-posicoes" className="text-sm text-muted-foreground">
            Você no top {size}
          </h2>
          <p className="mt-1 tabular-nums">
            <span className="text-5xl font-bold">{placed.length}</span>{" "}
            <span className="text-muted-foreground">de {categories.length}</span>
          </p>
        </div>
        {placed.length > 0 ? (
          <ul className="flex flex-1 basis-60 flex-wrap gap-2">
            {placed.map(({ id, position }) => {
              const { title, tone, icon: Icon } = categoryInfo[id];
              return (
                <li key={id} data-tone={tone} className="tone-tile flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium">
                  <Icon aria-hidden="true" className="size-4" />
                  {position}º em {title}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="flex-1 basis-60 text-sm text-muted-foreground">
            Você ainda não aparece em nenhum top {size}. Cada indicação, recarga e token usado conta.
          </p>
        )}
      </section>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {categories.map((category) => (
          <CategoryCard key={category.id} category={category} />
        ))}
      </div>
    </>
  );
}

export default function RankingPage() {
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Ranking">Os 7 melhores em cada categoria. Indique, recarregue e use as ferramentas para subir.</PageTitle>
      <Suspense fallback={<LoadingCard className="h-128" />}>
        <RankingSection />
      </Suspense>
    </div>
  );
}
