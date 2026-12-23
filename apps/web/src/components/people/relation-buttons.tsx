"use client";

import { ThumbsDownIcon, ThumbsUpIcon, UserCheckIcon, UserMinusIcon, UserPlusIcon, UserXIcon } from "lucide-react";
import type { RelationState } from "@/components/people/use-relation";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

export function VoteButtons({ relation, act }: RelationState) {
  const { likes, dislikes, mine } = relation.votes;
  const vote = (value: 1 | -1) => act("PUT", "vote", { value: mine === value ? 0 : value });
  return (
    <div role="group" aria-label="Avaliação" className="flex rounded-full bg-muted">
      <Button variant="ghost" size="sm" aria-pressed={mine === 1} className="text-success aria-pressed:bg-accent" onClick={() => vote(1)}>
        <ThumbsUpIcon data-icon="inline-start" aria-hidden="true" />
        <span className="sr-only">Gostei, </span>
        {formatNumber(likes)}
      </Button>
      <Button variant="ghost" size="sm" aria-pressed={mine === -1} className="text-destructive aria-pressed:bg-accent" onClick={() => vote(-1)}>
        <ThumbsDownIcon data-icon="inline-start" aria-hidden="true" />
        <span className="sr-only">Não gostei, </span>
        {formatNumber(dislikes)}
      </Button>
    </div>
  );
}

export function FriendButtons({ relation, act, size = "sm" }: RelationState & { size?: "sm" | "default" }) {
  const add = () => act("PUT", "friendship");
  const remove = () => act("DELETE", "friendship");
  switch (relation.friendship) {
    case "none":
      return (
        <Button variant="secondary" size={size} onClick={add}>
          <UserPlusIcon data-icon="inline-start" aria-hidden="true" />
          Adicionar amigo
        </Button>
      );
    case "sent":
      return (
        <Button variant="secondary" size={size} onClick={remove}>
          <UserXIcon data-icon="inline-start" aria-hidden="true" />
          Cancelar pedido
        </Button>
      );
    case "received":
      return (
        <>
          <Button variant="secondary" size={size} onClick={add}>
            <UserCheckIcon data-icon="inline-start" aria-hidden="true" />
            Aceitar pedido
          </Button>
          <Button variant="ghost" size={size} onClick={remove}>
            Recusar
          </Button>
        </>
      );
    case "friends":
      return (
        <Button variant="secondary" size={size} onClick={remove}>
          <UserMinusIcon data-icon="inline-start" aria-hidden="true" />
          Desfazer amizade
        </Button>
      );
  }
}
