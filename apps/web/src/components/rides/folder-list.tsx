"use client";

import { useState, type FormEvent } from "react";
import { BotIcon, CarIcon, CheckIcon, FolderIcon, InboxIcon, type LucideIcon, PlusIcon, StarIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { addFolder, type Ride, type RideFolder } from "@/lib/rides";
import { cn } from "@/lib/utils";

type View = { id: string; name: string; icon: LucideIcon; tone: string; match: (ride: Ride) => boolean };

const fixed: View[] = [
  { id: "todas", name: "Todas", icon: CarIcon, tone: "cyan", match: (ride) => !ride.trashed },
  { id: "sem-pasta", name: "Sem pasta", icon: InboxIcon, tone: "blue", match: (ride) => !ride.trashed && !ride.folder },
  { id: "favoritas", name: "Favoritas", icon: StarIcon, tone: "yellow", match: (ride) => !ride.trashed && ride.favorite },
  { id: "feitas", name: "Feitas", icon: CheckIcon, tone: "violet", match: (ride) => !ride.trashed && ride.done },
];
const trash: View = { id: "lixeira", name: "Lixeira", icon: Trash2Icon, tone: "pink", match: (ride) => ride.trashed };

const custom = ({ id, name }: RideFolder): View => ({
  id,
  name,
  icon: FolderIcon,
  tone: "orange",
  match: (ride) => !ride.trashed && ride.folder === id,
});

/** A pasta escolhida; se ela foi excluída, volta para "Todas". */
export const findView = (id: string, folders: RideFolder[]) =>
  [...fixed, ...folders.map(custom), trash].find((view) => view.id === id) ?? fixed[0]!;

export function FolderList({ rides, folders, selected, onSelect }: {
  rides: Ride[];
  folders: RideFolder[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("pasta")).trim();
    if (!name) return;
    const id = addFolder(name);
    setFailed(!id);
    if (!id) return;
    setAdding(false);
    onSelect(id);
  }

  const item = (view: View) => (
    <li key={view.id}>
      <Button
        variant={view.id === selected ? "secondary" : "ghost"}
        aria-pressed={view.id === selected}
        onClick={() => onSelect(view.id)}
        className={cn("h-11 w-full justify-start gap-3 rounded-lg px-2", view.id !== selected && "text-muted-foreground")}
      >
        <span data-tone={view.tone} className="tone-solid grid size-6 shrink-0 place-items-center rounded-full">
          <view.icon aria-hidden="true" className="size-3.5" />
        </span>
        <span className="truncate">{view.name}</span>
        <span className="ml-auto pr-1 text-xs tabular-nums">{rides.filter(view.match).length}</span>
      </Button>
    </li>
  );

  return (
    <section aria-labelledby="pastas" className="flex flex-col gap-2 rounded-2xl bg-card p-3 xl:h-full">
      <h2 id="pastas" className="px-2 pt-1 text-xs font-semibold text-muted-foreground">
        Pastas
      </h2>
      <ul className="flex flex-col gap-1">{[...fixed, ...folders.map(custom)].map(item)}</ul>
      <Separator />
      {adding ? (
        <form onSubmit={create} className="flex flex-col gap-2">
          <Input name="pasta" aria-label="Nome da pasta" placeholder="Nome da pasta" maxLength={30} required autoFocus autoComplete="off" />
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              Criar pasta
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancelar
            </Button>
          </div>
          {failed ? (
            <p role="alert" className="text-xs text-destructive">
              O navegador não deixou salvar a pasta.
            </p>
          ) : null}
        </form>
      ) : (
        <Button variant="ghost" className="justify-start rounded-lg px-3" onClick={() => setAdding(true)}>
          <PlusIcon data-icon="inline-start" aria-hidden="true" />
          Nova pasta
        </Button>
      )}
      <div className="mt-auto flex flex-col gap-2">
        <h3 className="flex items-center gap-2 px-2 text-xs font-semibold text-muted-foreground">
          <BotIcon aria-hidden="true" className="size-4" />
          Automáticas
        </h3>
        <Separator />
        <ul>{item(trash)}</ul>
      </div>
    </section>
  );
}
