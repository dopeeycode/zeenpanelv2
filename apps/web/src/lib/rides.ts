"use client";

import { createStored } from "@/lib/stored";

export type Ride = {
  id: string;
  /** Embarque, paradas e destino, nessa ordem. */
  stops: string[];
  passengers: number;
  favorite: boolean;
  done: boolean;
  /** Quando foi marcada como feita. */
  doneAt?: number;
  /** Categoria e valor escolhidos na estimativa. */
  category?: string;
  price?: number;
  /** Corrida inventada, só para ver as telas cheias. */
  example?: boolean;
  trashed: boolean;
  folder: string | null;
  createdAt: number;
};
export type RideFolder = { id: string; name: string };
export type Person = { id: string; name: string };

/** Corridas, pastas e passageiros ficam só neste navegador. Nada é enviado à Uber. */
const store = createStored<{ rides: Ride[]; folders: RideFolder[]; people: Person[] }>("zeenpanel:corridas:v1", {
  rides: [],
  folders: [],
  people: [],
});
export const useRides = store.use;

export function addRide(stops: string[], passengers: number, category: string, price: number) {
  const ride: Ride = {
    id: crypto.randomUUID(),
    stops,
    passengers,
    category,
    price,
    favorite: false,
    done: false,
    trashed: false,
    folder: null,
    createdAt: Date.now(),
  };
  return store.write({ rides: [ride, ...store.read().rides] });
}

export const updateRide = (id: string, changes: Partial<Ride>) =>
  store.write({ rides: store.read().rides.map((ride) => (ride.id === id ? { ...ride, ...changes } : ride)) });

export const removeRide = (id: string) => store.write({ rides: store.read().rides.filter((ride) => ride.id !== id) });

export function addFolder(name: string) {
  const folder = { id: crypto.randomUUID(), name };
  return store.write({ folders: [...store.read().folders, folder] }) ? folder.id : null;
}

export const addPerson = (name: string) =>
  store.write({ people: [...store.read().people, { id: crypto.randomUUID(), name }] });
export const removePerson = (id: string) => store.write({ people: store.read().people.filter((person) => person.id !== id) });

/** As corridas da pasta não se perdem: voltam para "Sem pasta". */
export const removeFolder = (id: string) =>
  store.write({
    folders: store.read().folders.filter((folder) => folder.id !== id),
    rides: store.read().rides.map((ride) => (ride.folder === id ? { ...ride, folder: null } : ride)),
  });

const DAY_MS = 24 * 60 * 60 * 1000;
const examples = [
  { stops: ["Casa", "Escritório"], category: "UberX", price: 18.9, daysAgo: 0 },
  { stops: ["Escritório", "Restaurante"], category: "Comfort", price: 24.5, daysAgo: 0 },
  { stops: ["Casa", "Aeroporto"], category: "Black", price: 39.9, daysAgo: 2 },
  { stops: ["Academia", "Casa"], category: "UberX", price: 18.9, daysAgo: 4 },
  { stops: ["Casa", "Mercado"], category: "UberX", price: 18.9, daysAgo: 9 },
  { stops: ["Rodoviária", "Hotel"], category: "Comfort", price: 24.5, daysAgo: 15 },
  { stops: ["Hotel", "Centro"], category: "UberX", price: 18.9, daysAgo: 26 },
  { stops: ["Casa", "Teatro"], category: "Black", price: 39.9, daysAgo: 45 },
];

/** Corridas inventadas para ver as telas cheias. Ficam marcadas com `example` para poder tirar depois. */
export function addExampleRides() {
  const added = examples.map(({ daysAgo, ...ride }): Ride => {
    const at = Date.now() - daysAgo * DAY_MS;
    return { ...ride, id: crypto.randomUUID(), passengers: 1, favorite: false, done: true, doneAt: at, createdAt: at, trashed: false, folder: null, example: true };
  });
  return store.write({ rides: [...added, ...store.read().rides] });
}
export const removeExampleRides = () => store.write({ rides: store.read().rides.filter(({ example }) => !example) });
