import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { fail, invalid } from "./errors.js";
import { hashPassword, verifyPassword } from "./password.js";
import { pricing } from "./pricing.js";
import { imageType, profileSchema, socialSchema } from "./profile.js";
import { createRateLimiter } from "./rate-limit.js";
import type { Store, User } from "./store.js";

export type SessionEnv = { Variables: { user: User; token: string } };

export const newPasswordSchema = z.string().min(10, "Use pelo menos 10 caracteres.").max(200, "Use até 200 caracteres.");
const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Digite sua senha atual.").max(200),
  newPassword: newPasswordSchema,
});

/** O que outras pessoas com conta podem ver. */
export const publicProfile = (user: User) => ({
  name: user.name,
  username: user.username,
  pronouns: user.pronouns,
  bio: user.bio,
  phoneCountry: user.phoneCountry,
  phoneArea: user.phoneArea,
  phoneNumber: user.phoneNumber,
  accent: user.accent,
  social: user.social,
  createdAt: user.createdAt,
  avatarVersion: user.avatar?.version ?? null,
});

export const ownAccount = (user: User) => ({ ...publicProfile(user), role: user.role, balance: user.wallet.balance });

/** Rotas de quem já entrou. A sessão é conferida em app.ts antes de chegar aqui. */
export function accountRoutes(store: Store) {
  const app = new Hono<SessionEnv>();
  const passwordLimiter = createRateLimiter(5, 60_000);

  app.put("/account/profile", async (c) => {
    const body = profileSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalid(c, body.error);
    return c.json({ user: ownAccount(await store.updateUser(c.var.user.id, body.data)) });
  });

  app.put("/account/social", async (c) => {
    const body = socialSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalid(c, body.error);
    return c.json({ user: ownAccount(await store.updateUser(c.var.user.id, { social: body.data })) });
  });

  app.put("/account/avatar", async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const type = imageType(bytes);
    if (!type) return fail(c, 400, "invalid_image", "Envie uma imagem JPEG, PNG ou WebP.");
    const avatar = { bytes, type, version: randomUUID() };
    return c.json({ user: ownAccount(await store.updateUser(c.var.user.id, { avatar })) });
  });

  app.delete("/account/avatar", async (c) =>
    c.json({ user: ownAccount(await store.updateUser(c.var.user.id, { avatar: null })) }),
  );

  app.put("/account/password", async (c) => {
    const body = passwordSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalid(c, body.error);
    const { user, token } = c.var;
    if (!passwordLimiter.take(user.id)) {
      return fail(c, 429, "too_many_attempts", "Muitas tentativas. Espere 1 minuto e tente de novo.");
    }
    if (!(await verifyPassword(body.data.currentPassword, user.passwordHash))) {
      const message = "Senha atual incorreta.";
      return fail(c, 400, "wrong_password", message, { currentPassword: message });
    }
    passwordLimiter.reset(user.id);
    await store.updateUser(user.id, { passwordHash: await hashPassword(body.data.newPassword) });
    return c.json({ closedSessions: await store.deleteOtherSessions(user.id, token) });
  });

  app.delete("/account/sessions/others", async (c) =>
    c.json({ closedSessions: await store.deleteOtherSessions(c.var.user.id, c.var.token) }),
  );

  app.get("/profiles/:username/avatar", async (c) => {
    const user = await store.findUserByUsername(c.req.param("username").toLowerCase());
    if (!user?.avatar) return fail(c, 404, "not_found", "Sem foto.");
    // O endereço leva a versão da foto, então pode ficar guardado no navegador.
    c.header("Cache-Control", "private, max-age=31536000, immutable");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Content-Type", user.avatar.type);
    return c.body(user.avatar.bytes);
  });

  app.get("/wallet", (c) => c.json({ wallet: c.var.user.wallet, recharges: c.var.user.recharges, pricing }));

  return app;
}
