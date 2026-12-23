"use client";

import { CheckIcon, RotateCcwIcon, StarIcon, Trash2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { formatSince } from "@/lib/format";
import { removeRide, updateRide, type Ride, type RideFolder } from "@/lib/rides";
import { cn } from "@/lib/utils";

export function RideCard({ ride, folders, details }: { ride: Ride; folders: RideFolder[]; details: boolean }) {
  const route = `${ride.stops[0]} até ${ride.stops.at(-1)}`;
  const middle = ride.stops.slice(1, -1);
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold break-words">{ride.stops[0]}</p>
          <p className="text-sm break-words text-muted-foreground">até {ride.stops.at(-1)}</p>
        </div>
        {ride.trashed ? null : (
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Favoritar ${route}`}
            aria-pressed={ride.favorite}
            onClick={() => updateRide(ride.id, { favorite: !ride.favorite })}
          >
            <StarIcon aria-hidden="true" className={cn(ride.favorite && "fill-gold text-gold")} />
          </Button>
        )}
      </div>
      {details ? (
        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          {middle.length > 0 ? <p className="break-words">Paradas: {middle.join("; ")}</p> : null}
          <p className="flex flex-wrap items-center gap-2">
            <span>{ride.passengers === 1 ? "1 passageiro" : `${ride.passengers} passageiros`}</span>
            {ride.category ? <span>{ride.category}</span> : null}
            <span>Salva {formatSince(ride.createdAt)}</span>
            {ride.done ? <Badge variant="secondary">Feita</Badge> : null}
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {ride.trashed ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => updateRide(ride.id, { trashed: false })}>
              <RotateCcwIcon data-icon="inline-start" aria-hidden="true" />
              Restaurar
            </Button>
            <Button size="sm" variant="destructive" onClick={() => removeRide(ride.id)}>
              Excluir para sempre
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="secondary" onClick={() => updateRide(ride.id, { done: !ride.done, doneAt: ride.done ? undefined : Date.now() })}>
              {ride.done ? <RotateCcwIcon data-icon="inline-start" aria-hidden="true" /> : <CheckIcon data-icon="inline-start" aria-hidden="true" />}
              {ride.done ? "Desmarcar" : "Marcar como feita"}
            </Button>
            {folders.length > 0 ? (
              <NativeSelect
                size="sm"
                aria-label={`Pasta de ${route}`}
                value={ride.folder ?? ""}
                onChange={(event) => updateRide(ride.id, { folder: event.target.value || null })}
              >
                <NativeSelectOption value="">Sem pasta</NativeSelectOption>
                {folders.map(({ id, name }) => (
                  <NativeSelectOption key={id} value={id}>
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
            <Button
              size="icon-sm"
              variant="ghost"
              className="ml-auto"
              aria-label={`Mover ${route} para a lixeira`}
              onClick={() => updateRide(ride.id, { trashed: true })}
            >
              <Trash2Icon aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
