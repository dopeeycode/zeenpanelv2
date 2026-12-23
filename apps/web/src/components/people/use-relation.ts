"use client";

import { useState } from "react";
import { send } from "@/lib/send";
import type { Relation } from "@/lib/types";

/** Amizade, avaliação e bloqueio com uma pessoa. A tela mostra o que a API confirmou. */
export function useRelation(username: string, initial: Relation) {
  const [relation, setRelation] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function act(method: "PUT" | "DELETE", action: "friendship" | "vote" | "block", data?: object) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    const result = await send<{ relation: Relation }>(method, `/profiles/${encodeURIComponent(username)}/${action}`, data);
    setPending(false);
    if (result.ok) setRelation(result.data.relation);
    else setError(result.message ?? "Não foi possível salvar. Tente de novo.");
  }
  return { relation, pending, error, act };
}
export type RelationState = ReturnType<typeof useRelation>;
