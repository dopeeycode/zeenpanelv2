"use client";

import { BanIcon, MessageCircleIcon } from "lucide-react";
import { useChat } from "@/components/chat/chat-provider";
import { FriendButtons, VoteButtons } from "@/components/people/relation-buttons";
import { useRelation } from "@/components/people/use-relation";
import { Button } from "@/components/ui/button";
import type { PersonDetails } from "@/lib/types";

/** Ações do perfil de outra pessoa. */
export function PersonActions({ person, initial }: { person: PersonDetails["profile"]; initial: PersonDetails["relation"] }) {
  const state = useRelation(person.username, initial);
  const { openChat } = useChat();
  const { blocked } = state.relation;
  return (
    <section aria-label="Ações" className="flex flex-col gap-3 rounded-xl bg-card p-4">
      {blocked ? (
        <p className="text-sm text-muted-foreground">Você bloqueou esta pessoa. Ela não pode mandar mensagem nem pedir amizade.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => openChat(person)}>
            <MessageCircleIcon data-icon="inline-start" aria-hidden="true" />
            Mensagem
          </Button>
          <FriendButtons {...state} size="default" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {blocked ? null : <VoteButtons {...state} />}
        <Button variant="secondary" size="sm" onClick={() => state.act(blocked ? "DELETE" : "PUT", "block")}>
          <BanIcon data-icon="inline-start" aria-hidden="true" />
          {blocked ? "Desbloquear" : "Bloquear"}
        </Button>
      </div>
      {state.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
    </section>
  );
}
