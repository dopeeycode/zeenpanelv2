"use client";

import { useState, type FormEvent } from "react";
import { CheckCheckIcon, CheckIcon, EraserIcon, type LucideIcon, PlusIcon, SearchIcon, UserCheckIcon, UsersIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { addPerson, removePerson, useRides } from "@/lib/rides";
import { cn, plainText } from "@/lib/utils";

/** Tela cheia para escolher quem vai na corrida. São só nomes, guardados neste navegador. */
export function PassengerPicker({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  const { people } = useRides();
  const [query, setQuery] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const [failed, setFailed] = useState(false);
  const shown = people.filter(
    ({ id, name }) => plainText(name).includes(plainText(query.trim())) && (!onlySelected || selected.includes(id)),
  );

  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("nome")).trim();
    if (!name) return;
    const saved = addPerson(name);
    setFailed(!saved);
    if (saved) form.reset();
  }

  const folder = (label: string, Icon: LucideIcon, count: number, value: boolean) => (
    <li className="flex-1">
      <Button
        variant={onlySelected === value ? "secondary" : "ghost"}
        aria-pressed={onlySelected === value}
        onClick={() => setOnlySelected(value)}
        className={cn("w-full justify-start rounded-lg", onlySelected !== value && "text-muted-foreground")}
      >
        <Icon data-icon="inline-start" aria-hidden="true" className={onlySelected === value ? "text-primary" : undefined} />
        {label}
        <span className="ml-auto text-xs tabular-nums">{count}</span>
      </Button>
    </li>
  );

  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" className="w-full rounded-lg" />}>
        <UsersIcon data-icon="inline-start" aria-hidden="true" />
        Selecionar passageiros
      </SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="inset-2 gap-0 overflow-hidden rounded-2xl border bg-card data-[side=bottom]:inset-x-2 data-[side=bottom]:bottom-2 data-[side=bottom]:h-auto sm:inset-6 sm:data-[side=bottom]:inset-x-6 sm:data-[side=bottom]:bottom-6"
      >
        <div className="flex flex-wrap items-center gap-3 p-4">
          <div className="mr-auto">
            <SheetDescription className="text-xs font-semibold">Passageiros da corrida</SheetDescription>
            <SheetTitle className="text-lg font-semibold">Selecionar passageiros</SheetTitle>
          </div>
          <span role="status" className="rounded-full bg-muted px-3 py-2 text-xs font-semibold">
            <span className="tabular-nums">{selected.length}</span> {selected.length === 1 ? "selecionado" : "selecionados"}
          </span>
          <SheetClose render={<Button />}>
            <CheckIcon data-icon="inline-start" aria-hidden="true" />
            Pronto
          </SheetClose>
          <SheetClose render={<Button variant="secondary" size="icon" aria-label="Fechar" />}>
            <XIcon aria-hidden="true" />
          </SheetClose>
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="bg-background p-3 md:w-60 md:shrink-0">
            <h3 className="px-2 pb-2 text-xs font-semibold text-muted-foreground">Pastas</h3>
            <ul className="flex gap-1 md:flex-col">
              {folder("Todos", UsersIcon, people.length, false)}
              {folder("Selecionados", UserCheckIcon, selected.length, true)}
            </ul>
          </div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            <div className="flex flex-wrap items-center gap-2">
              <InputGroup className="h-10 min-w-48 flex-1 rounded-full border-transparent bg-muted dark:bg-muted">
                <InputGroupAddon>
                  <SearchIcon aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  aria-label="Procurar por nome"
                  placeholder="Procurar por nome"
                  autoComplete="off"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </InputGroup>
              <Button
                variant="secondary"
                disabled={shown.length === 0}
                onClick={() => onChange([...new Set([...selected, ...shown.map(({ id }) => id)])])}
              >
                <CheckCheckIcon data-icon="inline-start" aria-hidden="true" />
                Marcar filtro
              </Button>
              <Button variant="secondary" disabled={selected.length === 0} onClick={() => onChange([])}>
                <EraserIcon data-icon="inline-start" aria-hidden="true" />
                Limpar
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Clique no nome para marcar ou desmarcar. &quot;Marcar filtro&quot; seleciona todos os nomes que aparecem.
            </p>
            <form onSubmit={add} className="flex max-w-md gap-2">
              <Input name="nome" aria-label="Nome do passageiro" placeholder="Nome do passageiro" maxLength={40} required autoComplete="off" className="h-10" />
              <Button type="submit" variant="secondary">
                <PlusIcon data-icon="inline-start" aria-hidden="true" />
                Adicionar
              </Button>
            </form>
            {failed ? (
              <p role="alert" className="text-xs text-destructive">
                O navegador não deixou salvar o nome.
              </p>
            ) : null}
            {shown.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {shown.map(({ id, name }) => {
                  const active = selected.includes(id);
                  return (
                    <li key={id} className="flex items-center gap-1">
                      <Button
                        variant={active ? "secondary" : "outline"}
                        aria-pressed={active}
                        onClick={() => toggle(id)}
                        className="h-12 min-w-0 flex-1 justify-start rounded-lg"
                      >
                        <span
                          aria-hidden="true"
                          className={cn("grid size-5 shrink-0 place-items-center rounded-md border border-input", active && "border-primary bg-primary text-primary-foreground")}
                        >
                          {active ? <CheckIcon className="size-3.5" /> : null}
                        </span>
                        <span className="truncate">{name}</span>
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remover ${name}`}
                        onClick={() => {
                          if (removePerson(id)) onChange(selected.filter((item) => item !== id));
                        }}
                      >
                        <XIcon aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {people.length === 0 ? "Adicione o primeiro nome para começar." : "Nenhum passageiro encontrado com esse filtro."}
              </p>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
