import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { accountRoutes, newPasswordSchema, ownAccount, type SessionEnv } from "./account-routes.js";
import { fail, invalid } from "./errors.js";
import { hashPassword, verifyPassword } from "./password.js";
import { usernameSchema } from "./username.js";
import { createRateLimiter } from "./rate-limit.js";
import { referralRoutes } from "./referral-routes.js";
import { socialRoutes } from "./social-routes.js";
import type { Store, User } from "./store.js";

const SESSION_COOKIE = "zeen_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, "Digite seu usuário.").max(254),
  password: z.string().min(1, "Digite sua senha.").max(200),
});
const registerSchema = z.object({
  invitationCode: z.string().min(1).max(200),
  name: z.string().trim().min(1, "Digite seu nome.").max(32, "Use até 32 caracteres."),
  username: usernameSchema,
  password: newPasswordSchema,
});

export async function createApp({ store, production, demo = false }: { store: Store; production: boolean; demo?: boolean }) {
  const app = new Hono<SessionEnv>();
  const loginLimiter = createRateLimiter(5, 60_000);
  // Conferido quando o usuário não existe, para o tempo de resposta não revelar quem tem conta.
  const decoyHash = await hashPassword("conta inexistente");

  const cookieOptions = { httpOnly: true, secure: production, sameSite: "Lax", path: "/" } as const;
  const startSession = async (c: Context, user: User) => {
    const token = await store.createSession(user.id, SESSION_TTL_MS);
    setCookie(c, SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_TTL_MS / 1000 });
    return c.json({ user: ownAccount(user) });
  };

  const limit = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => fail(c, 413, "too_large", "O envio é grande demais. Use um arquivo menor.") });
  const defaultLimit = limit(10 * 1024);
  const avatarLimit = limit(1024 * 1024);
  app.use("*", (c, next) => (c.req.path === "/account/avatar" ? avatarLimit : defaultLimit)(c, next));
  // Exigir JSON impede que um formulário de outro site dispare estas rotas.
  app.use("*", async (c, next) => {
    if (c.req.method === "POST" && !c.req.header("content-type")?.startsWith("application/json")) {
      return fail(c, 415, "json_required", "Envie os dados em JSON.");
    }
    c.header("Cache-Control", "no-store");
    await next();
  });

  app.get("/health", (c) => c.json({ ok: true }));

  app.get("/invitations/:code", async (c) => c.json({ valid: await store.isInviteOpen(c.req.param("code")) }));

  app.post("/auth/login", async (c) => {
    const body = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalid(c, body.error);
    if (!loginLimiter.take(body.data.username)) {
      return fail(c, 429, "too_many_attempts", "Muitas tentativas. Espere 1 minuto e tente de novo.");
    }
    const user = await store.findUserByUsername(body.data.username);
    const matches = await verifyPassword(body.data.password, user?.passwordHash ?? decoyHash);
    if (!user || !matches) {
      return fail(c, 401, "invalid_credentials", "Usuário ou senha incorretos. Confira os dois e tente de novo.");
    }
    loginLimiter.reset(body.data.username);
    return startSession(c, user);
  });

  app.post("/auth/register", async (c) => {
    const body = registerSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return invalid(c, body.error);
    const { invitationCode, password, ...profile } = body.data;
    const inviteGone = () => fail(c, 410, "invalid_invitation", "Este convite não vale mais. Peça outro a quem convidou você.");
    if (!(await store.isInviteOpen(invitationCode))) return inviteGone();

    const result = await store.register(invitationCode, { ...profile, passwordHash: await hashPassword(password) });
    if (result.ok) return startSession(c, result.user);
    if (result.reason === "invite") return inviteGone();
    const message = "Este usuário já existe. Escolha outro.";
    return fail(c, 409, "username_taken", message, { username: message });
  });

  app.post("/auth/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await store.deleteSession(token);
    deleteCookie(c, SESSION_COOKIE, cookieOptions);
    return c.json({ ok: true });
  });

  // Daqui para baixo, tudo exige sessão.
  app.use("*", async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    const user = token ? await store.findUserBySession(token) : undefined;
    if (!token || !user) return fail(c, 401, "unauthenticated", "Entre para continuar.");
    c.set("user", user);
    c.set("token", token);
    await next();
  });
  app.get("/auth/me", (c) => c.json({ user: ownAccount(c.var.user), demo }));
  app.route("/", accountRoutes(store));
  app.route("/", referralRoutes(store));
  app.route("/", socialRoutes(store));

  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: { code: "internal", message: "Algo falhou do nosso lado. Tente de novo em instantes." } }, 500);
  });

  return app;
}
