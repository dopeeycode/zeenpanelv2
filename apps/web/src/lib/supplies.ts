"use client";

import { createStored } from "@/lib/stored";

/** Só dados de identificação: chave de API, usuário e senha nunca são guardados no navegador. */
export type SupplyKey = {
  id: string;
  kind: string;
  provider: string;
  nickname: string;
  detail?: string;
  active: boolean;
};

export type IpQuality = "movel" | "normal" | "datacenter" | "desligado";

const store = createStored<{ keys: SupplyKey[]; ipQuality: IpQuality }>("zeenpanel:consumiveis:v2", {
  keys: [],
  ipQuality: "desligado",
});
export const useSupplies = store.use;

export function addKey(key: Omit<SupplyKey, "id" | "active">) {
  return store.write({ keys: [{ ...key, id: crypto.randomUUID(), active: true }, ...store.read().keys] });
}

export function removeKey(id: string) {
  return store.write({ keys: store.read().keys.filter((k) => k.id !== id) });
}

export function toggleKey(id: string) {
  return store.write({ keys: store.read().keys.map((k) => (k.id === id ? { ...k, active: !k.active } : k)) });
}

export const setIpQuality = (ipQuality: IpQuality) => store.write({ ipQuality });

export function keysForKind(keys: SupplyKey[], kind: string) {
  return keys.filter((k) => k.kind === kind);
}

export function countKeys(keys: SupplyKey[]) {
  return { registered: keys.length, usable: keys.filter((k) => k.active).length };
}
