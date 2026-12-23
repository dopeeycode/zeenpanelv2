import { Hono } from "hono";
import { z } from "zod";
import { publicProfile, type SessionEnv } from "./account-routes.js";
import { fail, invalid } from "./errors.js";
import { createRateLimiter } from "./rate-limit.js";
import { card, levelFor, RANKING_SIZE } from "./referral-routes.js";
import type { Message } from "./social-store.js";
import { rankingCategories, type Store, type User } from "./store.js";

const MESSAGE_LIMIT = 200;
const ONLINE_MS = 60_000;

const voteSchema = z.object({ value: z.union([z.literal(1), z.literal(0), z.literal(-1)]) });
const messageSchema = z.object({
  text: z.string().trim().min(1, "Escreva uma mensagem.").max(1000, "Use até 1.000 caracteres."),
});

// O mês vira à meia-noite de Brasília.
const monthOf = new Intl.DateTimeFormat("pt-BR", { month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

/** Perfil completo, amizade, avaliação, bloqueio e mensagens. A sessão é conferida em app.ts. */
export function socialRoutes(store: Store) {
  const app = new Hono<SessionEnv>();
  const { social } = store;
  const messageLimiter = createRateLimiter(20, 60_000);
  const lastSeen = new Map<string, number>();

  // Quem está com o painel aberto consulta as mensagens de tempos em tempos.
  app.use("/messages/*", async (c, next) => {
    lastSeen.set(c.var.user.id, Date.now());
    await next();
  });
  const isOnline = (user: User) => Date.now() - (lastSeen.get(user.id) ?? 0) < ONLINE_MS;
  const person = (user: User) => ({ ...card(user), accent: user.accent, online: isOnline(user) });
  const find = (username: string) => store.findUserByUsername(username.toLowerCase());
  const people = async (ids: string[]) =>
    (await Promise.all(ids.map((id) => store.findUserById(id)))).filter((user) => user !== undefined).map(person);
  const mine = (me: User, { id, from, text, createdAt }: Message) => ({ id, text, createdAt, mine: from === me.id });
  const anyBlock = async (a: User, b: User) =>
    (await Promise.all([social.hasBlocked(a.id, b.id), social.hasBlocked(b.id, a.id)])).some(Boolean);

  const relation = async (me: User, other: User) => {
    const [friendship, votes, blocked] = await Promise.all([
      social.friendship(me.id, other.id),
      social.votes(me.id, other.id),
      social.hasBlocked(me.id, other.id),
    ]);
    return { self: me.id === other.id, friendship, votes, blocked };
  };

  app.get("/profiles/:username", async (c) => {
    const user = await find(c.req.param("username"));
    if (!user) return fail(c, 404, "not_found", "Perfil não encontrado.");
    const [referred, rankings, link] = await Promise.all([
      store.listReferred(user.id),
      Promise.all(rankingCategories.map((category) => store.rank(category))),
      relation(c.var.user, user),
    ]);
    const month = monthOf.format(new Date());
    return c.json({
      profile: publicProfile(user),
      online: isOnline(user),
      stats: {
        referrals: referred.length,
        level: levelFor(referred.length).number,
        rechargedThisMonth: user.recharges
          .filter(({ createdAt }) => monthOf.format(new Date(createdAt)) === month)
          .reduce((total, { tokens }) => total + tokens, 0),
        podiums: rankings.filter((ranking) => ranking.slice(0, RANKING_SIZE).some((entry) => entry.user.id === user.id)).length,
      },
      relation: link,
    });
  });

  app.put("/profiles/:username/friendship", async (c) => {
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    if (other.id === c.var.user.id) return fail(c, 400, "self", "Este perfil é seu.");
    if (await anyBlock(c.var.user, other)) return fail(c, 403, "blocked", "Não é possível adicionar esta pessoa.");
    await social.befriend(c.var.user.id, other.id);
    return c.json({ relation: await relation(c.var.user, other) });
  });

  app.delete("/profiles/:username/friendship", async (c) => {
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    await social.unfriend(c.var.user.id, other.id);
    return c.json({ relation: await relation(c.var.user, other) });
  });

  app.put("/profiles/:username/vote", async (c) => {
    const body = voteSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalid(c, body.error);
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    if (other.id === c.var.user.id) return fail(c, 400, "self", "Você não pode avaliar o próprio perfil.");
    if (await anyBlock(c.var.user, other)) return fail(c, 403, "blocked", "Não é possível avaliar esta pessoa.");
    await social.vote(c.var.user.id, other.id, body.data.value);
    return c.json({ relation: await relation(c.var.user, other) });
  });

  app.put("/profiles/:username/block", async (c) => {
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    if (other.id === c.var.user.id) return fail(c, 400, "self", "Este perfil é seu.");
    await social.block(c.var.user.id, other.id);
    return c.json({ relation: await relation(c.var.user, other) });
  });

  app.delete("/profiles/:username/block", async (c) => {
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    await social.unblock(c.var.user.id, other.id);
    return c.json({ relation: await relation(c.var.user, other) });
  });

  app.get("/messages/inbox", async (c) => {
    const me = c.var.user;
    const [list, friends, requests] = await Promise.all([
      social.listConversations(me.id),
      social.listFriends(me.id).then(people),
      social.listRequests(me.id).then(people),
    ]);
    const conversations = await Promise.all(
      list.map(async ({ other, last, unread }) => {
        const user = await store.findUserById(other);
        // Quem a pessoa bloqueou some da lista e deixa de avisar.
        if (!user || (await social.hasBlocked(me.id, other))) return null;
        return { person: person(user), last: mine(me, last), unread };
      }),
    );
    return c.json({ conversations: conversations.filter((item) => item !== null), friends, requests });
  });

  app.get("/messages/with/:username", async (c) => {
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    const messages = await social.listMessages(c.var.user.id, other.id, MESSAGE_LIMIT);
    return c.json({ person: person(other), messages: messages.map((message) => mine(c.var.user, message)) });
  });

  app.post("/messages/with/:username", async (c) => {
    const body = messageSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, "invalid_message", body.error.issues[0]?.message ?? "Escreva uma mensagem.");
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    const me = c.var.user;
    if (other.id === me.id) return fail(c, 400, "self", "Você não pode mandar mensagem para si.");
    if (await social.hasBlocked(me.id, other.id)) {
      return fail(c, 403, "blocked", "Você bloqueou esta pessoa. Desbloqueie no perfil para conversar.");
    }
    if (await social.hasBlocked(other.id, me.id)) return fail(c, 403, "blocked", "Esta pessoa não recebe mensagens suas.");
    if (!messageLimiter.take(me.id)) {
      return fail(c, 429, "too_many_messages", "Você enviou muitas mensagens. Espere 1 minuto e tente de novo.");
    }
    return c.json({ message: mine(me, await social.sendMessage(me.id, other.id, body.data.text)) });
  });

  app.put("/messages/with/:username/read", async (c) => {
    const other = await find(c.req.param("username"));
    if (!other) return fail(c, 404, "not_found", "Perfil não encontrado.");
    await social.markRead(c.var.user.id, other.id);
    return c.json({ ok: true });
  });

  return app;
}
