import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { demoSeed } from "../src/demo.js";
import { hashPassword } from "../src/password.js";
import { createMemoryStore, rankingCategories } from "../src/store.js";

const passwordHash = await hashPassword("senha-do-admin");
const admin = { name: "Admin", username: "admin", passwordHash };

async function setup() {
  const app = await createApp({ store: createMemoryStore([admin], ["convite-1", "convite-2"]), production: true });
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  return { app, post };
}
const cookieOf = (response: Response) => response.headers.get("set-cookie")?.split(";")[0] ?? "";
const person = { name: "Bia", username: "bia", password: "senha-da-bia" };

test("admin entra, consulta a sessão e sai", async () => {
  const { app, post } = await setup();
  const login = await post("/auth/login", { username: " ADMIN ", password: "senha-do-admin" });
  assert.equal(login.status, 200);
  assert.match(login.headers.get("set-cookie") ?? "", /HttpOnly.*Secure.*SameSite=Lax/i);

  const cookie = cookieOf(login);
  const me = await app.request("/auth/me", { headers: { cookie } });
  const { user } = await me.json();
  assert.deepEqual([user.name, user.username, user.role, user.passwordHash], ["Admin", "admin", "admin", undefined]);

  await post("/auth/logout", {}, { cookie });
  assert.equal((await app.request("/auth/me", { headers: { cookie } })).status, 401);
});

test("senha errada e usuário desconhecido recebem a mesma resposta", async () => {
  const { post } = await setup();
  const wrong = await post("/auth/login", { username: admin.username, password: "errada" });
  const unknown = await post("/auth/login", { username: "ninguem", password: "errada" });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(await wrong.json(), await unknown.json());
});

test("bloqueia depois de 5 tentativas, mesmo simultâneas", async () => {
  const { post } = await setup();
  const tries = await Promise.all(
    Array.from({ length: 6 }, () => post("/auth/login", { username: admin.username, password: "errada" })),
  );
  assert.deepEqual(tries.map((r) => r.status).sort(), [401, 401, 401, 401, 401, 429]);
});

test("cadastro exige convite aberto e cada convite vale uma vez", async () => {
  const { app, post } = await setup();
  assert.equal((await post("/auth/register", { ...person, invitationCode: "falso" })).status, 410);

  const both = await Promise.all([
    post("/auth/register", { ...person, invitationCode: "convite-1" }),
    post("/auth/register", { ...person, username: "leo", invitationCode: "convite-1" }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 410]);
  assert.deepEqual(await (await app.request("/invitations/convite-1")).json(), { valid: false });
});

test("conta criada por convite é de membro, nunca de admin", async () => {
  const { post } = await setup();
  const created = await post("/auth/register", { ...person, role: "admin", invitationCode: "convite-1" });
  assert.equal((await created.json()).user.role, "member");
  assert.equal((await post("/auth/login", person)).status, 200);
});

test("usuário repetido não gasta o convite", async () => {
  const { app, post } = await setup();
  const response = await post("/auth/register", { ...person, username: admin.username, invitationCode: "convite-1" });
  assert.equal(response.status, 409);
  assert.deepEqual(await (await app.request("/invitations/convite-1")).json(), { valid: true });
});

test("campos inválidos voltam com mensagem por campo", async () => {
  const { post } = await setup();
  const response = await post("/auth/register", { name: "", username: "a b", password: "curta", invitationCode: "convite-1" });
  assert.equal(response.status, 400);
  assert.deepEqual(Object.keys((await response.json()).error.fields).sort(), ["name", "password", "username"]);
});

test("recusa envio que não seja JSON", async () => {
  const { app } = await setup();
  assert.equal((await app.request("/auth/login", { method: "POST", body: "a=b" })).status, 415);
});

test("login de desenvolvimento só existe fora de produção", async () => {
  const env = { DEV_ADMIN_USERNAMES: "admin,admin@gmail.com", DEV_ADMIN_PASSWORD: "admin123" };
  const dev = await loadConfig(env, { production: false });
  assert.deepEqual(dev.admins.map((user) => user.username), ["admin", "admin@gmail.com"]);

  await assert.rejects(loadConfig(env, { production: true }), /admin:senha/);
  const real = { ...env, ADMIN_USERNAME: "dono", ADMIN_PASSWORD_HASH: passwordHash };
  const live = await loadConfig(real, { production: true });
  assert.deepEqual(live.admins.map((user) => user.username), ["dono"]);
});

const profile = {
  name: "Zeen $", pronouns: "", bio: "Oi", phoneCountry: "55", phoneArea: "11", phoneNumber: "91234-5678", accent: "#BF6332",
};
async function signedIn() {
  const { app, post } = await setup();
  const login = async () => cookieOf(await post("/auth/login", { username: "admin", password: "senha-do-admin" }));
  const cookie = await login();
  const call = (method: string, path: string, body?: unknown, as = cookie) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie: as },
      body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : body ? JSON.stringify(body) : undefined,
    });
  return { app, post, login, call };
}

