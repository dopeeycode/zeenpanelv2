"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronUpIcon, InfoIcon, MinusIcon, SendHorizontalIcon, XIcon } from "lucide-react";
import { useChat } from "@/components/chat/chat-provider";
import { usePolling } from "@/components/chat/use-polling";
import { UserAvatar } from "@/components/panel/user-avatar";
import { OnlineDot } from "@/components/people/profile-banner";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button, buttonVariants } from "@/components/ui/button";
import { Message, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Textarea } from "@/components/ui/textarea";
import { formatWhen } from "@/lib/format";
import { send } from "@/lib/send";
import type { ChatMessage, InboxPerson, PersonCard } from "@/lib/types";

export function ChatWindow({
  person,
  opened,
  onClose,
}: {
  person: PersonCard & { accent: string };
  /** Muda quando a pessoa pede para abrir esta conversa de novo. */
  opened: number;
  onClose: () => void;
}) {
  const path = `/messages/with/${encodeURIComponent(person.username)}`;
  const { inbox, refreshInbox } = useChat();
  const [messages, setMessages] = useState<ChatMessage[]>();
  const [online, setOnline] = useState(false);
  const [minimizedAt, setMinimizedAt] = useState(0);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastRead = useRef<string>(undefined);
  /** Descarta uma consulta que começou antes de um envio terminar. */
  const version = useRef(0);
  const minimized = minimizedAt === opened;
  const unread = inbox?.conversations.find((item) => item.person.username === person.username)?.unread ?? 0;

  useEffect(() => {
    inputRef.current?.focus();
  }, [opened]);

  async function load() {
    const started = version.current;
    const result = await send<{ person: InboxPerson; messages: ChatMessage[] }>("GET", path);
    if (!result.ok) {
      if (!messages) setError(result.message);
      return;
    }
    setOnline(result.data.person.online);
    if (started !== version.current) return;
    setMessages(result.data.messages);
    const newest = result.data.messages.findLast((message) => !message.mine)?.id;
    if (newest && newest !== lastRead.current) {
      lastRead.current = newest;
      await send("PUT", `${path}/read`);
      await refreshInbox();
    }
  }
  usePolling(load, 3_000, !minimized);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (sending || !text.trim()) return;
    setSending(true);
    setError(undefined);
    const result = await send<{ message: ChatMessage }>("POST", path, { text });
    setSending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    version.current += 1;
    setMessages((now) => [...(now ?? []), result.data.message]);
    setText("");
    inputRef.current?.focus();
    void refreshInbox();
  }

  return (
    <section
      aria-label={`Conversa com ${person.name}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="chat-window fixed inset-x-0 bottom-0 z-40 flex flex-col overflow-hidden rounded-t-xl border bg-card sm:inset-x-auto sm:right-6 sm:w-96"
    >
      <header className="flex items-center gap-3 bg-popover p-3">
        <span className="relative">
          <UserAvatar user={person} className="size-9" />
          <OnlineDot online={online} className="absolute -right-0.5 -bottom-0.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{person.name}</h2>
          <p className="text-xs text-muted-foreground">{online ? "Online" : "Offline"}</p>
        </div>
        {minimized && unread > 0 ? (
          <Badge>
            {unread}
            <span className="sr-only"> não lidas</span>
          </Badge>
        ) : null}
        <div className="flex">
          <Link
            href={`/painel/perfil/${encodeURIComponent(person.username)}`}
            aria-label={`Ver perfil de ${person.name}`}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <InfoIcon aria-hidden="true" />
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={minimized ? "Abrir conversa" : "Minimizar conversa"}
            aria-expanded={!minimized}
            onClick={() => setMinimizedAt(minimized ? 0 : opened)}
          >
            {minimized ? <ChevronUpIcon aria-hidden="true" /> : <MinusIcon aria-hidden="true" />}
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Fechar conversa" onClick={onClose}>
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div hidden={minimized} className="h-[min(28rem,70dvh)] flex-col not-[[hidden]]:flex">
        <div className="min-h-0 flex-1">
          {messages?.length ? (
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <MessageScroller>
                <MessageScrollerViewport aria-label="Mensagens">
                  <MessageScrollerContent className="gap-3 p-4">
                    {messages.map((message) => (
                      <MessageScrollerItem key={message.id} messageId={message.id}>
                        <Message align={message.mine ? "end" : "start"}>
                          <MessageContent className="gap-1">
                            <span className="sr-only">{message.mine ? "Você:" : `${person.name}:`}</span>
                            <Bubble variant={message.mine ? "default" : "secondary"}>
                              <BubbleContent className="whitespace-pre-line">{message.text}</BubbleContent>
                            </Bubble>
                            <MessageFooter>{formatWhen(message.createdAt)}</MessageFooter>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    ))}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          ) : (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {messages ? "Nenhuma mensagem ainda. Diga oi 👋" : error ? null : "Carregando…"}
            </p>
          )}
        </div>
        {error ? <p role="alert" className="px-4 py-2 text-sm text-destructive">{error}</p> : null}
        <form onSubmit={submit} className="flex items-end gap-2 p-3">
          <Textarea
            ref={inputRef}
            aria-label={`Mensagem para ${person.name}`}
            placeholder="Escreva uma mensagem…"
            rows={1}
            maxLength={1000}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void submit();
            }}
            className="max-h-28 min-h-10 resize-none"
          />
          <Button type="submit" size="icon" aria-label="Enviar mensagem" disabled={!text.trim() || sending}>
            <SendHorizontalIcon aria-hidden="true" />
          </Button>
        </form>
      </div>
    </section>
  );
}
