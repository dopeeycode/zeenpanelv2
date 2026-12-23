import { randomUUID } from "node:crypto";

export type Friendship = "none" | "sent" | "received" | "friends";
export type Vote = 1 | 0 | -1;
export type Message = { id: string; from: string; to: string; text: string; createdAt: string };

/** Relações e conversas entre contas, sempre pelo id de cada uma. */
export interface SocialStore {
  friendship(me: string, other: string): Promise<Friendship>;
  /** Pede amizade. Se a outra pessoa já tinha pedido, os dois viram amigos. */
  befriend(me: string, other: string): Promise<void>;
  /** Desfaz a amizade, cancela o pedido enviado ou recusa o recebido. */
  unfriend(me: string, other: string): Promise<void>;
  listFriends(me: string): Promise<string[]>;
  listRequests(me: string): Promise<string[]>;
  vote(me: string, other: string, value: Vote): Promise<void>;
  votes(me: string, other: string): Promise<{ likes: number; dislikes: number; mine: Vote }>;
  /** Bloquear também desfaz a amizade e os pedidos entre os dois. */
  block(me: string, other: string): Promise<void>;
  unblock(me: string, other: string): Promise<void>;
  hasBlocked(me: string, other: string): Promise<boolean>;
  sendMessage(from: string, to: string, text: string, createdAt?: string): Promise<Message>;
  /** Da mais antiga à mais nova, até `limit`. */
  listMessages(me: string, other: string, limit: number): Promise<Message[]>;
  /** Marca como lido tudo que `other` mandou até agora. */
  markRead(me: string, other: string): Promise<void>;
  /** Uma por pessoa, da mais recente à mais antiga. */
  listConversations(me: string): Promise<{ other: string; last: Message; unread: number }[]>;
}

const pair = (a: string, b: string) => `${a}>${b}`;

/** Provisório: tudo se perde quando a API reinicia. */
export function createMemorySocialStore(): SocialStore {
  const requests = new Map<string, { from: string; to: string }>();
  const blocks = new Set<string>();
  const votes = new Map<string, Map<string, Vote>>();
  const threads = new Map<string, Message[]>();
  /** Quantas mensagens da conversa cada pessoa já viu. */
  const seen = new Map<string, number>();

  const threadKey = (a: string, b: string) => [a, b].sort().join(":");
  const thread = (a: string, b: string) => threads.get(threadKey(a, b)) ?? [];
  const markRead = (me: string, other: string) => void seen.set(pair(me, other), thread(me, other).length);
  const unfriend = (me: string, other: string) => {
    requests.delete(pair(me, other));
    requests.delete(pair(other, me));
  };
  const friendship = (me: string, other: string): Friendship => {
    const sent = requests.has(pair(me, other));
    const received = requests.has(pair(other, me));
    if (sent && received) return "friends";
    return sent ? "sent" : received ? "received" : "none";
  };
  const received = (me: string, state: Friendship) =>
    [...requests.values()]
      .filter(({ from, to }) => to === me && friendship(me, from) === state)
      .map(({ from }) => from)
      .reverse();

  return {
    friendship: async (me, other) => friendship(me, other),
    befriend: async (me, other) => void requests.set(pair(me, other), { from: me, to: other }),
    unfriend: async (me, other) => unfriend(me, other),
    listFriends: async (me) => received(me, "friends"),
    listRequests: async (me) => received(me, "received"),
    async vote(me, other, value) {
      const received = votes.get(other) ?? new Map<string, Vote>();
      votes.set(other, received);
      if (value === 0) received.delete(me);
      else received.set(me, value);
    },
    async votes(me, other) {
      const received = votes.get(other) ?? new Map<string, Vote>();
      const values = [...received.values()];
      return {
        likes: values.filter((value) => value === 1).length,
        dislikes: values.filter((value) => value === -1).length,
        mine: received.get(me) ?? 0,
      };
    },
    async block(me, other) {
      blocks.add(pair(me, other));
      unfriend(me, other);
    },
    unblock: async (me, other) => void blocks.delete(pair(me, other)),
    hasBlocked: async (me, other) => blocks.has(pair(me, other)),
    async sendMessage(from, to, text, createdAt = new Date().toISOString()) {
      const message = { id: randomUUID(), from, to, text, createdAt };
      const key = threadKey(from, to);
      const messages = threads.get(key) ?? [];
      threads.set(key, messages);
      messages.push(message);
      return message;
    },
    listMessages: async (me, other, limit) => thread(me, other).slice(-limit),
    markRead: async (me, other) => markRead(me, other),
    async listConversations(me) {
      return [...threads.values()]
        .flatMap((messages) => {
          const last = messages.at(-1);
          if (!last || (last.from !== me && last.to !== me)) return [];
          const other = last.from === me ? last.to : last.from;
          const unread = messages.slice(seen.get(pair(me, other)) ?? 0).filter(({ to }) => to === me).length;
          return [{ other, last, unread }];
        })
        .sort((a, b) => b.last.createdAt.localeCompare(a.last.createdAt));
    },
  };
}
