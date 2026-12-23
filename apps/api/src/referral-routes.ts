import { Hono } from "hono";
import type { SessionEnv } from "./account-routes.js";
import { fail } from "./errors.js";
import { rankingCategories, type Store, type User } from "./store.js";

/** Convites sem uso que cada pessoa pode ter ao mesmo tempo. */
export const MAX_OPEN_INVITES = 5;
/** Contas indicadas para chegar a cada nível, do 0 ao 7. Valores de exemplo. */
const LEVELS = [0, 1, 3, 5, 10, 25, 50, 100];
export const RANKING_SIZE = 7;

export function levelFor(count: number) {
  const number = LEVELS.findLastIndex((from) => count >= from);
  const start = LEVELS[number] ?? 0;
  const next = LEVELS[number + 1];
  return {
    number,
    missing: next === undefined ? null : next - count,
    progress: next === undefined ? 100 : ((count - start) / (next - start)) * 100,
  };
}

export const card = (user: User) => ({
  name: user.name,
  username: user.username,
  avatarVersion: user.avatar?.version ?? null,
});

export function referralRoutes(store: Store) {
  const app = new Hono<SessionEnv>();

  app.get("/referrals", async (c) => {
    const [invites, referred] = await Promise.all([
      store.listOpenInvites(c.var.user.id),
      store.listReferred(c.var.user.id),
    ]);
    return c.json({
      invites,
      maxOpen: MAX_OPEN_INVITES,
      referred: referred.map((user) => ({ ...card(user), createdAt: user.createdAt })),
      level: levelFor(referred.length),
      levels: LEVELS,
    });
  });

  app.post("/referrals/invites", async (c) => {
    const invite = await store.createInvite(c.var.user.id, MAX_OPEN_INVITES);
    if (invite) return c.json({ invite });
    return fail(c, 409, "too_many_invites", `Você já tem ${MAX_OPEN_INVITES} convites sem uso. Cancele um para criar outro.`);
  });

  app.delete("/referrals/invites/:code", async (c) => {
    if (await store.cancelInvite(c.var.user.id, c.req.param("code"))) return c.json({ ok: true });
    return fail(c, 404, "not_found", "Este convite já foi usado ou cancelado.");
  });

  app.get("/ranking", async (c) => {
    const categories = await Promise.all(
      rankingCategories.map(async (id) => {
        const ranking = await store.rank(id);
        const index = ranking.findIndex(({ user }) => user.id === c.var.user.id);
        return {
          id,
          entries: ranking.slice(0, RANKING_SIZE).map(({ user, value }) => ({ ...card(user), accent: user.accent, value })),
          you: index < 0 ? null : { position: index + 1, value: ranking[index]?.value ?? 0 },
        };
      }),
    );
    return c.json({ size: RANKING_SIZE, categories });
  });

  return app;
}