test("rotas da conta exigem sessão", async () => {
  const { app } = await setup();
  for (const path of ["/wallet", "/referrals", "/ranking", "/profiles/admin", "/profiles/admin/avatar"]) {
    assert.equal((await app.request(path)).status, 401, path);
  }
  assert.equal((await app.request("/account/profile", { method: "PUT", body: "{}" })).status, 401);
});

test("salva o perfil, ignora campos proibidos e aponta erros", async () => {
  const { call } = await signedIn();
  const saved = await (await call("PUT", "/account/profile", { ...profile, role: "x", username: "outro", wallet: { balance: 9 } })).json();
  assert.deepEqual(
    [saved.user.name, saved.user.phoneNumber, saved.user.accent, saved.user.role, saved.user.username, saved.user.balance],
    ["Zeen $", "912345678", "#bf6332", "admin", "admin", 0],
  );
  const bad = await call("PUT", "/account/profile", { ...profile, phoneArea: "", accent: "red" });
  assert.equal(bad.status, 400);
  const fields = Object.keys((await bad.json()).error.fields);
  assert.ok(fields.includes("accent"));
  const noArea = await call("PUT", "/account/profile", { ...profile, phoneArea: "" });
  assert.deepEqual(Object.keys((await noArea.json()).error.fields), ["phoneArea"]);
});

test("aceita só imagem de verdade como foto e serve com o tipo certo", async () => {
  const { call } = await signedIn();
  assert.equal((await call("PUT", "/account/avatar", new TextEncoder().encode("<svg onload=alert(1)>"))).status, 400);
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
  assert.equal((await call("PUT", "/account/avatar", png)).status, 200);
  const image = await call("GET", "/profiles/admin/avatar");
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal(image.headers.get("x-content-type-options"), "nosniff");
  assert.match(image.headers.get("cache-control") ?? "", /immutable/);
  assert.equal((await call("PUT", "/account/avatar", new Uint8Array(1024 * 1024 + 1))).status, 413);
  await call("DELETE", "/account/avatar");
  assert.equal((await call("GET", "/profiles/admin/avatar")).status, 404);
});

test("trocar a senha confere a atual e encerra as outras sessões", async () => {
  const { call, login, post } = await signedIn();
  const other = await login();
  const wrong = await call("PUT", "/account/password", { currentPassword: "errada", newPassword: "senha-nova-123" });
  assert.deepEqual(Object.keys((await wrong.json()).error.fields), ["currentPassword"]);
  const changed = await call("PUT", "/account/password", { currentPassword: "senha-do-admin", newPassword: "senha-nova-123" });
  assert.deepEqual(await changed.json(), { closedSessions: 1 });
  assert.equal((await call("GET", "/auth/me")).status, 200);
  assert.equal((await call("GET", "/auth/me", undefined, other)).status, 401);
  assert.equal((await post("/auth/login", { username: "admin", password: "senha-nova-123" })).status, 200);
});

test("convite pessoal vale uma vez, registra quem indicou e entra no ranking", async () => {
  const { app, post, call } = await signedIn();
  const referrals = async (as?: string) => (await (await call("GET", "/ranking", undefined, as)).json()).categories[0];
  assert.deepEqual(await referrals(), { id: "referrals", entries: [], you: null });
  const { invite } = await (await call("POST", "/referrals/invites", {})).json();
  assert.match(invite.code, /^[\w-]{16}$/);
  assert.deepEqual(await (await app.request(`/invitations/${invite.code}`)).json(), { valid: true });

  const created = await post("/auth/register", { ...person, invitationCode: invite.code });
  assert.equal(created.status, 200);
  assert.equal((await post("/auth/register", { ...person, username: "leo", invitationCode: invite.code })).status, 410);

  const mine = await (await call("GET", "/referrals")).json();
  assert.deepEqual([mine.invites, mine.referred.map((p: { username: string }) => p.username)], [[], ["bia"]]);
  assert.deepEqual(mine.level, { number: 1, missing: 2, progress: 0 });
  const ranking = await referrals();
  assert.deepEqual([ranking.entries[0].username, ranking.entries[0].value, ranking.you], ["admin", 1, { position: 1, value: 1 }]);
  const hers = await referrals(cookieOf(created));
  assert.equal(hers.you, null);
});

