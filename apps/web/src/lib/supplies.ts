"use client";

import { createStored } from "@/lib/stored";

export type SupplyKey = {
  id: string;
  kind: string;
  provider: string;
  nickname: string;
  active: boolean;
  valid: boolean;
};

const store = createStored<{ keys: SupplyKey[] }>("zeenpanel:consumiveis:v2", { keys: [] });
export const useSupplyKeys = store.use;

export function addKey(kind: string, provider: string, nickname: string) {
  const key: SupplyKey = { id: crypto.randomUUID(), kind, provider, nickname, active: true, valid: true };
  return store.write({ keys: [key, ...store.read().keys] });
}

export function removeKey(id: string) {
  return store.write({ keys: store.read().keys.filter((k) => k.id !== id) });
}

export function toggleKey(id: string) {
  return store.write({ keys: store.read().keys.map((k) => (k.id === id ? { ...k, active: !k.active } : k)) });
}

export function keysForKind(keys: SupplyKey[], kind: string) {
  return keys.filter((k) => k.kind === kind);
}

export function countKeys(keys: SupplyKey[]) {
  const usable = keys.filter((k) => k.active && k.valid).length;
  return { registered: keys.length, usable };
}
