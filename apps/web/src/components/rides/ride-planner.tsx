"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowUpDownIcon, CreditCardIcon, PlusIcon, RotateCcwIcon, UsersIcon, XIcon } from "lucide-react";
import { PassengerPicker } from "@/components/rides/passenger-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addRide } from "@/lib/rides";
import { cn } from "@/lib/utils";

type Draft = { id: number; stops: string[]; people: string[]; option: number; estimated: boolean; missing: boolean; notice?: string };
const MAX_STOPS = 5;
const emptyDraft = (id: number): Draft => ({ id, stops: ["", ""], people: [], option: 0, estimated: false, missing: false });

/** Valores fixos, só para mostrar o desenho. Não vêm da Uber nem dependem do trajeto. */
const examples = [
  { name: "UberX", price: 18.9 },
  { name: "Comfort", price: 24.5 },
  { name: "Black", price: 39.9 },
];

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function RidePlanner() {
  const [drafts, setDrafts] = useState([emptyDraft(1)]);
  const [current, setCurrent] = useState(1);
  const formRef = useRef<HTMLFormElement>(null);
  const draft = drafts.find(({ id }) => id === current) ?? drafts[0]!;

  const change = (changes: Partial<Draft>) =>
    setDrafts((all) => all.map((item) => (item.id === draft.id ? { ...item, notice: undefined, ...changes } : item)));
  // Mudou o trajeto: a estimativa anterior deixa de valer.
  const setStops = (stops: string[]) => change({ stops, estimated: false, missing: false });

  function openTab() {
    const id = Math.max(...drafts.map((item) => item.id)) + 1;
    setDrafts([...drafts, emptyDraft(id)]);
    setCurrent(id);
  }
  function closeTab(id: number) {
    const rest = drafts.filter((item) => item.id !== id);
    setDrafts(rest);
    if (id === draft.id) setCurrent(rest.at(-1)!.id);
  }
  function estimate(event: FormEvent) {
    event.preventDefault();
    const empty = draft.stops.findIndex((stop) => !stop.trim());
    if (empty === -1) return change({ estimated: true, missing: false });
    change({ missing: true, estimated: false });
    formRef.current?.querySelectorAll<HTMLInputElement>("input")[empty]?.focus();
  }
  function save() {
    const { name, price } = examples[draft.option]!;
    const saved = addRide(draft.stops.map((stop) => stop.trim()), Math.max(1, draft.people.length), name, price);
    change(saved ? { ...emptyDraft(draft.id), notice: "Corrida salva na lista." } : { notice: "O navegador não deixou salvar a corrida." });
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Abas" className="flex flex-wrap items-center gap-2">
        {drafts.map(({ id }) => (
          <span key={id} className="flex items-center">
            <Button
              variant={id === draft.id ? "secondary" : "ghost"}
              aria-pressed={id === draft.id}
              onClick={() => setCurrent(id)}
              className={cn(id !== draft.id && "text-muted-foreground")}
            >
              Aba {id}
            </Button>
            {drafts.length > 1 ? (
              <Button size="icon-xs" variant="ghost" aria-label={`Fechar aba ${id}`} onClick={() => closeTab(id)}>
                <XIcon aria-hidden="true" />
              </Button>
            ) : null}
          </span>
        ))}
        {drafts.length < 5 ? (
          <Button size="icon" variant="secondary" aria-label="Nova aba" onClick={openTab}>
            <PlusIcon aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <form ref={formRef} onSubmit={estimate} noValidate aria-labelledby="planejar" className="flex flex-col gap-4 rounded-2xl bg-card p-5">
        <div className="flex items-center justify-between">
          <h2 id="planejar" className="text-lg font-semibold">
            Estimar corrida
          </h2>
          <Button size="icon" variant="ghost" aria-label="Limpar esta aba" onClick={() => change(emptyDraft(draft.id))}>
            <RotateCcwIcon aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-col gap-3 rounded-xl bg-background p-3">
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary">
              <UsersIcon aria-hidden="true" className="size-4" />
            </span>
            <h3 className="text-sm font-semibold">Passageiros da corrida</h3>
            <span className="ml-auto text-sm font-semibold tabular-nums">{draft.people.length}</span>
          </div>
          <PassengerPicker selected={draft.people} onChange={(people) => change({ people })} />
        </div>

        <div className="flex items-center gap-2 rounded-xl bg-muted p-2">
          <ol className="flex min-w-0 flex-1 flex-col gap-1">
            {draft.stops.map((stop, index) => {
              const last = index === draft.stops.length - 1;
              const label = index === 0 ? "Endereço de embarque" : last ? "Destino" : `Parada ${index}`;
              const invalid = draft.missing && !stop.trim();
              return (
                <li key={index} className="flex items-center gap-2">
                  <span aria-hidden="true" className={cn("ml-2 size-2.5 shrink-0 bg-foreground", !last && "rounded-full")} />
                  <Input
                    aria-label={label}
                    placeholder={label}
                    autoComplete="off"
                    maxLength={120}
                    value={stop}
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? "falta-endereco" : undefined}
                    onChange={(event) => setStops(draft.stops.with(index, event.target.value))}
                    className="h-11 border-transparent bg-transparent px-2 dark:bg-transparent"
                  />
                  {index > 0 && !last ? (
                    <Button size="icon-sm" variant="ghost" aria-label={`Remover parada ${index}`} onClick={() => setStops(draft.stops.toSpliced(index, 1))}>
                      <XIcon aria-hidden="true" />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <Button size="icon" variant="secondary" aria-label="Inverter trajeto" onClick={() => setStops(draft.stops.toReversed())}>
            <ArrowUpDownIcon aria-hidden="true" />
          </Button>
        </div>
        {draft.missing ? (
          <p id="falta-endereco" role="alert" className="text-sm text-destructive">
            Preencha todos os endereços.
          </p>
        ) : null}
        {draft.stops.length < MAX_STOPS ? (
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setStops(draft.stops.toSpliced(-1, 0, ""))}>
            <PlusIcon data-icon="inline-start" aria-hidden="true" />
            Nova parada
          </Button>
        ) : null}

        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <CreditCardIcon aria-hidden="true" className="size-4 shrink-0" />
          O pagamento é feito no app da Uber
        </p>

        <Button type="submit" size="lg" variant={draft.estimated ? "secondary" : "default"} className="w-full rounded-lg">
          Estimar a viagem
        </Button>

        <div role="status" className="flex flex-col gap-3 empty:hidden">
          {draft.estimated ? (
            <>
              <ul className="flex flex-col gap-1">
                {examples.map(({ name, price }, index) => (
                  <li key={name}>
                    <Button
                      variant={index === draft.option ? "secondary" : "ghost"}
                      aria-pressed={index === draft.option}
                      onClick={() => change({ option: index })}
                      className="w-full justify-between rounded-lg"
                    >
                      {name}
                      <span className="tabular-nums">{money.format(price)}</span>
                    </Button>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Valores de exemplo. Esta tela ainda não consulta a Uber.</p>
            </>
          ) : null}
          {draft.notice ? <p className="text-sm text-muted-foreground">{draft.notice}</p> : null}
        </div>
        {draft.estimated ? (
          <Button size="lg" className="w-full rounded-lg" onClick={save}>
            Salvar na lista
          </Button>
        ) : null}
      </form>
    </div>
  );
}