test("limita convites sem uso e só o dono cancela", async () => {
  const { app, post, call } = await signedIn();
  const other = cookieOf(await post("/auth/register", { ...person, invitationCode: "convite-1" }));
  assert.deepEqual((await (await call("GET", "/referrals")).json()).referred, [], "convite do .env não conta como indicação");

  const codes: string[] = [];
  for (let i = 0; i < 5; i++) codes.push((await (await call("POST", "/referrals/invites", {})).json()).invite.code);
  assert.equal((await call("POST", "/referrals/invites", {})).status, 409);
  assert.equal((await call("DELETE", `/referrals/invites/${codes[0]}`, undefined, other)).status, 404);
  assert.equal((await call("DELETE", "/referrals/invites/convite-2")).status, 404);
  assert.equal((await call("DELETE", `/referrals/invites/${codes[0]}`)).status, 200);
  assert.deepEqual(await (await app.request(`/invitations/${codes[0]}`)).json(), { valid: false });
  assert.equal((await call("POST", "/referrals/invites", {})).status, 200);
});

test("dados de exemplo: nunca em produção, contas batem e ninguém entra nelas", async () => {
  const env = { DEV_ADMIN_USERNAMES: "admin", DEV_ADMIN_PASSWORD: "senha-do-admin", DEMO_DATA: "true" };
  assert.equal((await loadConfig(env, { production: false })).demoFor, "admin");
  const real = { ...env, ADMIN_USERNAME: "dono", ADMIN_PASSWORD_HASH: passwordHash };
  assert.equal((await loadConfig(real, { production: true })).demoFor, null);

  const store = createMemoryStore([admin], [], demoSeed("admin"));
  const owner = await store.findUserByUsername("admin");
  assert.ok(owner);
  const { balance, recharged, bonus, spent } = owner.wallet;
  assert.deepEqual([recharged, bonus, balance], [6000, 700, recharged + bonus - spent]);
  const ranking = await store.rank("referrals");
  assert.deepEqual(ranking.slice(0, 3).map(({ user, value }) => [user.username, value]), [["marina.duarte", 14], ["rafael.nunes", 9], ["admin", 6]]);
  assert.equal((await store.listReferred(owner.id)).length, 6);
  assert.deepEqual((await store.social.listConversations(owner.id)).map(({ unread }) => unread), [2, 0]);
  assert.deepEqual([(await store.social.listFriends(owner.id)).length, (await store.social.listRequests(owner.id)).length], [2, 1]);
  for (const category of rankingCategories) {
    const values = (await store.rank(category)).map(({ value }) => value);
    assert.ok(values.length >= 7, category);
    assert.deepEqual(values, values.toSorted((a, b) => b - a), category);
  }

  const app = await createApp({ store, production: false });
  for (const password of ["0", "scrypt", "admin123"]) {
    const login = await app.request("/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "marina.duarte", password }),
    });
    assert.equal(login.status, 401);
  }
});

