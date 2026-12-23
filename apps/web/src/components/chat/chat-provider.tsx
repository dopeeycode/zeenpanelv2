"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { ChatWindow } from "@/components/chat/chat-window";
import { usePolling } from "@/components/chat/use-polling";
import { send } from "@/lib/send";
import type { Inbox, PersonCard } from "@/lib/types";

type ChatPerson = PersonCard & { accent: string };
type Chat = {
  inbox: Inbox | null;
  refreshInbox: () => Promise<void>;
  openChat: (person: ChatPerson) => void;
};
const ChatContext = createContext<Chat | null>(null);

export function useChat() {
  const chat = useContext(ChatContext);
  if (!chat) throw new Error("useChat precisa estar dentro de ChatProvider");
  return chat;
}

/** Guarda a caixa de mensagens e a conversa aberta. Fica no layout, então a janela continua ao trocar de página. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [current, setCurrent] = useState<{ person: ChatPerson; opened: number } | null>(null);

  const refreshInbox = useCallback(async () => {
    const result = await send<Inbox>("GET", "/messages/inbox");
    if (result.ok) setInbox(result.data);
  }, []);
  usePolling(refreshInbox, 15_000);

  // `opened` muda a cada clique para a janela sair do modo minimizado mesmo com a mesma pessoa.
  const openChat = useCallback(
    (person: ChatPerson) => setCurrent((now) => ({ person, opened: (now?.opened ?? 0) + 1 })),
    [],
  );
  const value = useMemo(() => ({ inbox, refreshInbox, openChat }), [inbox, refreshInbox, openChat]);

  return (
    <ChatContext value={value}>
      {children}
      {current ? (
        <ChatWindow key={current.person.username} person={current.person} opened={current.opened} onClose={() => setCurrent(null)} />
      ) : null}
    </ChatContext>
  );
}
