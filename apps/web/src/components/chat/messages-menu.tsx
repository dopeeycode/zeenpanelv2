"use client";

import { useState, type ReactNode } from "react";
import { MessageCircleIcon } from "lucide-react";
import { useChat } from "@/components/chat/chat-provider";
import { UserAvatar } from "@/components/panel/user-avatar";
import { OnlineDot } from "@/components/people/profile-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { formatWhen } from "@/lib/format";
import { send } from "@/lib/send";
import type { InboxPerson } from "@/lib/types";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="px-2 pb-1 text-xs text-muted-foreground">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function Face({ person }: { person: InboxPerson }) {
  return (
    <span className="relative shrink-0">
      <UserAvatar user={person} className="size-9" />
      <OnlineDot online={person.online} className="absolute -right-0.5 -bottom-0.5" />
      <span className="sr-only">{person.online ? "Online" : "Offline"}</span>
    </span>
  );
}
const rowStyle = "flex w-full items-center gap-3 rounded-lg p-2 text-left outline-ring hover:bg-accent focus-visible:outline-3";

export function MessagesMenu() {
  const { inbox, refreshInbox, openChat } = useChat();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const { conversations = [], friends = [], requests = [] } = inbox ?? {};
  const news = conversations.reduce((total, { unread }) => total + unread, 0) + requests.length;
  const talking = new Set(conversations.map(({ person }) => person.username));
  const quietFriends = friends.filter(({ username }) => !talking.has(username));

  const start = (person: InboxPerson) => {
    setOpen(false);
    openChat(person);
  };
  async function answer(person: InboxPerson, method: "PUT" | "DELETE") {
    const result = await send(method, `/profiles/${encodeURIComponent(person.username)}/friendship`);
    setError(result.ok ? undefined : (result.message ?? "Não foi possível responder. Tente de novo."));
    await refreshInbox();
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void refreshInbox();
      }}
    >
      <PopoverTrigger
        render={<Button variant="ghost" size="icon" className="relative" aria-label={news > 0 ? `Mensagens, ${news} ${news === 1 ? "novidade" : "novidades"}` : "Mensagens"} />}
      >
        <MessageCircleIcon aria-hidden="true" />
        {news > 0 ? <Badge className="absolute -top-0.5 -right-0.5 min-w-5 px-1 tabular-nums">{news > 99 ? "99+" : news}</Badge> : null}
      </PopoverTrigger>
      {/* O foco vai para a conversa que abriu, não de volta ao botão. */}
      <PopoverContent align="end" className="max-h-(--available-height) w-80 overflow-y-auto" finalFocus={() => !document.querySelector(".chat-window")}>
        <PopoverTitle className="px-2 pt-1">Mensagens</PopoverTitle>
        {error ? <p role="alert" className="px-2 text-destructive">{error}</p> : null}
        {requests.length > 0 ? (
          <Group title="Pedidos de amizade">
            {requests.map((person) => (
              <li key={person.username} className="flex items-center gap-3 p-2">
                <Face person={person} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{person.name}</p>
                  <div className="mt-1 flex gap-1">
                    <Button size="sm" onClick={() => answer(person, "PUT")} aria-label={`Aceitar pedido de ${person.name}`}>
                      Aceitar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => answer(person, "DELETE")} aria-label={`Recusar pedido de ${person.name}`}>
                      Recusar
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </Group>
        ) : null}
        {conversations.length > 0 ? (
          <Group title="Conversas">
            {conversations.map(({ person, last, unread }) => (
              <li key={person.username}>
                <button type="button" className={rowStyle} onClick={() => start(person)}>
                  <Face person={person} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-medium">{person.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatWhen(last.createdAt)}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {last.mine ? "Você: " : ""}
                      {last.text}
                    </span>
                  </span>
                  {unread > 0 ? (
                    <Badge>
                      {unread}
                      <span className="sr-only"> não lidas</span>
                    </Badge>
                  ) : null}
                </button>
              </li>
            ))}
          </Group>
        ) : null}
        {quietFriends.length > 0 ? (
          <Group title="Amigos">
            {quietFriends.map((person) => (
              <li key={person.username}>
                <button type="button" className={rowStyle} onClick={() => start(person)}>
                  <Face person={person} />
                  <span className="truncate font-medium">{person.name}</span>
                </button>
              </li>
            ))}
          </Group>
        ) : null}
        {conversations.length + friends.length + requests.length === 0 ? (
          <p className="px-2 pb-2 text-muted-foreground">
            {inbox ? "Nenhuma conversa ainda. Abra o perfil de alguém e clique em Mensagem." : "Carregando…"}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