async function pairOfUsers() {
  const { app, post } = await setup();
  const mine = cookieOf(await post("/auth/login", { username: "admin", password: "senha-do-admin" }));
  const hers = cookieOf(await post("/auth/register", { ...person, invitationCode: "convite-1" }));
  const call = async (cookie: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return { mine, hers, call };
}

test("amizade: pedido, aceite e recusa, vistos pelos dois lados", async () => {
  const { mine, hers, call } = await pairOfUsers();
  const state = async (cookie: string, username: string) =>
    (await call(cookie, "GET", `/profiles/${username}`)).body.relation.friendship;

  await call(mine, "PUT", "/profiles/bia/friendship", {});
  assert.deepEqual([await state(mine, "bia"), await state(hers, "admin")], ["sent", "received"]);
  assert.deepEqual((await call(hers, "GET", "/messages/inbox")).body.requests.map((p: { username: string }) => p.username), ["admin"]);
  await call(hers, "PUT", "/profiles/admin/friendship", {});
  assert.deepEqual([await state(mine, "bia"), await state(hers, "admin")], ["friends", "friends"]);
  assert.equal((await call(mine, "GET", "/messages/inbox")).body.friends.length, 1);
  await call(hers, "DELETE", "/profiles/admin/friendship");
  assert.deepEqual([await state(mine, "bia"), await state(hers, "admin")], ["none", "none"]);
  assert.equal((await call(mine, "PUT", "/profiles/admin/friendship", {})).status, 400);
});

test("avaliação: um voto por pessoa, que pode mudar ou sair", async () => {
  const { mine, call } = await pairOfUsers();
  const vote = async (value: number) => (await call(mine, "PUT", "/profiles/bia/vote", { value })).body.relation?.votes;
  assert.deepEqual(await vote(1), { likes: 1, dislikes: 0, mine: 1 });
  assert.deepEqual(await vote(1), { likes: 1, dislikes: 0, mine: 1 });
  assert.deepEqual(await vote(-1), { likes: 0, dislikes: 1, mine: -1 });
  assert.deepEqual(await vote(0), { likes: 0, dislikes: 0, mine: 0 });
  assert.equal((await call(mine, "PUT", "/profiles/bia/vote", { value: 50 })).status, 400);
  assert.equal((await call(mine, "PUT", "/profiles/admin/vote", { value: 1 })).status, 400);
});

test("mensagens: chegam, contam como não lidas e só os dois veem", async () => {
  const { mine, hers, call } = await pairOfUsers();
  assert.equal((await call(mine, "POST", "/messages/with/bia", { text: "   " })).status, 400);
  assert.equal((await call(mine, "POST", "/messages/with/bia", { text: "a".repeat(1001) })).status, 400);
  assert.equal((await call(mine, "POST", "/messages/with/admin", { text: "eu" })).status, 400);
  assert.equal((await call(mine, "POST", "/messages/with/bia", { text: " Oi! " })).body.message.text, "Oi!");

  const unread = async () => (await call(hers, "GET", "/messages/inbox")).body.conversations[0].unread;
  assert.equal(await unread(), 1);
  const [message] = (await call(hers, "GET", "/messages/with/admin")).body.messages;
  assert.deepEqual([message.text, message.mine, message.from], ["Oi!", false, undefined]);
  await call(hers, "PUT", "/messages/with/admin/read", {});
  assert.equal(await unread(), 0);

  let last = 200;
  for (let i = 0; i < 20; i++) last = (await call(mine, "POST", "/messages/with/bia", { text: String(i) })).status;
  assert.equal(last, 429);
});

test("terceiro não vê a conversa dos outros", async () => {
  const { app, post } = await setup();
  const login = cookieOf(await post("/auth/login", { username: "admin", password: "senha-do-admin" }));
  const bia = cookieOf(await post("/auth/register", { ...person, invitationCode: "convite-1" }));
  const leo = cookieOf(await post("/auth/register", { ...person, username: "leo", invitationCode: "convite-2" }));
  await post("/messages/with/bia", { text: "segredo" }, { cookie: login });
  for (const path of ["/messages/with/admin", "/messages/with/bia", "/messages/inbox"]) {
    assert.doesNotMatch(await (await app.request(path, { headers: { cookie: leo } })).text(), /segredo/);
  }
  assert.match(await (await app.request("/messages/with/admin", { headers: { cookie: bia } })).text(), /segredo/);
  assert.equal((await app.request("/messages/inbox")).status, 401);
});

test("bloqueio impede mensagem, pedido e voto dos dois lados e desfaz a amizade", async () => {
  const { mine, hers, call } = await pairOfUsers();
  await call(mine, "PUT", "/profiles/bia/friendship", {});
  await call(hers, "PUT", "/profiles/admin/friendship", {});
  await call(hers, "PUT", "/profiles/admin/block", {});
  assert.equal((await call(mine, "GET", "/profiles/bia")).body.relation.friendship, "none");
  assert.equal((await call(mine, "GET", "/profiles/bia")).body.relation.blocked, false, "quem foi bloqueado não é avisado no perfil");
  for (const [cookie, other] of [[mine, "bia"], [hers, "admin"]] as const) {
    assert.equal((await call(cookie, "POST", `/messages/with/${other}`, { text: "oi" })).status, 403);
    assert.equal((await call(cookie, "PUT", `/profiles/${other}/friendship`, {})).status, 403);
    assert.equal((await call(cookie, "PUT", `/profiles/${other}/vote`, { value: -1 })).status, 403);
  }
  await call(hers, "DELETE", "/profiles/admin/block");
  assert.equal((await call(mine, "POST", "/messages/with/bia", { text: "oi" })).status, 200);
});
