"use client";

import { useState } from "react";
import Link from "next/link";
import { HistoryIcon, HouseIcon, ListIcon, MaximizeIcon } from "lucide-react";
import { FolderList, findView } from "@/components/rides/folder-list";
import { RideCard } from "@/components/rides/ride-card";
import { RidePlanner } from "@/components/rides/ride-planner";
import { RideSummary } from "@/components/rides/ride-summary";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { removeFolder, useRides } from "@/lib/rides";

export function RideDesk() {
  const { rides, folders } = useRides();
  const [selected, setSelected] = useState("todas");
  const [details, setDetails] = useState(true);
  const [newest, setNewest] = useState(true);
  const view = findView(selected, folders);
  const matching = rides.filter(view.match);
  const list = newest ? matching : matching.toReversed();

  function toggleFullscreen() {
    const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    change?.catch(() => {});
  }

  return (
    <div className="flex flex-1 flex-col gap-3">
      <RideSummary className="lg:hidden" />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-card p-3 sm:px-5 sm:py-4">
        <span data-tone="uber" aria-hidden="true" className="tone-solid grid size-11 shrink-0 place-items-center rounded-xl text-xs font-medium">
          Uber
        </span>
        <div>
          <p className="text-xs text-muted-foreground">Transporte</p>
          <h1 className="text-lg leading-tight font-semibold">Uber</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
          <Button variant={details ? "secondary" : "ghost"} aria-pressed={details} onClick={() => setDetails(!details)}>
            <ListIcon data-icon="inline-start" aria-hidden="true" />
            Detalhes
          </Button>
          <NativeSelect aria-label="Ordenar corridas" value={newest ? "novas" : "antigas"} onChange={(event) => setNewest(event.target.value === "novas")}>
            <NativeSelectOption value="novas">Mais novas</NativeSelectOption>
            <NativeSelectOption value="antigas">Mais antigas</NativeSelectOption>
          </NativeSelect>
          <Button size="icon" variant="ghost" aria-label="Ver corridas feitas" className="max-sm:hidden" onClick={() => setSelected("feitas")}>
            <HistoryIcon aria-hidden="true" />
          </Button>
          <Button size="icon" variant="ghost" aria-label="Tela cheia" className="max-sm:hidden" onClick={toggleFullscreen}>
            <MaximizeIcon aria-hidden="true" />
          </Button>
          <Link href="/painel/ferramentas" aria-label="Todas as ferramentas" className={buttonVariants({ size: "icon", variant: "ghost" })}>
            <HouseIcon aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid flex-1 content-start items-start gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[16rem_minmax(0,1fr)_24.5rem] xl:content-stretch">
        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 xl:col-start-3 xl:row-span-1">
          <RidePlanner />
        </div>
        <div className="lg:col-start-1 lg:row-start-1 xl:h-full">
          <FolderList rides={rides} folders={folders} selected={view.id} onSelect={setSelected} />
        </div>
        <section aria-labelledby="corridas" className="flex min-w-0 flex-col gap-3 lg:col-start-1 xl:col-start-2 xl:row-start-1">
          <div className={list.length > 0 ? "flex min-h-10 items-center justify-between gap-3 px-1" : "flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-card px-4"}>
            <h2 id="corridas" className={list.length > 0 ? "truncate font-semibold" : "sr-only"}>
              {view.name}
            </h2>
            {list.length === 0 ? (
              <p className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
                <span aria-hidden="true" data-tone="blue" className="tone-solid size-1.5 shrink-0 rounded-full" />
                {rides.length > 0 ? `Nenhuma corrida em "${view.name}".` : "Nenhuma corrida ainda. Estime uma viagem e salve na lista."}
              </p>
            ) : null}
            {folders.some(({ id }) => id === view.id) ? (
              <Button size="sm" variant="ghost" onClick={() => removeFolder(view.id)}>
                Excluir pasta
              </Button>
            ) : null}
          </div>
          {list.length > 0 ? (
            <ul className="grid gap-3 2xl:grid-cols-2">
              {list.map((ride) => (
                <RideCard key={ride.id} ride={ride} folders={folders} details={details} />
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>
  );
}
